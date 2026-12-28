/**
 * The API when Redis goes away while it runs, and when it is stopped.
 *
 * This starts the built program with the budgets of .env.example, because the question is
 * what the process does and which code it exits with.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import { CLIENT_ADDRESS_HEADER, signClientAddress } from '@lms/shared/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AUTH_SECRET as SECRET } from './helpers';
import { proxyTo } from './proxy';

const PORT = 14_203;
const BASE = `http://127.0.0.1:${PORT}`;
/** Its own visitor: the other suites spend the unsigned address's budget in the same minute. */
const VISITOR = `198.51.100.${Math.floor(Math.random() * 254) + 1}`;

let redis: Awaited<ReturnType<typeof proxyTo>>;
let api: ChildProcess;

const call = (path: string, init: RequestInit = {}) =>
  fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      [CLIENT_ADDRESS_HEADER]: signClientAddress(VISITOR, SECRET),
      ...init.headers,
    },
    signal: AbortSignal.timeout(5_000),
  });

const health = async () => (await call('/health').catch(() => null))?.status;

async function signIn(email: string, address: string): Promise<number> {
  const response = await call('/auth/login', {
    method: 'POST',
    headers: { [CLIENT_ADDRESS_HEADER]: signClientAddress(address, SECRET) },
    body: JSON.stringify({ email, password: 'not the password' }),
  });
  return response.status;
}

/** The exit code, or a timeout at the ten seconds Docker allows. */
async function stop(): Promise<number | null> {
  api.kill('SIGTERM');
  await once(api, 'exit', { signal: AbortSignal.timeout(10_000) });
  return api.exitCode;
}

beforeAll(async () => {
  redis = await proxyTo(process.env.REDIS_URL!);
});

beforeEach(async () => {
  api = spawn(process.execPath, [join(__dirname, '../dist/main.js')], {
    stdio: 'ignore',
    env: {
      ...process.env,
      REDIS_URL: redis.url,
      PORT: String(PORT),
      RATE_LIMIT_GLOBAL: '',
      RATE_LIMIT_AUTH: '',
      RATE_LIMIT_ACCOUNT: '',
    },
  });
  await expect.poll(health, { timeout: 20_000 }).toBe(200);
});

afterEach(() => {
  api.kill('SIGKILL');
});

afterAll(() => redis.cut());

describe.each([
  ['refuses connections', () => redis.cut(), () => redis.restore()],
  ['holds them and says nothing', () => redis.freeze(), () => redis.thaw()],
])('while Redis %s', (_how, lose, recover) => {
  afterEach(async () => {
    // A failed test must not leave the next one without Redis.
    await Promise.resolve(recover()).catch(() => undefined);
  });

  it('the catalog answers, /health says so, and both recover', async () => {
    lose();
    const catalog = await call('/courses');
    expect(catalog.status).toBe(200);
    expect(await catalog.text()).toContain('adaptive-video-streaming');
    expect(await health()).toBe(503);

    await recover();
    await expect.poll(health, { timeout: 10_000 }).toBe(200);
  });

  it('the sign-in still has a budget, and the API stops cleanly', async () => {
    lose();
    const statuses: number[] = [];
    for (let n = 0; n < 11; n++) statuses.push(await signIn(`${n}@example.com`, '203.0.113.9'));
    expect(statuses).toEqual([...Array<number>(10).fill(401), 429]);
    expect(await stop()).toBe(0);
  });
});

it('stops cleanly', async () => {
  expect(await stop()).toBe(0);
});
