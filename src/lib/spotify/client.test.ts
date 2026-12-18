import { describe, expect, it } from "vitest";
import { RateLimiter } from "@/lib/http/rateLimiter";
import { SpotifyAuthError, SpotifyClient } from "./client";

const noWait = () => new RateLimiter(0, { now: () => 0, sleep: async () => {} });

function fakeSpotify(opts: { tokenStatus?: number; searchStatuses?: number[] } = {}) {
  let now = 0;
  const calls: { url: string; init?: RequestInit }[] = [];
  const searchStatuses = [...(opts.searchStatuses ?? [])];
  let tokens = 0;
  const client = new SpotifyClient({
    clientId: "id",
    clientSecret: "secret",
    limiter: noWait(),
    clock: { now: () => now, sleep: async () => {} },
    fetch: async (url, init) => {
      calls.push({ url, init });
      if (url.startsWith("https://accounts.spotify.com")) {
        const status = opts.tokenStatus ?? 200;
        if (status !== 200) return new Response("{}", { status });
        tokens++;
        return new Response(JSON.stringify({ access_token: `tok${tokens}`, expires_in: 3600 }), { status: 200 });
      }
      const status = searchStatuses.shift() ?? 200;
      if (status !== 200) return new Response("{}", { status });
      return new Response(
        JSON.stringify({ albums: { items: [{ id: "a1", name: "Zombie", album_type: "album", artists: [{ name: "Fela Kuti" }] }, null] } }),
        { status: 200 },
      );
    },
  });
  return { client, calls, advance: (ms: number) => (now += ms) };
}

describe("SpotifyClient", () => {
  it("fetches one app token for many searches and sends it as a bearer token", async () => {
    const { client, calls } = fakeSpotify();
    const first = await client.searchAlbums('album:"Zombie"');
    await client.searchAlbums('album:"Gentleman"');
    expect(first.map((a) => a.id)).toEqual(["a1"]); // null items dropped
    const tokenCalls = calls.filter((c) => c.url.startsWith("https://accounts.spotify.com"));
    expect(tokenCalls).toHaveLength(1);
    expect((tokenCalls[0].init?.headers as Record<string, string>).Authorization).toBe(`Basic ${btoa("id:secret")}`);
    expect(tokenCalls[0].init?.body).toBe("grant_type=client_credentials");
    const search = calls[1];
    expect(new URL(search.url).searchParams.get("type")).toBe("album");
    expect(new URL(search.url).searchParams.get("limit")).toBe("5");
    expect((search.init?.headers as Record<string, string>).Authorization).toBe("Bearer tok1");
  });

  it("gets a new token shortly before the old one expires", async () => {
    const { client, calls, advance } = fakeSpotify();
    await client.searchAlbums("a");
    advance(3540_000 + 1); // past expires_in minus the 60 s margin
    await client.searchAlbums("b");
    expect(calls.filter((c) => c.url.startsWith("https://accounts.spotify.com"))).toHaveLength(2);
    expect((calls.at(-1)!.init?.headers as Record<string, string>).Authorization).toBe("Bearer tok2");
  });

  it("refreshes the token once on a 401 from search", async () => {
    const { client, calls } = fakeSpotify({ searchStatuses: [401] });
    expect(await client.searchAlbums("a")).toHaveLength(1);
    expect(calls.filter((c) => c.url.startsWith("https://accounts.spotify.com"))).toHaveLength(2);
  });

  it("reports refused credentials as a setup error", async () => {
    const { client } = fakeSpotify({ tokenStatus: 400 });
    await expect(client.searchAlbums("a")).rejects.toBeInstanceOf(SpotifyAuthError);
  });

  it("retries a 429 through the shared limiter", async () => {
    const { client, calls } = fakeSpotify({ searchStatuses: [429] });
    expect(await client.searchAlbums("a")).toHaveLength(1);
    expect(calls.filter((c) => c.url.startsWith("https://api.spotify.com"))).toHaveLength(2);
  });
});
