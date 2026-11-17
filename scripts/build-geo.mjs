// Builds the globe's country shapes and the `places` seed migration from Natural Earth data.
//
// Usage:
//   1. Download Natural Earth admin-0 countries (public domain, https://www.naturalearthdata.com):
//      https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson
//   2. node scripts/build-geo.mjs <path-to-ne_50m_admin_0_countries.geojson>
//
// Outputs:
//   public/geo/countries.geojson                         slimmed shapes ({ id, name } properties) for MapLibre
//   supabase/migrations/20261117000100_seed_places.sql   continents, sub-continents, countries, defunct countries

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const input = process.argv[2];
if (!input) {
  console.error("Usage: node scripts/build-geo.mjs <ne_50m_admin_0_countries.geojson>");
  process.exit(1);
}

// Parsed as plain JSON data; nothing in the file is executed.
const ne = JSON.parse(readFileSync(input, "utf8"));

// Continents and sub-continents, parents listed before children.
// Several sub-continents match region strings Discogs uses ("Scandinavia", "Benelux", ...)
// for the first-release-country fallback.
const CONTINENTS = [
  // id, name, parent, lat, lng
  ["C-AFRICA", "Africa", null, 5, 20],
  ["C-ANTARCTICA", "Antarctica", null, -80, 0],
  ["C-ASIA", "Asia", null, 34, 100],
  ["C-EUROPE", "Europe", null, 50, 10],
  ["C-NORTH-AMERICA", "North America", null, 45, -100],
  ["C-OCEANIA", "Oceania", null, -25, 140],
  ["C-SOUTH-AMERICA", "South America", null, -15, -60],
  ["C-WEST-AFRICA", "West Africa", "C-AFRICA", 12, -2],
  ["C-CENTRAL-AFRICA", "Central Africa", "C-AFRICA", 0, 18],
  ["C-EAST-AFRICA", "East Africa", "C-AFRICA", 0, 37],
  ["C-NORTH-AFRICA", "North Africa", "C-AFRICA", 27, 15],
  ["C-SOUTHERN-AFRICA", "Southern Africa", "C-AFRICA", -25, 25],
  ["C-SCANDINAVIA", "Scandinavia", "C-EUROPE", 62, 15],
  ["C-BENELUX", "Benelux", "C-EUROPE", 51, 5],
  ["C-MIDDLE-EAST", "Middle East", "C-ASIA", 29, 45],
  ["C-GCC", "Gulf Cooperation Council", "C-MIDDLE-EAST", 24, 50],
  ["C-SE-ASIA", "South East Asia", "C-ASIA", 5, 110],
  ["C-CENTRAL-AMERICA", "Central America", "C-NORTH-AMERICA", 13, -86],
  ["C-CARIBBEAN", "Caribbean", "C-NORTH-AMERICA", 18, -72],
  ["C-AUSTRALASIA", "Australasia", "C-OCEANIA", -30, 150],
];

const CONTINENT_BY_NE = {
  Africa: "C-AFRICA",
  Antarctica: "C-ANTARCTICA",
  Asia: "C-ASIA",
  Europe: "C-EUROPE",
  "North America": "C-NORTH-AMERICA",
  Oceania: "C-OCEANIA",
  "South America": "C-SOUTH-AMERICA",
};

// Natural Earth SUBREGION -> sub-continent. Countries in a mapped subregion get it as their parent;
// others ("Western Europe", ...) parent straight to their continent.
const SUBCONTINENT_BY_NE = {
  "Western Africa": "C-WEST-AFRICA",
  "Middle Africa": "C-CENTRAL-AFRICA",
  "Eastern Africa": "C-EAST-AFRICA",
  "Northern Africa": "C-NORTH-AFRICA",
  "Southern Africa": "C-SOUTHERN-AFRICA",
};

// Defunct countries that appear in Discogs data and MusicBrainz areas.
const DEFUNCT = [
  ["H-SU", "Soviet Union", "C-EUROPE", "SU", 55.75, 37.62],
  ["H-YU", "Yugoslavia", "C-EUROPE", "YU", 44.0, 20.5],
  ["H-CS", "Czechoslovakia", "C-EUROPE", "CS", 49.5, 17.0],
  ["H-DD", "East Germany", "C-EUROPE", "DD", 52.5, 13.0],
];

const round = (n) => Math.round(n * 100) / 100; // ~1 km precision is plenty for a globe
const roundCoords = (c) => (typeof c[0] === "number" ? [round(c[0]), round(c[1])] : c.map(roundCoords));

const countries = [];
const features = [];
for (const f of ne.features) {
  const p = f.properties;
  const iso = p.ISO_A2_EH && p.ISO_A2_EH !== "-99" ? p.ISO_A2_EH : null;
  const name = p.NAME_LONG || p.NAME;
  features.push({
    type: "Feature",
    properties: { id: iso, name },
    geometry: { type: f.geometry.type, coordinates: roundCoords(f.geometry.coordinates) },
  });
  if (!iso || countries.some((c) => c.id === iso)) continue;
  countries.push({
    id: iso,
    name,
    parent: SUBCONTINENT_BY_NE[p.SUBREGION] ?? CONTINENT_BY_NE[p.CONTINENT] ?? null,
    lat: round(p.LABEL_Y),
    lng: round(p.LABEL_X),
  });
}
countries.sort((a, b) => a.id.localeCompare(b.id));

mkdirSync(join(root, "public", "geo"), { recursive: true });
writeFileSync(
  join(root, "public", "geo", "countries.geojson"),
  JSON.stringify({ type: "FeatureCollection", features }),
);

const q = (s) => (s == null ? "null" : `'${String(s).replace(/'/g, "''")}'`);
const rows = [
  ...CONTINENTS.map(([id, name, parent, lat, lng]) =>
    `(${q(id)}, 'continent', ${q(name)}, ${q(parent)}, null, ${lat}, ${lng})`),
  ...countries.map((c) => `(${q(c.id)}, 'country', ${q(c.name)}, ${q(c.parent)}, ${q(c.id)}, ${c.lat}, ${c.lng})`),
  ...DEFUNCT.map(([id, name, parent, iso, lat, lng]) =>
    `(${q(id)}, 'country', ${q(name)}, ${q(parent)}, ${q(iso)}, ${lat}, ${lng})`),
];

// A single multi-row INSERT checks foreign keys at the end of the statement, so parent order
// inside it doesn't matter; CONTINENTS is still kept parents-first for readability.
const sql = `-- Generated by scripts/build-geo.mjs from Natural Earth admin-0 countries (public domain).
-- ${CONTINENTS.length} continents/sub-continents, ${countries.length} countries, ${DEFUNCT.length} defunct countries.
-- Cities and regions are added by the import as artists' origins are discovered.

insert into public.places (id, level, name, parent_id, iso_code, lat, lng) values
${rows.join(",\n")}
on conflict (id) do nothing;
`;
writeFileSync(join(root, "supabase", "migrations", "20261117000100_seed_places.sql"), sql);

console.log(`continents: ${CONTINENTS.length}, countries: ${countries.length}, shapes: ${features.length}`);
