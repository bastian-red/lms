import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { Redis } from 'ioredis';
import { closeRedis } from './close-redis';

/**
 * A command that cannot be answered fails, and soon. ioredis would keep it until Redis comes
 * back, and the rate limiter runs one before every request: with Redis away the whole site
 * waited, the pages that need only Postgres included.
 */
const FAIL_FAST = {
  enableOfflineQueue: false,
  // Not sent again later either: by then the caller has been told that it failed.
  autoResendUnfulfilledCommands: false,
  connectTimeout: 2_000,
  // For a Redis that holds the connection open and says nothing.
  commandTimeout: 1_000,
};

@Injectable()
export class RedisService implements OnApplicationShutdown {
  readonly client: Redis;

  constructor(url: string) {
    this.client = new Redis(url, FAIL_FAST);
    // Without a listener an emitted 'error' takes the process down. ioredis keeps
    // reconnecting by itself, and /health is what reports the outage.
    this.client.on('error', () => undefined);
  }

  async ping(): Promise<boolean> {
    try {
      return (await this.client.ping()) === 'PONG';
    } catch {
      return false;
    }
  }

  /** Not `onModuleDestroy`: that runs while requests are still being answered. */
  async onApplicationShutdown(): Promise<void> {
    await closeRedis(this.client);
  }
}
