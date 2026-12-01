-- F6 year filter. Every globe read (place_counts, place_records, collection_summary) now takes the same
-- optional year filter, applied in one place (filtered_items) so counts, lists and totals always agree.
--   p_year_basis 'original' = album's first release year, falling back to the pressing year for releases
--                             with no master; 'pressing' = this copy's pressing year. 0/NULL = unknown.
--   p_decades    decade starts (1960 = 1960–1969), any combination; or
--   p_year_from / p_year_to  inclusive bounds, either may be NULL.
-- With no filter every record matches. With a filter, unknown-year records never match.
-- Same security model as before: p_user_id is only used when there is no signed-in user.

create or replace function public.filtered_items(
  p_user_id uuid default null,
  p_year_basis text default 'original',
  p_year_from int default null,
  p_year_to int default null,
  p_decades int[] default null
)
returns table (id bigint, place_id text, year int, matches boolean)
language sql stable security invoker set search_path = public as $$
  select ci.id, ci.place_id, y.year,
    case
      when coalesce(cardinality(p_decades), 0) = 0 and p_year_from is null and p_year_to is null then true
      when y.year is null then false
      else (coalesce(cardinality(p_decades), 0) = 0 or (y.year / 10) * 10 = any (p_decades))
        and (p_year_from is null or y.year >= p_year_from)
        and (p_year_to is null or y.year <= p_year_to)
    end
  from public.collection_items ci
  join public.releases r on r.discogs_release_id = ci.release_id
  left join public.masters m on m.master_id = r.master_id
  cross join lateral (
    select case
      when p_year_basis = 'pressing' then nullif(r.pressing_year, 0)
      else coalesce(nullif(m.original_year, 0), nullif(r.pressing_year, 0))
    end as year
  ) y
  where ci.user_id = coalesce((select auth.uid()), p_user_id)
$$;

-- Drop the old signatures first: adding parameters with create-or-replace would leave overloads,
-- which PostgREST can't choose between.
drop function if exists public.place_counts(text, uuid);
drop function if exists public.place_records(text, text, uuid);

create function public.place_counts(
  p_level text default 'country',
  p_user_id uuid default null,
  p_year_basis text default 'original',
  p_year_from int default null,
  p_year_to int default null,
  p_decades int[] default null
)
returns table (place_id text, level text, name text, lat double precision, lng double precision, record_count bigint)
language sql stable security invoker set search_path = public as $$
  with recursive chain as (
    select fi.id as item_id, p.id, p.level, p.parent_id, 0 as depth
    from public.filtered_items(p_user_id, p_year_basis, p_year_from, p_year_to, p_decades) fi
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
  p_decades int[] default null
)
returns table (item_id bigint, release_id bigint, title text, artists_display text, thumb_url text, year int)
language sql stable security invoker set search_path = public as $$
  with recursive chain as (
    select fi.id as item_id, fi.year, p.id, p.level, p.parent_id, 0 as depth
    from public.filtered_items(p_user_id, p_year_basis, p_year_from, p_year_to, p_decades) fi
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

-- Totals for the side panel in one pass.
create or replace function public.collection_summary(
  p_user_id uuid default null,
  p_year_basis text default 'original',
  p_year_from int default null,
  p_year_to int default null,
  p_decades int[] default null
)
returns table (collection_total bigint, matching_total bigint, matching_unplaced bigint, unknown_year_hidden bigint)
language sql stable security invoker set search_path = public as $$
  select
    count(*),
    count(*) filter (where matches),
    count(*) filter (where matches and place_id is null),
    count(*) filter (where not matches and year is null)
  from public.filtered_items(p_user_id, p_year_basis, p_year_from, p_year_to, p_decades)
$$;
