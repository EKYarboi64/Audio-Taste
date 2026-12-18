-- Spotify previews. A separate mapping table from Discogs release -> Spotify album, so the existing tables
-- stay as they are. Shared cache like artists/masters: one row per release, filled once by the import job
-- (or on first click), read by any signed-in user, written only by the server (service role).
--   No row        = not matched yet.
--   'found'       = spotify_album_id is the match (link: https://open.spotify.com/album/<id>).
--   'not_found'   = searched, nothing good enough; spotify_album_id is null.
--   'manual'      = set by hand (reserved for a later "paste a Spotify link" override). Automatic
--                   matching only ever inserts, so it never overwrites any existing row.
create table public.release_spotify (
  discogs_release_id bigint primary key references public.releases (discogs_release_id) on delete cascade,
  spotify_album_id   text,
  status             text not null check (status in ('found', 'not_found', 'manual')),
  matched_at         timestamptz not null default now(),
  check ((status = 'not_found') = (spotify_album_id is null))
);

alter table public.release_spotify enable row level security;
create policy "release_spotify readable" on public.release_spotify for select to authenticated using (true);

-- place_records also returns the Spotify match, so a click needs no extra request. The return type changes,
-- so drop and recreate (same signature as 20261201120000_genre_filter.sql, body unchanged apart from the join).
drop function if exists public.place_records(text, text, uuid, text, int, int, int[], jsonb);

create function public.place_records(
  p_place_id text,
  p_level text default 'country',
  p_user_id uuid default null,
  p_year_basis text default 'original',
  p_year_from int default null,
  p_year_to int default null,
  p_decades int[] default null,
  p_genres jsonb default null
)
returns table (
  item_id bigint, release_id bigint, title text, artists_display text, thumb_url text, year int,
  spotify_album_id text, spotify_status text
)
language sql stable security invoker set search_path = public as $$
  with recursive chain as (
    select fi.id as item_id, fi.year, p.id, p.level, p.parent_id, 0 as depth
    from public.filtered_items(p_user_id, p_year_basis, p_year_from, p_year_to, p_decades, p_genres) fi
    join public.places p on p.id = fi.place_id
    where fi.matches
    union all
    select c.item_id, c.year, p.id, p.level, p.parent_id, c.depth + 1
    from chain c
    join public.places p on p.id = c.parent_id
    where c.level <> p_level
  ),
  picked as (
    select distinct on (item_id) item_id, year, id
    from chain
    order by item_id, (level = p_level) desc, depth asc
  )
  select ci.id, r.discogs_release_id, r.title, r.artists_display, r.thumb_url, picked.year,
         s.spotify_album_id, s.status
  from picked
  join public.collection_items ci on ci.id = picked.item_id
  join public.releases r on r.discogs_release_id = ci.release_id
  left join public.release_spotify s on s.discogs_release_id = r.discogs_release_id
  where picked.id = p_place_id
  order by lower(r.artists_display), lower(r.title), ci.id
$$;
