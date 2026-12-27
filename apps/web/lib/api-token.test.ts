import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTokenSource, SignedOutError, tokenExpiry, tokenFetch } from './api-token';

const NOW = 1_800_000_000_000;

function token(secondsLeft: number, name = 't'): string {
  const payload = { sub: name, exp: NOW / 1000 + secondsLeft };
  return `h.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.s`;
}

describe('tokenExpiry', () => {
  it('reads the expiry out of the token', () => {
    expect(tokenExpiry(token(300))).toBe(NOW + 300_000);
  });

  it('treats a token it cannot read as expired', () => {
    expect(tokenExpiry('')).toBe(0);
    expect(tokenExpiry('a.b.c')).toBe(0);
  });
});

describe('createTokenSource', () => {
  it('keeps a token that has time left', async () => {
    const request = vi.fn();
    const first = token(300);
    expect(await createTokenSource(first, request, () => NOW).fresh()).toBe(first);
    expect(request).not.toHaveBeenCalled();
  });

  it('replaces a token that is about to run out, and keeps the new one', async () => {
    const second = token(300, 'second');
    const request = vi.fn().mockResolvedValue(second);
    const tokens = createTokenSource(token(30), request, () => NOW);
    expect(await tokens.fresh()).toBe(second);
    expect(await tokens.fresh()).toBe(second);
    expect(tokens.current()).toBe(second);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('asks once when two callers need it at the same time', async () => {
    const request = vi.fn().mockResolvedValue(token(300, 'second'));
    const tokens = createTokenSource(token(0), request, () => NOW);
    await Promise.all([tokens.fresh(), tokens.fresh()]);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('can ask again after a request failed', async () => {
    const second = token(300, 'second');
    const request = vi.fn().mockRejectedValueOnce(new SignedOutError()).mockResolvedValue(second);
    const tokens = createTokenSource(token(0), request, () => NOW);
    await expect(tokens.fresh()).rejects.toThrow(SignedOutError);
    expect(await tokens.fresh()).toBe(second);
  });
});

describe('tokenFetch', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('renews a refused token once and sends the same request again', async () => {
    const answers = [401, 201];
    const send = vi.fn((_url: string, _init: RequestInit) =>
      Promise.resolve(new Response('{}', { status: answers.shift()! })),
    );
    vi.stubGlobal('fetch', send);
    const second = token(300, 'second');
    const tokens = createTokenSource(
      token(300),
      () => Promise.resolve(second),
      () => NOW,
    );

    const response = await tokenFetch(tokens, '/x', { method: 'POST', body: 'same' });

    expect(response.status).toBe(201);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1]![1]).toMatchObject({
      body: 'same',
      headers: { authorization: `Bearer ${second}` },
    });
  });
});
