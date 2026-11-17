import { describe, expect, it } from "vitest";
import { getJson, HttpError, RateLimiter, type Clock } from "./rateLimiter";

function fakeClock(): Clock & { t: number; slept: number[] } {
  const c = {
    t: 0,
    slept: [] as number[],
    now: () => c.t,
    sleep: async (ms: number) => {
      c.slept.push(ms);
      c.t += ms;
    },
  };
  return c;
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });

describe("RateLimiter", () => {
  it("spaces requests by the minimum interval", async () => {
    const clock = fakeClock();
    const rl = new RateLimiter(1000, clock);
    await rl.acquire();
    await rl.acquire();
    await rl.acquire();
    expect(clock.slept).toEqual([1000, 1000]);
  });

  it("pause pushes the next slot out", async () => {
    const clock = fakeClock();
    const rl = new RateLimiter(1000, clock);
    await rl.acquire();
    rl.pause(30_000);
    await rl.acquire();
    expect(clock.slept).toEqual([30_000]);
  });
});

describe("getJson", () => {
  it("retries a 429, honouring Retry-After, then succeeds", async () => {
    const clock = fakeClock();
    const responses = [json({}, 429, { "retry-after": "7" }), json({ ok: 1 })];
    const result = await getJson<{ ok: number }>("https://x", {
      limiter: new RateLimiter(0, clock),
      headers: {},
      fetch: async () => responses.shift()!,
    });
    expect(result).toEqual({ ok: 1 });
    expect(clock.slept).toEqual([7000]);
  });

  it("returns null on 404 and throws on other client errors", async () => {
    const opts = { limiter: new RateLimiter(0, fakeClock()), headers: {} };
    expect(await getJson("https://x", { ...opts, fetch: async () => json({}, 404) })).toBeNull();
    await expect(getJson("https://x", { ...opts, fetch: async () => json({}, 401) })).rejects.toBeInstanceOf(HttpError);
  });

  it("gives up after the retry budget", async () => {
    let calls = 0;
    await expect(
      getJson("https://x", {
        limiter: new RateLimiter(0, fakeClock()),
        headers: {},
        retries: 2,
        fetch: async () => {
          calls++;
          return json({}, 503);
        },
      }),
    ).rejects.toMatchObject({ status: 503 });
    expect(calls).toBe(3);
  });
});
