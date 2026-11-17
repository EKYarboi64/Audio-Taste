import type { PlaceIndex } from "./placeIndex";

/**
 * Discogs `country` strings whose wording differs from our place names. Discogs's country is
 * where a release was issued, so this is used only for the fallback placement.
 * null = deliberately unplaceable (spans continents, or no information).
 */
export const DISCOGS_COUNTRY_ALIASES: Record<string, string | null> = {
  UK: "GB",
  US: "US",
  USA: "US",
  Russia: "RU",
  "South Korea": "KR",
  "North Korea": "KP",
  "Ivory Coast": "CI",
  "Congo, Democratic Republic of the": "CD",
  "Congo, Republic of the": "CG",
  Zaire: "CD",
  Laos: "LA",
  Brunei: "BN",
  Macedonia: "MK",
  Swaziland: "SZ",
  "Cape Verde": "CV",
  Gambia: "GM",
  "Faroe Islands": "FO",
  "Bosnia & Herzegovina": "BA",
  "Trinidad & Tobago": "TT",
  "Antigua & Barbuda": "AG",
  "Saint Kitts & Nevis": "KN",
  "Saint Vincent & Grenadines": "VC",
  "Sao Tome & Principe": "ST",
  "Turks & Caicos Islands": "TC",
  "Micronesia, Federated States of": "FM",
  Burma: "MM",
  Czechia: "CZ",
  USSR: "H-SU",
  Yugoslavia: "H-YU",
  Czechoslovakia: "H-CS",
  "German Democratic Republic (GDR)": "H-DD",
  "East Germany": "H-DD",
  "West Germany": "DE",
  "Serbia and Montenegro": "C-EUROPE",
  Europe: "C-EUROPE",
  "UK & Europe": "C-EUROPE",
  "UK & Ireland": "C-EUROPE",
  "UK, Europe & Israel": "C-EUROPE",
  "Germany, Austria, & Switzerland": "C-EUROPE",
  "France & Benelux": "C-EUROPE",
  "UK & France": "C-EUROPE",
  Benelux: "C-BENELUX",
  Scandinavia: "C-SCANDINAVIA",
  "USA & Canada": "C-NORTH-AMERICA",
  "US & Canada": "C-NORTH-AMERICA",
  "Australia & New Zealand": "C-AUSTRALASIA",
  Australasia: "C-AUSTRALASIA",
  "Gulf Cooperation Council": "C-GCC",
  "Middle East": "C-MIDDLE-EAST",
  "South East Asia": "C-SE-ASIA",
  "Central America": "C-CENTRAL-AMERICA",
  Caribbean: "C-CARIBBEAN",
  "West Africa": "C-WEST-AFRICA",
  "North & South America": null,
  "UK, Europe & US": null,
  "Europe & US": null,
  Worldwide: null,
  Unknown: null,
};

/** Place id for a Discogs country string, or null if it can't (or shouldn't) be placed. */
export function placeForDiscogsCountry(raw: string | null | undefined, places: PlaceIndex): string | null {
  const s = raw?.trim();
  if (!s) return null;
  if (Object.hasOwn(DISCOGS_COUNTRY_ALIASES, s)) {
    const id = DISCOGS_COUNTRY_ALIASES[s];
    return id && places.has(id) ? id : null;
  }
  return places.findCountryOrContinentByName(s)?.id ?? null;
}
