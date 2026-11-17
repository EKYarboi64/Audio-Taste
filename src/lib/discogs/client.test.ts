import { describe, expect, it } from "vitest";
import { RateLimiter } from "@/lib/http/rateLimiter";
import { artistsDisplay, cleanArtistName, DiscogsClient, earliestVersion } from "./client";

const noWait = () => new RateLimiter(0, { now: () => 0, sleep: async () => {} });

describe("Discogs helpers", () => {
  it("strips the disambiguation number", () => {
    expect(cleanArtistName("Fela Kuti (2)")).toBe("Fela Kuti");
    expect(cleanArtistName("Blink-182")).toBe("Blink-182");
  });

  it("joins artists as credited", () => {
    expect(
      artistsDisplay([
        { id: 1, name: "Fela Kuti (2)", join: "&" },
        { id: 2, name: "Africa 70" },
      ]),
    ).toBe("Fela Kuti & Africa 70");
    expect(artistsDisplay([{ id: 1, name: "A", join: "," }, { id: 2, name: "B", anv: "Bee" }])).toBe("A, Bee");
  });

  it("picks the earliest dated version", () => {
    const v = earliestVersion([
      { id: 1, released: "", country: "Europe" },
      { id: 2, released: "1976", country: "UK" },
      { id: 3, released: "1973-05-00", country: "Nigeria" },
    ]);
    expect(v?.country).toBe("Nigeria");
    expect(earliestVersion([{ id: 1, released: "" }])).toBeNull();
  });
});

describe("DiscogsClient", () => {
  it("collects every page and sends auth + user agent", async () => {
    const seen: { url: string; headers: Record<string, string> }[] = [];
    const page = (n: number, pages: number) => ({
      pagination: { page: n, pages, items: pages },
      releases: [{ id: n, instance_id: 100 + n }],
    });
    const client = new DiscogsClient({
      token: "tok",
      userAgent: "RecordGlobe/test",
      limiter: noWait(),
      fetch: async (url, init) => {
        seen.push({ url, headers: init?.headers as Record<string, string> });
        const n = Number(new URL(url).searchParams.get("page"));
        return new Response(JSON.stringify(page(n, 3)), { status: 200 });
      },
    });
    const items = await client.collection("kweku");
    expect(items.map((i) => i.instance_id)).toEqual([101, 102, 103]);
    expect(seen).toHaveLength(3);
    expect(seen[0].url).toContain("/users/kweku/collection/folders/0/releases?per_page=100&page=1");
    expect(seen[0].headers.Authorization).toBe("Discogs token=tok");
    expect(seen[0].headers["User-Agent"]).toBe("RecordGlobe/test");
  });

  it("backs off when the remaining-requests header runs low", async () => {
    const limiter = noWait();
    let paused = 0;
    limiter.pause = (ms) => {
      paused = ms;
    };
    const client = new DiscogsClient({
      token: "t",
      userAgent: "u",
      limiter,
      fetch: async () =>
        new Response(JSON.stringify({ id: 1, main_release: 2, year: 1973 }), {
          status: 200,
          headers: { "x-discogs-ratelimit-remaining": "1" },
        }),
    });
    expect(await client.master(1)).toMatchObject({ year: 1973 });
    expect(paused).toBeGreaterThan(0);
  });
});
