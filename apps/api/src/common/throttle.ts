import { createHash } from 'node:crypto';
import type { ExecutionContext } from '@nestjs/common';
import { ThrottlerStorageRedisService } from '@nest-lab/throttler-storage-redis';
import {
  ThrottlerStorageService,
  type ThrottlerModuleOptions,
  type ThrottlerStorage,
} from '@nestjs/throttler';
import type { Redis } from 'ioredis';
import { AuthController } from '../auth/auth.controller';
import type { RateLimits } from '../config/config';

/**
 * How long Redis is left alone after it fails. One that hangs costs a second each time it is
 * asked, and a request asks once per budget.
 */
const ASK_AGAIN_MS = 5_000;

/**
 * Counts in Redis, shared by every instance, and in this process while Redis is away.
 *
 * An outage must neither close the site nor open the sign-in to unlimited guesses.
 */
export class FallbackThrottlerStorage implements ThrottlerStorage {
  private readonly local = new ThrottlerStorageService();
  private askAgainAt = 0;

  constructor(private readonly shared: ThrottlerStorage) {}

  async increment(
    ...call: Parameters<ThrottlerStorage['increment']>
  ): ReturnType<ThrottlerStorage['increment']> {
    if (Date.now() < this.askAgainAt) return this.local.increment(...call);
    try {
      return await this.shared.increment(...call);
    } catch {
      this.askAgainAt = Date.now() + ASK_AGAIN_MS;
      return this.local.increment(...call);
    }
  }

  onApplicationShutdown(): void {
    this.local.onApplicationShutdown();
  }
}

/** The account a sign-in is for. Hashed: a rate-limit key is no place to keep an email. */
function accountOf(request: Record<string, unknown>): string {
  const email = (request.body as { email?: unknown } | undefined)?.email;
  const account = typeof email === 'string' ? email.trim().toLowerCase() : '';
  return createHash('sha256').update(account).digest('hex');
}

/**
 * Two budgets. `default` is per caller and route, and routes change its number.
 *
 * `account` is for the sign-in alone and counts by the account being tried, whatever address
 * the attempts come from: a guesser with a thousand addresses has a thousand of the first
 * budget and one of this. It slows the guessing and never locks the account, because a lock
 * is something a stranger could use against its owner.
 */
export function throttlerOptions(limits: RateLimits, redis: Redis): ThrottlerModuleOptions {
  return {
    throttlers: [
      { name: 'default', ttl: 60_000, limit: limits.global },
      {
        name: 'account',
        ttl: 15 * 60_000,
        limit: limits.account,
        skipIf: (context: ExecutionContext) =>
          context.getHandler() !== AuthController.prototype.login,
        getTracker: accountOf,
      },
    ],
    storage: new FallbackThrottlerStorage(new ThrottlerStorageRedisService(redis)),
    errorMessage: 'Too many requests. Wait a few minutes and try again.',
  };
}
