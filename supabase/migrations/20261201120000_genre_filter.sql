-- F7 genre filter. Every globe read now also takes an optional genre filter, applied next to the F6 year
-- filter in filtered_items, so counts, lists and totals keep agreeing.
--   p_genres  jsonb object: genre -> styles picked under it, e.g. {"Jazz": [], "Funk / Soul": ["Afrobeat"]}.
--             A record matches if it has ANY listed genre; for a genre with styles listed it must also have
--             one of those styles. NULL / {} = no genre filter.
-- Year and genre filters combine with AND. With a genre filter on, records with no genre never match.
-- Same security model as before: p_user_id is only used when there is no signed-in user.

-- The return type and parameters change, so drop and recreate (create-or-replace can't change the return
-- type, and extra parameters would leave overloads that PostgREST can't choose between).
drop function if exists public.place_counts(text, uuid, text, int, int, int[]);
drop function if exists public.place_records(text, text, uuid, text, int, int, int[]);
drop function if exists public.collection_summary(uuid, text, int, int, int[]);
drop function if exists public.filtered_items(uuid, text, int, int, int[]);

create function public.filtered_items(
  p_user_id uuid default null,
  p_year_basis text default 'original',
  p_year_from int default null,
  p_year_to int default null,
  p_decades int[] default null,
  p_genres jsonb default null
)
returns table (
  id bigint, place_id text, year int,
  year_match boolean, genre_known boolean, genre_match boolean, matches boolean
)
language sql stable security invoker set search_path = public as $$
  select ci.id, ci.place_id, y.year, f.year_match, f.genre_known, f.genre_match, f.year_match and f.genre_match
  from public.collection_items ci
  join public.releases r on r.discogs_release_id = ci.release_id
  left join public.masters m on m.master_id = r.master_id
  cross join lateral (
    select case
      when p_year_basis = 'pressing' then nullif(r.pressing_year, 0)
      else coalesce(nullif(m.original_year, 0), nullif(r.pressing_year, 0))
    end as year
  ) y
  cross join lateral (
    select
      case
        when coalesce(cardinality(p_decades), 0) = 0 and p_year_from is null and p_year_to is null then true
        when y.year is null then false
        else (coalesce(cardinality(p_decades), 0) = 0 or (y.year / 10) * 10 = any (p_decades))
          and (p_year_from is null or y.year >= p_year_from)
          and (p_year_to is null or y.year <= p_year_to)
      end as year_match,
      coalesce(cardinality(r.genres), 0) > 0 as genre_known,
      case
        when p_genres is null or jsonb_typeof(p_genres) <> 'object' or p_genres = '{}'::jsonb then true
        else exists (
          select 1 from jsonb_each(p_genres) g(name, styles)
          where g.name = any (r.genres)
            and (jsonb_typeof(g.styles) <> 'array' or jsonb_array_length(g.styles) = 0
                 or exists (select 1 from jsonb_array_elements_text(g.styles) s(style) where s.style = any (r.styles)))
        )
      end as genre_match
  ) f
  where ci.user_id = coalesce((select auth.uid()), p_user_id)
$$;

create function public.place_counts(
  p_level text default 'country',
  p_user_id uuid default null,
  p_year_basis text default 'original',
  p_year_from int default null,
  p_year_to int default null,
  p_decades int[] default null,
  p_genres jsonb default null
)
returns table (place_id text, level text, name text, lat double precision, lng double precision, record_count bigint)
language sql stable security invoker set search_path = public as $$
  with recursive chain as (
    select fi.id as item_id, p.id, p.level, p.parent_id, 0 as depth
    from public.filtered_items(p_user_id, p_year_basis, p_year_from, p_year_to, p_decades, p_genres) fi
    join public.places p on p.id = fi.place_id
    where fi.matches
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
returns table (item_id bigint, release_id bigint, title text, artists_display text, thumb_url text, year int)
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
  select ci.id, r.discogs_release_id, r.title, r.artists_display, r.thumb_url, picked.year
  from picked
  join public.collection_items ci on ci.id = picked.item_id
  join public.releases r on r.discogs_release_id = ci.release_id
  where picked.id = p_place_id
  order by lower(r.artists_display), lower(r.title), ci.id
$$;

-- Totals for the side panel in one pass. The two "hidden" counts are each about one filter, so a record
-- with neither a year nor a genre can appear in both.
create function public.collection_summary(
  p_user_id uuid default null,
  p_year_basis text default 'original',
  p_year_from int default null,
  p_year_to int default null,
  p_decades int[] default null,
  p_genres jsonb default null
)
returns table (
  collection_total bigint, matching_total bigint, matching_unplaced bigint,
  unknown_year_hidden bigint, unknown_genre_hidden bigint
)
language sql stable security invoker set search_path = public as $$
  select
    count(*),
    count(*) filter (where matches),
    count(*) filter (where matches and place_id is null),
    count(*) filter (where not year_match and year is null),
    count(*) filter (where not genre_match and not genre_known)
  from public.filtered_items(p_user_id, p_year_basis, p_year_from, p_year_to, p_decades, p_genres)
$$;

-- Genre buttons and their style sub-filters for the signed-in user's whole collection (not narrowed by any
-- filter). Discogs doesn't tie a style to a genre, so a genre's styles are the styles on records with it.
-- Rows with style NULL are the genre's own record count.
create function public.collection_genres(p_user_id uuid default null)
returns table (genre text, style text, record_count bigint)
language sql stable security invoker set search_path = public as $$
  select g.genre, s.style, count(distinct ci.id)
  from public.collection_items ci
  join public.releases r on r.discogs_release_id = ci.release_id
  cross join lateral unnest(r.genres) g(genre)
  left join lateral unnest(r.styles) s(style) on true
  where ci.user_id = coalesce((select auth.uid()), p_user_id)
  group by grouping sets ((g.genre), (g.genre, s.style))
  having grouping(s.style) = 1 or s.style is not null
$$;
