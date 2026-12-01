-- Records for one globe place, using the same rollup as place_counts so the list always matches the count.
-- e.g. place_records('GB') returns records placed in Liverpool, England or GB itself; a continent-only
-- place ('C-EUROPE') returns just the records placed at that continent.
-- Same security model as place_counts: p_user_id is only used when there is no signed-in user.
create or replace function public.place_records(p_place_id text, p_level text default 'country', p_user_id uuid default null)
returns table (item_id bigint, release_id bigint, title text, artists_display text, thumb_url text)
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
  select ci.id, r.discogs_release_id, r.title, r.artists_display, r.thumb_url
  from picked
  join public.collection_items ci on ci.id = picked.item_id
  join public.releases r on r.discogs_release_id = ci.release_id
  where picked.id = p_place_id
  order by lower(r.artists_display), lower(r.title), ci.id
$$;
