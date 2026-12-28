import { Inject, Injectable, type ExecutionContext } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { ThrottlerGuard, type ThrottlerRequest } from '@nestjs/throttler';
import { CONFIG, type AppConfig } from '../config/config';
import { AuthGuard, OptionalAuthGuard, readServiceToken, type AuthedRequest } from './auth.guard';

/**
 * Counts a signed-in person as themselves.
 *
 * The web app renders its pages on its own server, so everybody reaches this API from the same
 * address. Counted per IP, one busy person closes the pages for all the others.
 *
 * Only routes behind an auth guard count this way, and only when the token verifies: nothing
 * else the caller sends decides who they are. Reads get the wider budget. Writes keep theirs.
 */
@Injectable()
export class UserThrottlerGuard extends ThrottlerGuard {
  @Inject(CONFIG) private readonly config!: AppConfig;

  protected override handleRequest(props: ThrottlerRequest): Promise<boolean> {
    const request = props.context.switchToHttp().getRequest<AuthedRequest>();
    const userId = this.needsUser(props.context)
      ? readServiceToken(request.headers.authorization, this.config.authSecret)?.sub
      : undefined;
    if (!userId) return super.handleRequest(props);
    return super.handleRequest({
      ...props,
      limit: request.method === 'GET' ? this.config.rateLimits.user : props.limit,
      getTracker: () => Promise.resolve(`user:${userId}`),
    });
  }

  private needsUser(context: ExecutionContext): boolean {
    const guards = this.reflector.getAllAndMerge<unknown[]>(GUARDS_METADATA, [
      context.getHandler(),
      context.getClass(),
    ]);
    return guards.includes(AuthGuard) || guards.includes(OptionalAuthGuard);
  }
}
