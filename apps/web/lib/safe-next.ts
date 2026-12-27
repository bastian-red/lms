/**
 * The path to go to after a login, or null when it would leave this site. `//host` and
 * `/\\host` start with a slash, and a browser reads both as another domain.
 */
export function safeNext(next: unknown): string | null {
  return typeof next === 'string' && /^\/(?![/\\])/.test(next) ? next : null;
}

/** A link to a login or signup page that comes back to `next` afterwards. */
export function authHref(page: '/login' | '/signup', next: string | null): string {
  return next ? `${page}?next=${encodeURIComponent(next)}` : page;
}
