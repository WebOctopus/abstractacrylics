-- =============================================================================
-- SG-20261223-01  artwork_sets
-- What: sets of two or more matching paintings sold together at one price, and
--       a link table holding the paintings in each set, left to right.
-- Why:  Jamie wants to sell paintings that work together as a set, while each
--       one can still be bought on its own.
-- Tables: new public.artwork_sets, new public.artwork_set_items. No existing
--       table, policy or function is changed.
-- Rules: a set is for sale only while every painting in it is published and
--       available. The site works that out from artworks, so nothing here has to
--       be updated when a painting sells. A painting that is in a set can't be
--       deleted until it is taken out of the set (otherwise a set of three would
--       quietly become a set of two at the same price).
-- Access: public site. Visitors read active sets and which paintings are in
--       them; the paintings' own details still follow the artworks policies.
--       Admins (app_metadata.role = 'admin') read and write everything.
-- =============================================================================
set lock_timeout = '5s';

create table public.artwork_sets (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title       text not null check (length(trim(title)) > 0),
  description text,
  price_pence integer not null check (price_pence > 0),
  sort_order  integer not null default 0,
  active      boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
alter table public.artwork_sets enable row level security;
create trigger artwork_sets_updated_at before update on public.artwork_sets
  for each row execute function private.set_updated_at();

grant select (id, slug, title, description, price_pence, sort_order, active) on public.artwork_sets to anon;
grant select, insert, update, delete on public.artwork_sets to authenticated;
grant all on public.artwork_sets to service_role;

create policy artwork_sets_select_active on public.artwork_sets for select to anon, authenticated
  using (active);
create policy artwork_sets_select_admin on public.artwork_sets for select to authenticated
  using ((select private.is_admin()));
create policy artwork_sets_insert_admin on public.artwork_sets for insert to authenticated
  with check ((select private.is_admin()));
create policy artwork_sets_update_admin on public.artwork_sets for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy artwork_sets_delete_admin on public.artwork_sets for delete to authenticated
  using ((select private.is_admin()));

create table public.artwork_set_items (
  set_id     uuid not null references public.artwork_sets(id) on delete cascade,
  artwork_id uuid not null references public.artworks(id) on delete restrict,
  position   integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (set_id, artwork_id)
);
alter table public.artwork_set_items enable row level security;
create index artwork_set_items_artwork_idx on public.artwork_set_items (artwork_id);

grant select (set_id, artwork_id, position) on public.artwork_set_items to anon;
grant select, insert, update, delete on public.artwork_set_items to authenticated;
grant all on public.artwork_set_items to service_role;

-- Every painting in an active set is listed, even an unpublished one, so the site
-- can tell that the set is incomplete. Only its id shows, never its details.
create policy artwork_set_items_select_active on public.artwork_set_items for select to anon, authenticated
  using (exists (select 1 from public.artwork_sets s where s.id = artwork_set_items.set_id and s.active));
create policy artwork_set_items_select_admin on public.artwork_set_items for select to authenticated
  using ((select private.is_admin()));
create policy artwork_set_items_insert_admin on public.artwork_set_items for insert to authenticated
  with check ((select private.is_admin()));
create policy artwork_set_items_update_admin on public.artwork_set_items for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy artwork_set_items_delete_admin on public.artwork_set_items for delete to authenticated
  using ((select private.is_admin()));
