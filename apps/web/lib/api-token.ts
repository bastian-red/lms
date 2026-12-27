/**
 * The service token for calls the browser makes itself: the player, the quiz and the upload.
 *
 * A token lives five minutes and a lesson lasts longer than that, so the one rendered into the
 * page is only the first. This keeps the current one and asks for another before it runs out.
 */

/** A token with less than this left is replaced. More than one progress beat. */
const REFRESH_BEFORE_MS = 60_000;

export class SignedOutError extends Error {
  constructor() {
    super('Your session ended. Sign in again to continue.');
    this.name = 'SignedOutError';
  }
}

/** When the token runs out, in epoch milliseconds. 0 when it cannot be read. */
export function tokenExpiry(token: string): number {
  try {
    const payload = token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/');
    const { exp } = JSON.parse(atob(payload)) as { exp?: number };
    return typeof exp === 'number' ? exp * 1000 : 0;
  } catch {
    return 0;
  }
}

export interface TokenSource {
  /** The token held now, which may be about to run out. */
  current(): string;
  /** A token with time left on it. */
  fresh(): Promise<string>;
  /** A new token, whatever the current one says. */
  renew(): Promise<string>;
}

async function requestToken(): Promise<string> {
  const response = await fetch('/api/token', { cache: 'no-store' });
  if (response.status === 401) throw new SignedOutError();
  if (!response.ok) throw new Error('Could not renew the session token.');
  return ((await response.json()) as { token: string }).token;
}

export function createTokenSource(
  initial: string,
  request: () => Promise<string> = requestToken,
  now: () => number = Date.now,
): TokenSource {
  let token = initial;
  let pending: Promise<string> | null = null;

  const renew = (): Promise<string> => {
    // The player and its heartbeat can ask in the same moment: one request serves both.
    pending ??= request()
      .then((next) => (token = next))
      .finally(() => (pending = null));
    return pending;
  };

  return {
    current: () => token,
    fresh: async () => (tokenExpiry(token) - now() > REFRESH_BEFORE_MS ? token : renew()),
    renew,
  };
}

/** Call the API as the signed-in user. A refused token is renewed once. */
export async function tokenFetch(
  tokens: TokenSource,
  url: string,
  init: RequestInit,
): Promise<Response> {
  const send = (token: string): Promise<Response> =>
    fetch(url, {
      ...init,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    });
  const response = await send(await tokens.fresh());
  return response.status === 401 ? send(await tokens.renew()) : response;
}
