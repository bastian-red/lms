import type { ExecutionContext, Type } from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { ThrottlerStorageService, type ThrottlerGuard } from '@nestjs/throttler';
import jwt from 'jsonwebtoken';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from './app.module';
import { AuthController } from './auth/auth.controller';
import { CatalogController } from './catalog/catalog.controller';
import { CertificatesController } from './certificates/certificates.controller';
import { loadConfig } from './config/config';
import { InstructorController } from './instructor/instructor.controller';

const secret = 'test-secret-least-16-chars';
const tokenFor = (sub: string, key = secret) => `Bearer ${jwt.sign({ sub }, key)}`;

interface Caller {
  method?: string;
  authorization?: string;
}

/**
 * The guard the application really uses, on its real routes, with the budgets of .env.example.
 * Everybody arrives from the web server's address.
 */
describe('rate limits', () => {
  let storage: ThrottlerStorageService;
  let guard: ThrottlerGuard;

  beforeEach(async () => {
    const providers = Reflect.getMetadata('providers', AppModule) as {
      provide?: unknown;
      useClass: Type<ThrottlerGuard>;
    }[];
    const Guard = providers.find((provider) => provider.provide === APP_GUARD)!.useClass;
    storage = new ThrottlerStorageService();
    guard = new Guard([{ ttl: 60_000, limit: 120 }], storage, new Reflector());
    Object.assign(guard, { config: loadConfig({ AUTH_SECRET: secret }) });
    await guard.onModuleInit();
  });
  afterEach(() => storage.onApplicationShutdown());

  /** How many requests in a row a route answers before it refuses. */
  async function allowed<T>(
    controller: Type<T>,
    route: keyof T & string,
    { method = 'GET', authorization }: Caller = {},
  ): Promise<number> {
    const context = {
      getHandler: () => controller.prototype[route],
      getClass: () => controller,
      switchToHttp: () => ({
        getRequest: () => ({
          ip: '10.0.0.1',
          method,
          headers: { authorization, 'x-forwarded-for': `203.0.113.${Math.random()}` },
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

  it('keeps login and sign-up as they were, even with a token', async () => {
    const write = (sub: string) => ({ method: 'POST', authorization: tokenFor(sub) });
    expect(await allowed(AuthController, 'login', write('ana'))).toBe(5);
    expect(await allowed(AuthController, 'login', write('ben'))).toBe(0);
    expect(await allowed(AuthController, 'signup', write('ana'))).toBe(5);
  });
});
