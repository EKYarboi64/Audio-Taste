export type PlaceRow = {
  id: string;
  level: "continent" | "country" | "region" | "city";
  name: string;
  parent_id: string | null;
  iso_code: string | null;
  mbid: string | null;
  lat?: number | null;
  lng?: number | null;
};

// MusicBrainz uses user-assigned codes for some areas.
const MB_SPECIAL_ISO: Record<string, string | null> = {
  XE: "C-EUROPE", // Europe
  XC: "H-CS", // Czechoslovakia
  XG: "H-DD", // East Germany
  XW: null, // [Worldwide]
  XU: null, // [Unknown]
};

export const normalizeName = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** In-memory view of the `places` table for one import step (a few hundred rows). */
export class PlaceIndex {
  private byId = new Map<string, PlaceRow>();
  private byMbid = new Map<string, PlaceRow>();
  private countryByIso = new Map<string, PlaceRow>();
  private byName = new Map<string, PlaceRow>();

  constructor(rows: PlaceRow[]) {
    rows.forEach((r) => this.add(r));
  }

  add(r: PlaceRow) {
    this.byId.set(r.id, r);
    if (r.mbid) this.byMbid.set(r.mbid, r);
    if (r.level === "country" && r.iso_code) this.countryByIso.set(r.iso_code.toUpperCase(), r);
    if (r.level === "country" || r.level === "continent") {
      const key = normalizeName(r.name);
      if (!this.byName.has(key)) this.byName.set(key, r);
    }
  }

  get(id: string) {
    return this.byId.get(id);
  }

  has(id: string) {
    return this.byId.has(id);
  }

  findByMbid(mbid: string) {
    return this.byMbid.get(mbid);
  }

  /** Country (or continent, for MusicBrainz's "Europe") place id for an ISO 3166-1 code. */
  countryIdForIso(code: string | null | undefined): string | null {
    if (!code) return null;
    const upper = code.toUpperCase();
    if (upper in MB_SPECIAL_ISO) return MB_SPECIAL_ISO[upper];
    return this.countryByIso.get(upper)?.id ?? null;
  }

  findCountryOrContinentByName(name: string) {
    return this.byName.get(normalizeName(name));
  }

  /** Walks up to the nearest country ancestor (or self). */
  countryOf(id: string | null | undefined): PlaceRow | null {
    let cur = id ? this.byId.get(id) : undefined;
    for (let hops = 0; cur && hops < 10; hops++) {
      if (cur.level === "country") return cur;
      cur = cur.parent_id ? this.byId.get(cur.parent_id) : undefined;
    }
    return null;
  }
}
