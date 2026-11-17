import { getJson, RateLimiter, type FetchLike } from "@/lib/http/rateLimiter";

const BASE = "https://api.discogs.com";

/** Discogs "Various" pseudo-artist used on compilations. */
export const VARIOUS_ARTISTS_ID = 194;

export type DiscogsArtistRef = { id: number; name: string; anv?: string; join?: string };

export type CollectionRelease = {
  id: number; // release id
  instance_id: number;
  folder_id: number;
  date_added: string;
  basic_information: {
    id: number;
    master_id: number; // 0 = no master
    title: string;
    year: number; // 0 = unknown
    artists: DiscogsArtistRef[];
    genres?: string[];
    styles?: string[];
    cover_image?: string;
    thumb?: string;
  };
};

type CollectionPage = {
  pagination: { page: number; pages: number; items: number };
  releases: CollectionRelease[];
};

export type DiscogsMaster = { id: number; main_release: number; year: number };
export type DiscogsVersion = { id: number; country?: string; released?: string };
export type DiscogsRelease = { id: number; country?: string; year?: number };

/** "Fela Kuti (2)" -> "Fela Kuti": Discogs adds a number to tell same-named artists apart. */
export function cleanArtistName(name: string): string {
  return name.replace(/\s+\(\d+\)$/, "").trim();
}

/** Builds "Fela Kuti & Africa 70" from the artist list, using the name as credited (anv). */
export function artistsDisplay(artists: DiscogsArtistRef[]): string {
  return artists
    .map((a, i) => {
      const name = cleanArtistName(a.anv || a.name);
      const join = i < artists.length - 1 ? (a.join?.trim() ? ` ${a.join.trim()} ` : ", ") : "";
      return name + join;
    })
    .join("")
    .replace(/\s+,/g, ",")
    .trim();
}

/** Year of the earliest dated version; versions without a date are ignored. */
export function earliestVersion(versions: DiscogsVersion[]): DiscogsVersion | null {
  const dated = versions.filter((v) => /^\d{4}/.test(v.released ?? ""));
  if (dated.length === 0) return null;
  return dated.reduce((a, b) => ((b.released ?? "") < (a.released ?? "") ? b : a));
}

export class DiscogsClient {
  // Authenticated limit is 60/min; 1.1 s spacing stays under it with room for other clients.
  readonly limiter: RateLimiter;
  private headers: Record<string, string>;

  constructor(
    opts: { token: string; userAgent: string; fetch?: FetchLike; limiter?: RateLimiter },
  ) {
    this.limiter = opts.limiter ?? new RateLimiter(1100);
    this.headers = {
      Authorization: `Discogs token=${opts.token}`,
      "User-Agent": opts.userAgent,
      Accept: "application/json",
    };
    this.fetchImpl = opts.fetch;
  }
  private fetchImpl?: FetchLike;

  private get<T>(path: string) {
    return getJson<T>(BASE + path, {
      limiter: this.limiter,
      headers: this.headers,
      fetch: this.fetchImpl,
      onResponse: (res) => {
        // Slow down when Discogs says the minute's budget is nearly used up.
        const remaining = Number(res.headers.get("x-discogs-ratelimit-remaining"));
        if (Number.isFinite(remaining) && res.headers.has("x-discogs-ratelimit-remaining") && remaining <= 2) {
          this.limiter.pause(30_000);
        }
      },
    });
  }

  /** Every copy in the user's collection (folder 0 = all), following pagination. */
  async collection(username: string): Promise<CollectionRelease[]> {
    const all: CollectionRelease[] = [];
    for (let page = 1; ; page++) {
      const data = await this.get<CollectionPage>(
        `/users/${encodeURIComponent(username)}/collection/folders/0/releases?per_page=100&page=${page}&sort=added&sort_order=asc`,
      );
      if (!data) throw new Error(`Discogs collection for "${username}" not found (is it public, and the token right?)`);
      all.push(...data.releases);
      if (page >= data.pagination.pages) break;
    }
    return all;
  }

  master(id: number) {
    return this.get<DiscogsMaster>(`/masters/${id}`);
  }

  async masterVersions(id: number): Promise<DiscogsVersion[]> {
    const data = await this.get<{ versions: DiscogsVersion[] }>(
      `/masters/${id}/versions?per_page=100&sort=released&sort_order=asc`,
    );
    return data?.versions ?? [];
  }

  release(id: number) {
    return this.get<DiscogsRelease>(`/releases/${id}`);
  }
}
