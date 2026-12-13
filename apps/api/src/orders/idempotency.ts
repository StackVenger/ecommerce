/**
 * Remembers the result of an order request by its Idempotency-Key for a
 * while, so a retried submit (double click, flaky mobile network) returns
 * the first order instead of creating a second one. Kept in memory: the API
 * runs as a single instance. A failed request is forgotten, so it can be
 * retried with the same key.
 */
export class IdempotencyCache<T> {
  private readonly entries = new Map<string, { result: Promise<T>; expires: number }>();

  constructor(private readonly ttlMs = 24 * 60 * 60 * 1000) {}

  run(key: string, work: () => Promise<T>): Promise<T> {
    const now = Date.now();
    this.prune(now);
    const hit = this.entries.get(key);
    if (hit && hit.expires > now) {
      return hit.result;
    }
    const result = work();
    this.entries.set(key, { result, expires: now + this.ttlMs });
    result.catch(() => this.entries.delete(key));
    return result;
  }

  private prune(now: number): void {
    if (this.entries.size < 1000) {
      return;
    }
    for (const [key, entry] of this.entries) {
      if (entry.expires <= now) {
        this.entries.delete(key);
      }
    }
  }
}

const KEY_FORMAT = /^[A-Za-z0-9_-]{16,100}$/;

/** A usable Idempotency-Key header value, or null. */
export function parseIdempotencyKey(raw: string | undefined): string | null {
  return raw && KEY_FORMAT.test(raw) ? raw : null;
}
