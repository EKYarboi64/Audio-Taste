import { getJson, HttpError, RateLimiter, realClock, type Clock, type FetchLike } from "@/lib/http/rateLimiter";

const API = "https://api.spotify.com/v1";
const TOKEN_URL = "https://accounts.spotify.com/api/token";

export type SpotifyAlbum = {
  id: string;
  name: string;
  album_type: string; // "album" | "single" | "compilation"
  release_date?: string; // "1973", "1973-05" or "1973-05-01"
  artists: { name: string }[];
};

/** The app's own credentials were refused: a setup problem, not a property of any release. */
export class SpotifyAuthError extends Error {}

/**
 * Catalog search with an app-only token (client credentials), so no listener ever signs in.
 * Used only to find a release's Spotify album ID; playback is Spotify's own embed.
 */
export class SpotifyClient {
  // Spotify doesn't publish a number (it's a rolling 30 s window); ~4/s has headroom, and 429s back off.
  readonly limiter: RateLimiter;
  private token: { value: string; expiresAt: number } | null = null;
  private fetchImpl?: FetchLike;
  private clock: Clock;
  private auth: string;

  constructor(opts: { clientId: string; clientSecret: string; fetch?: FetchLike; limiter?: RateLimiter; clock?: Clock }) {
    this.limiter = opts.limiter ?? new RateLimiter(250);
    this.fetchImpl = opts.fetch;
    this.clock = opts.clock ?? realClock;
    this.auth = "Basic " + btoa(`${opts.clientId}:${opts.clientSecret}`);
  }

  /** A cached token, fetched again a minute before it expires (they last an hour). */
  async accessToken(): Promise<string> {
    if (this.token && this.clock.now() < this.token.expiresAt) return this.token.value;
    const res = await (this.fetchImpl ?? fetch)(TOKEN_URL, {
      method: "POST",
      headers: { Authorization: this.auth, "Content-Type": "application/x-www-form-urlencoded" },
      body: "grant_type=client_credentials",
      cache: "no-store",
    });
    if (res.status === 400 || res.status === 401) throw new SpotifyAuthError(`Spotify refused the app credentials (HTTP ${res.status})`);
    if (!res.ok) throw new HttpError(res.status, TOKEN_URL);
    const body = (await res.json()) as { access_token: string; expires_in: number };
    this.token = { value: body.access_token, expiresAt: this.clock.now() + (body.expires_in - 60) * 1000 };
    return body.access_token;
  }

  /** Album search. Development Mode caps `limit` at 10. */
  async searchAlbums(q: string, limit = 5): Promise<SpotifyAlbum[]> {
    const url = `${API}/search?${new URLSearchParams({ q, type: "album", limit: String(limit) })}`;
    for (let attempt = 0; ; attempt++) {
      try {
        const data = await getJson<{ albums?: { items: (SpotifyAlbum | null)[] } }>(url, {
          limiter: this.limiter,
          headers: { Authorization: `Bearer ${await this.accessToken()}` },
          fetch: this.fetchImpl,
        });
        return (data?.albums?.items ?? []).filter((a): a is SpotifyAlbum => !!a);
      } catch (e) {
        // A token revoked early: get a fresh one once, then give up.
        if (e instanceof HttpError && e.status === 401 && attempt === 0) {
          this.token = null;
          continue;
        }
        throw e;
      }
    }
  }
}
