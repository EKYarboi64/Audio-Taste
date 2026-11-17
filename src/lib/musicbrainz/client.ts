import { getJson, RateLimiter, type FetchLike } from "@/lib/http/rateLimiter";

const BASE = "https://musicbrainz.org/ws/2";

export type MbArea = {
  id: string;
  name: string;
  type?: string | null; // 'Country', 'Subdivision', 'County', 'City', 'Municipality', 'District', 'Island', ...
  "iso-3166-1-codes"?: string[];
  "iso-3166-2-codes"?: string[];
  relations?: Array<{ type: string; direction: "forward" | "backward"; area?: MbArea }>;
};

export type MbArtist = {
  id: string;
  name: string;
  country?: string | null;
  area?: MbArea | null;
  "begin-area"?: MbArea | null;
};

type MbUrl = { relations?: Array<{ "target-type": string; artist?: { id: string } }> };

export class MusicBrainzClient {
  // MusicBrainz allows 1 request/second per client.
  readonly limiter: RateLimiter;
  private headers: Record<string, string>;
  private fetchImpl?: FetchLike;

  constructor(opts: { userAgent: string; fetch?: FetchLike; limiter?: RateLimiter }) {
    this.limiter = opts.limiter ?? new RateLimiter(1100);
    this.headers = { "User-Agent": opts.userAgent, Accept: "application/json" };
    this.fetchImpl = opts.fetch;
  }

  private get<T>(path: string) {
    return getJson<T>(`${BASE}${path}${path.includes("?") ? "&" : "?"}fmt=json`, {
      limiter: this.limiter,
      headers: this.headers,
      fetch: this.fetchImpl,
    });
  }

  /** Exact match via the Discogs artist URL that MusicBrainz editors link to artists. */
  async artistIdForDiscogs(discogsArtistId: number): Promise<string | null> {
    const resource = encodeURIComponent(`https://www.discogs.com/artist/${discogsArtistId}`);
    const data = await this.get<MbUrl>(`/url?resource=${resource}&inc=artist-rels`);
    const rel = data?.relations?.find((r) => r["target-type"] === "artist" && r.artist);
    return rel?.artist?.id ?? null;
  }

  artist(mbid: string) {
    return this.get<MbArtist>(`/artist/${mbid}`);
  }

  area(mbid: string) {
    return this.get<MbArea>(`/area/${mbid}?inc=area-rels`);
  }
}

/** The area this one is "part of", from an area lookup with area-rels. */
export function parentArea(area: MbArea): MbArea | null {
  const rel = area.relations?.find((r) => r.type === "part of" && r.direction === "backward" && r.area);
  return rel?.area ?? null;
}

export function areaLevel(type: string | null | undefined): "country" | "region" | "city" {
  if (type === "Country") return "country";
  if (type === "City" || type === "Municipality" || type === "District") return "city";
  return "region";
}
