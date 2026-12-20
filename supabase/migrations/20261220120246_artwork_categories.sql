-- =============================================================================
-- SG-20261220-01  artwork_categories
-- What: painting categories (e.g. "Pour paintings", "Seascapes") that admins
--       manage, and a link table so one artwork can sit in several categories.
-- Why:  Jamie wants to group paintings by type in the admin and on the shop.
-- Tables: new public.categories, new public.artwork_categories. No existing
--       table, policy or function is changed.
-- Access: public site. Visitors read active categories, and the links of
--       published artworks to active categories. Admins
--       (app_metadata.role = 'admin') read and write everything.
-- =============================================================================
set lock_timeout = '5s';

create table public.categories (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name        text not null check (length(trim(name)) > 0),
  description text,
  sort_order  integer not null default 0,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
alter table public.categories enable row level security;
create unique index categories_name_lower_idx on public.categories (lower(name));
create trigger categories_updated_at before update on public.categories
  for each row execute function private.set_updated_at();

grant select (id, slug, name, description, sort_order, active) on public.categories to anon;
grant select, insert, update, delete on public.categories to authenticated;
grant all on public.categories to service_role;

create policy categories_select_active on public.categories for select to anon, authenticated
  using (active);
create policy categories_select_admin on public.categories for select to authenticated
  using ((select private.is_admin()));
create policy categories_insert_admin on public.categories for insert to authenticated
  with check ((select private.is_admin()));
create policy categories_update_admin on public.categories for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy categories_delete_admin on public.categories for delete to authenticated
  using ((select private.is_admin()));

create table public.artwork_categories (
  artwork_id  uuid not null references public.artworks(id) on delete cascade,
  category_id uuid not null references public.categories(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (artwork_id, category_id)
);
alter table public.artwork_categories enable row level security;
create index artwork_categories_category_idx on public.artwork_categories (category_id);

grant select (artwork_id, category_id) on public.artwork_categories to anon;
grant select, insert, update, delete on public.artwork_categories to authenticated;
grant all on public.artwork_categories to service_role;

create policy artwork_categories_select_published on public.artwork_categories for select to anon, authenticated
  using (
    exists (select 1 from public.artworks a where a.id = artwork_categories.artwork_id and a.status = 'published')
    and exists (select 1 from public.categories c where c.id = artwork_categories.category_id and c.active)
  );
create policy artwork_categories_select_admin on public.artwork_categories for select to authenticated
  using ((select private.is_admin()));
create policy artwork_categories_insert_admin on public.artwork_categories for insert to authenticated
  with check ((select private.is_admin()));
create policy artwork_categories_update_admin on public.artwork_categories for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy artwork_categories_delete_admin on public.artwork_categories for delete to authenticated
  using ((select private.is_admin()));
