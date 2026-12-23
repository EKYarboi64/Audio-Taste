# Record Globe

Import a Discogs collection and see each record on a world map, placed where its artist is from.

Stack: Next.js 16 (App Router, Cache Components) · Supabase (Postgres + Auth) · MapLibre GL (flat Web Mercator map) · Vitest.

## Setup

1. `npm install`
2. Copy `.env.example` to `.env.local` and fill in every value (Supabase keys, the one allowed email, Discogs username + personal access token, a MusicBrainz User-Agent with contact info).
3. Apply the database schema to your Supabase project:
   ```bash
   npx supabase link --project-ref <your-project-ref>
   npx supabase db push
   ```
4. In Supabase → Authentication → URL Configuration, add `http://localhost:3000/auth/confirm` (and your Vercel URL's `/auth/confirm`) to the redirect allow-list.
5. `npm run dev`, sign in with the allowed email, then open **Import**.

## How placement works

For each record, in order:

1. **Manual**: a place you chose yourself is never overwritten.
2. **Artist origin** (`place_source = 'system'`): MusicBrainz artist matched by its Discogs link; birthplace/formation city if it is in the artist's country, else their main area, walked up to the country.
3. **First-release country** (`'discogs'`): the country of the album's earliest release on Discogs, mapped through `src/lib/places/discogsCountry.ts`.
4. Otherwise **Unplaced**.

The import runs as a resumable job (`/api/import` starts it, `/api/import/step` does ~40 s of rate-limited lookups per call). Lookups are cached in shared tables, so re-imports only fetch what's new.

## Scripts

- `npm test`: unit tests (rate limiting, Discogs pagination, place resolution)
- `npm run build` / `npm run lint`
- `node scripts/build-geo.mjs <ne_50m_admin_0_countries.geojson>`: regenerates the country shapes and the places seed migration
