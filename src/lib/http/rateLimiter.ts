export type Clock = { now(): number; sleep(ms: number): Promise<void> };

export const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
};

/**
 * Spaces requests at least `minIntervalMs` apart, and can be told to pause longer
 * (after a 429, or when an API says few requests remain). One instance per API per process.
 */
export class RateLimiter {
  private nextAt = 0;
  constructor(private minIntervalMs: number, private clock: Clock = realClock) {}

  /** Waits for a slot. Returns the ms waited. */
  async acquire(): Promise<number> {
    const now = this.clock.now();
    const wait = Math.max(0, this.nextAt - now);
    this.nextAt = Math.max(now, this.nextAt) + this.minIntervalMs;
    if (wait > 0) await this.clock.sleep(wait);
    return wait;
  }

  /** Push the next slot out to at least `ms` from now. */
  pause(ms: number) {
    this.nextAt = Math.max(this.nextAt, this.clock.now() + ms);
  }
}

export class HttpError extends Error {
  constructor(public status: number, public url: string, message?: string) {
    super(message ?? `HTTP ${status} for ${url}`);
  }
}

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/**
 * GET JSON through a limiter, retrying 429/5xx with backoff. `onResponse` lets a client read
 * rate-limit headers. Returns null on 404.
 */
export async function getJson<T>(
  url: string,
  opts: {
    limiter: RateLimiter;
    headers: Record<string, string>;
    fetch?: FetchLike;
    retries?: number;
    backoffMs?: number;
    onResponse?: (res: Response) => void;
  },
): Promise<T | null> {
  const doFetch = opts.fetch ?? fetch;
  const retries = opts.retries ?? 3;
  const backoff = opts.backoffMs ?? 5000;
  for (let attempt = 0; ; attempt++) {
    await opts.limiter.acquire();
    const res = await doFetch(url, { headers: opts.headers, cache: "no-store" });
    opts.onResponse?.(res);
    if (res.ok) return (await res.json()) as T;
    if (res.status === 404) return null;
    const retryable = res.status === 429 || res.status === 503 || res.status >= 500;
    if (!retryable || attempt >= retries) throw new HttpError(res.status, url);
    const retryAfter = Number(res.headers.get("retry-after"));
    opts.limiter.pause(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : backoff * (attempt + 1));
  }
}
