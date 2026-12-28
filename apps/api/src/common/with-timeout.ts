/**
 * Race a promise against a deadline, resolving to `fallback` on timeout or
 * rejection.
 *
 * The health check uses this so a hung dependency makes `/health` return 503 quickly
 * rather than blocking until the monitor gives up.
 */
export function withTimeout<T>(promise: Promise<T>, fallback: T, ms = 2_000): Promise<T> {
  return new Promise<T>((resolve) => {
    const timer = setTimeout(() => resolve(fallback), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      },
    );
  });
}
