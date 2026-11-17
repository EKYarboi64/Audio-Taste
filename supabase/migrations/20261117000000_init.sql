-- Record Globe: initial schema (M0/M1)
-- Shared cache tables hold public music metadata (no user data) and build up the app's own record database.
-- Per-user tables are protected by Row Level Security.
--
-- NOTE: fetched_at / fetch_attempts were deliberately left off artists, masters and releases.
-- Revisit when the caching / data-retention decision is made (PRD §8 "check each API's terms").

create extension if not exists pg_trgm;

-- ───────────────────────── Places (globe locations, hierarchical) ─────────────────────────
-- level: 'continent' (continents and sub-continents such as Scandinavia or Benelux),
--        'country', 'region' (state / province / subdivision), 'city'.
-- id is a stable code:
--   continent  'C-EUROPE', 'C-SCANDINAVIA'
--   country    ISO 3166-1 alpha-2 ('GB', 'NG'); defunct countries 'H-SU', 'H-YU', 'H-CS'
--   region     ISO 3166-2 when MusicBrainz has one ('US-CA'), else 'mb:<area mbid>'
--   city       'mb:<area mbid>'
create table public.places (
  id            text primary key,
  level         text not null check (level in ('continent', 'country', 'region', 'city')),
  name          text not null,
  parent_id     text references public.places (id),
  iso_code      text,              -- ISO 3166-1 (countries) or ISO 3166-2 (regions)
  mbid          uuid unique,       -- MusicBrainz area id, when known
  wikidata_id   text,              -- e.g. 'Q24826' (Liverpool); source of coordinates for cities/regions
  lat           double precision,  -- NULL = no coordinates found; the globe uses the nearest ancestor's
  lng           double precision
);

create index places_parent_idx on public.places (parent_id);
create index places_level_idx on public.places (level);
create index places_iso_idx on public.places (iso_code);

-- ───────────────────────── Shared cache: Discogs + MusicBrainz ─────────────────────────

create table public.artists (
  discogs_artist_id  bigint primary key,
  name               text not null,
  mbid               uuid,                 -- MusicBrainz artist id; NULL if MusicBrainz has no match
  -- Artist's origin: the most specific place known (city if available, else region/country).
  origin_place_id    text references public.places (id),
  -- Import progress marker (not a cache-freshness field): has MusicBrainz been asked about this artist yet?
  lookup_status      text not null default 'pending' check (lookup_status in ('pending', 'found', 'not_found'))
);

create index artists_pending_idx on public.artists (discogs_artist_id) where lookup_status = 'pending';

create table public.masters (
  master_id             bigint primary key,
  main_release_id       bigint,   -- NULL = master not fetched from Discogs yet
  original_year         int,      -- year the album first came out (NULL/0 = unknown)
  -- Country of the album's earliest release. Only fetched when needed as a placement fallback.
  -- NULL = not fetched yet; 'Unknown' = fetched, Discogs has no country.
  original_country_raw  text
);

create index masters_original_year_idx on public.masters (original_year);

create table public.releases (
  discogs_release_id    bigint primary key,
  title                 text not null,
  artists_display       text not null,      -- e.g. 'Fela Kuti & Africa 70'
  artists               jsonb not null default '[]'::jsonb,
  primary_artist_id     bigint references public.artists (discogs_artist_id),
  master_id             bigint references public.masters (master_id),
  pressing_year         int,                -- year of this specific pressing (NULL/0 = unknown)
  -- Discogs 'country': where this release was issued (label / pressing plant), NOT the artist's origin.
  -- Only fetched when needed as a fallback for releases without a master.
  -- NULL = not fetched yet; 'Unknown' = fetched, Discogs has no country.
  pressing_country_raw  text,
  genres                text[] not null default '{}',
  styles                text[] not null default '{}',
  -- formats             jsonb not null default '[]'::jsonb,   -- parked for now
  -- labels              jsonb not null default '[]'::jsonb,   -- parked for now
  cover_url             text,
  thumb_url             text,
  search_tsv            tsvector generated always as (
    to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(artists_display, ''))
  ) stored
);

create index releases_search_tsv_idx on public.releases using gin (search_tsv);
create index releases_title_trgm_idx on public.releases using gin (title gin_trgm_ops);
create index releases_artists_trgm_idx on public.releases using gin (artists_display gin_trgm_ops);
create index releases_genres_idx on public.releases using gin (genres);
create index releases_master_idx on public.releases (master_id);
create index releases_artist_idx on public.releases (primary_artist_id);

-- ───────────────────────── Per-user tables ─────────────────────────

create table public.collection_items (
  id                    bigint generated always as identity primary key,
  user_id               uuid not null references auth.users (id) on delete cascade,
  -- Discogs id for this physical copy. Duplicates and multiple pressings stay as separate rows.
  -- Consider removing in a later phase when the app no longer depends on the Discogs API.
  discogs_instance_id   bigint not null,
  release_id            bigint not null references public.releases (discogs_release_id),
  folder_id             bigint,              -- Discogs collection folder this copy sits in
  date_added            timestamptz,         -- when the copy was added to the Discogs collection
  -- Where this record sits on the globe. The globe, filters and side panel read only this.
  -- NULL = Unplaced. Lives on the user's copy so a manual fix only affects this user.
  place_id              text references public.places (id),
  -- How place_id was decided: 'system' = app-derived artist origin (MusicBrainz),
  -- 'discogs' = fallback from Discogs first-release country, 'manual' = chosen by the user.
  place_source          text check (place_source in ('system', 'discogs', 'manual')),
  unique (user_id, discogs_instance_id),
  check ((place_id is null) = (place_source is null))
);

create index collection_items_user_place_idx on public.collection_items (user_id, place_id);
create index collection_items_unplaced_idx on public.collection_items (user_id) where place_id is null;
create index collection_items_release_idx on public.collection_items (release_id);

create table public.import_jobs (
  id              bigint generated always as identity primary key,
  user_id         uuid not null references auth.users (id) on delete cascade,
  status          text not null default 'running' check (status in ('running', 'done', 'failed')),
  total           int not null default 0,      -- records in the Discogs collection
  lookups_done    int not null default 0,      -- external API lookups completed so far
  lookups_failed  int not null default 0,
  error           text,
  started_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  finished_at     timestamptz
);

create index import_jobs_user_idx on public.import_jobs (user_id, started_at desc);

-- ───────────────────────── Row Level Security ─────────────────────────
-- Shared cache + places: any signed-in user may read; only the server (service role, which bypasses RLS) writes.
alter table public.places enable row level security;
alter table public.artists enable row level security;
alter table public.masters enable row level security;
alter table public.releases enable row level security;
alter table public.collection_items enable row level security;
alter table public.import_jobs enable row level security;

create policy "places readable" on public.places for select to authenticated using (true);
create policy "artists readable" on public.artists for select to authenticated using (true);
create policy "masters readable" on public.masters for select to authenticated using (true);
create policy "releases readable" on public.releases for select to authenticated using (true);

create policy "own items: read" on public.collection_items
  for select to authenticated using (user_id = (select auth.uid()));
create policy "own items: update" on public.collection_items
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy "own jobs: read" on public.import_jobs
  for select to authenticated using (user_id = (select auth.uid()));

-- Inserts/deletes of collection items and jobs happen server-side with the service role,
-- after the API route has verified the signed-in user.

-- ───────────────────────── Read helpers ─────────────────────────
-- Record counts for the signed-in user, rolled up to one level of the place hierarchy
-- (e.g. 'country' for the zoomed-out globe). Records placed above that level (a continent-only
-- placement when viewing countries) keep their own place so they still appear.
-- p_user_id is only used when there is no signed-in user, i.e. server code using the service role
-- (the local dev login bypass). A signed-in caller always gets their own auth.uid(), and an anon
-- caller still hits RLS on collection_items (security invoker), so it can't read anyone's rows.
create or replace function public.place_counts(p_level text default 'country', p_user_id uuid default null)
returns table (place_id text, level text, name text, lat double precision, lng double precision, record_count bigint)
language sql stable security invoker set search_path = public as $$
  with recursive chain as (
    select ci.id as item_id, p.id, p.level, p.parent_id, 0 as depth
    from public.collection_items ci
    join public.places p on p.id = ci.place_id
    where ci.user_id = coalesce((select auth.uid()), p_user_id)
    union all
    select c.item_id, p.id, p.level, p.parent_id, c.depth + 1
    from chain c
    join public.places p on p.id = c.parent_id
    where c.level <> p_level
  ),
  picked as (
    select distinct on (item_id) item_id, id
    from chain
    order by item_id, (level = p_level) desc, depth asc
  )
  select p.id, p.level, p.name, p.lat, p.lng, count(*)::bigint
  from picked
  join public.places p on p.id = picked.id
  group by p.id
$$;
