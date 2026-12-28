import type { ExecutionContext, Type } from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { CLIENT_ADDRESS_HEADER, signClientAddress } from '@lms/shared/server';
import type { ThrottlerGuard } from '@nestjs/throttler';
import { Redis } from 'ioredis';
import jwt from 'jsonwebtoken';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from './app.module';
import { AuthController } from './auth/auth.controller';
import { CatalogController } from './catalog/catalog.controller';
import { CertificatesController } from './certificates/certificates.controller';
import { throttlerOptions, type FallbackThrottlerStorage } from './common/throttle';
import { loadConfig, rateLimitsFromEnv } from './config/config';
import { InstructorController } from './instructor/instructor.controller';

const secret = 'test-secret-least-16-chars';
const tokenFor = (sub: string, key = secret) => `Bearer ${jwt.sign({ sub }, key)}`;

interface Caller {
  method?: string;
  authorization?: string;
  /** The visitor the web server vouches for. */
  visitor?: string;
  email?: string;
  headers?: Record<string, string>;
}

const login = (email: string, visitor?: string): Caller => ({ method: 'POST', email, visitor });

/**
 * The guard the application really uses, on its real routes, with the budgets of .env.example.
 * Everybody arrives from the web server's address. Nothing answers for Redis, so the counts are
 * the ones the guard keeps by itself.
 */
describe('rate limits', () => {
  let storage: FallbackThrottlerStorage;
  let guard: ThrottlerGuard;

  beforeEach(async () => {
    const providers = Reflect.getMetadata('providers', AppModule) as {
      provide?: unknown;
      useClass: Type<ThrottlerGuard>;
    }[];
    const Guard = providers.find((provider) => provider.provide === APP_GUARD)!.useClass;
    const redis = new Redis({ lazyConnect: true, enableOfflineQueue: false });
    const options = throttlerOptions(rateLimitsFromEnv({}), redis);
    storage = (options as { storage: FallbackThrottlerStorage }).storage;
    guard = new Guard(options, storage, new Reflector());
    Object.assign(guard, { config: loadConfig({ AUTH_SECRET: secret }) });
    await guard.onModuleInit();
  });
  afterEach(() => storage.onApplicationShutdown());

  /** How many requests in a row a route answers before it refuses. */
  async function allowed<T>(
    controller: Type<T>,
    route: keyof T & string,
    { method = 'GET', authorization, visitor, email, headers }: Caller = {},
  ): Promise<number> {
    const context = {
      getHandler: () => controller.prototype[route],
      getClass: () => controller,
      switchToHttp: () => ({
        getRequest: () => ({
          ip: '10.0.0.1',
          method,
          body: { email },
          headers: {
            authorization,
            'x-forwarded-for': `203.0.113.${Math.random()}`,
            [CLIENT_ADDRESS_HEADER]: visitor && signClientAddress(visitor, secret),
            ...headers,
          },
        }),
        getResponse: () => ({ header() {} }),
      }),
    } as unknown as ExecutionContext;
    for (let n = 0; n < 1000; n++) {
      try {
        await guard.canActivate(context);
      } catch {
        return n;
      }
    }
    return Infinity;
  }

  it('gives each signed-in person their own reads', async () => {
    const reader = (sub: string) => ({ authorization: tokenFor(sub) });
    for (const route of ['myCourses', 'detail'] as const) {
      expect(await allowed(CatalogController, route, reader('ana'))).toBe(300);
      expect(await allowed(CatalogController, route, reader('ben'))).toBe(300);
    }
  });

  it('keeps the limit of a signed-in write, per person', async () => {
    const write = (sub: string) => ({ method: 'POST', authorization: tokenFor(sub) });
    expect(await allowed(CatalogController, 'progress', write('ana'))).toBe(120);
    expect(await allowed(CatalogController, 'progress', write('ben'))).toBe(120);
    expect(await allowed(InstructorController, 'createCourse', write('ana'))).toBe(120);
  });

  it('counts a forged token by its address', async () => {
    const forged = (sub: string) => ({ authorization: tokenFor(sub, 'another-secret-16-chars') });
    expect(await allowed(CatalogController, 'myCourses', forged('ana'))).toBe(120);
    expect(await allowed(CatalogController, 'myCourses', forged('ben'))).toBe(0);
  });

  it('lets the web server read pages for many visitors', async () => {
    expect(await allowed(CatalogController, 'list')).toBe(600);
    expect(await allowed(CatalogController, 'detail')).toBe(600);
    expect(await allowed(CertificatesController, 'verify')).toBe(600);
  });

  it('gives each visitor their own sign-ins and sign-ups', async () => {
    expect(await allowed(AuthController, 'login', login('ana@x.co', '198.51.100.1'))).toBe(10);
    expect(await allowed(AuthController, 'login', login('ben@x.co', '198.51.100.2'))).toBe(10);
    expect(await allowed(AuthController, 'login', login('cat@x.co', '198.51.100.1'))).toBe(0);
    expect(await allowed(AuthController, 'signup', { visitor: '198.51.100.1' })).toBe(10);
    expect(await allowed(AuthController, 'signup', { visitor: '198.51.100.2' })).toBe(10);
  });

  it('counts the sign-ins to one account from every address together', async () => {
    let total = 0;
    for (let n = 1; n <= 5; n++) {
      const email = n % 2 ? 'Ana@x.co ' : 'ana@x.co';
      total += await allowed(AuthController, 'login', login(email, `198.51.100.${n}`));
    }
    expect(total).toBe(20);
    expect(await allowed(AuthController, 'login', login('ben@x.co', '198.51.100.9'))).toBe(10);
  });

  it('does not believe an address nobody signed', async () => {
    const forged = { [CLIENT_ADDRESS_HEADER]: 'v1;198.51.100.7;1;AAAA' };
    expect(await allowed(AuthController, 'signup')).toBe(10);
    expect(await allowed(AuthController, 'signup', { headers: forged })).toBe(0);
  });

  it('keeps login and sign-up as they were, even with a token', async () => {
    const write = (sub: string) => ({ method: 'POST', authorization: tokenFor(sub) });
    expect(await allowed(AuthController, 'login', write('ana'))).toBe(10);
    expect(await allowed(AuthController, 'login', write('ben'))).toBe(0);
    expect(await allowed(AuthController, 'signup', write('ana'))).toBe(10);
  });
});
