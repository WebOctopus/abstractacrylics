-- =============================================================================
-- SHOP SCHEMA (change ID SG-20261212-02)
-- Project: Abstract Acrylics (xsnqvejywgnvmoetackm), stage: build. Needs SG-20261212-01 (secure baseline) first.
--
-- What: the catalogue, prices, shipping and orders for abstractacrylics.co.uk.
--   artworks            one row per painting; the original has its own price and status
--   artwork_images      photos of each artwork (files in the artwork-images bucket)
--   print_sizes         the print sizes on offer, each with a default price
--   print_variants      which sizes each artwork is sold in, with an optional price override
--   shipping_rates      postage + packaging, separately for originals and prints, per region
--   orders, order_items written only by server code (Stripe webhook, service role)
--   stripe_events       webhook idempotency, server only
--   storage bucket artwork-images (public files by URL, admin-only writes)
--
-- Access model: public site. Visitors (anon) read published artworks and their
-- images, active print sizes/variants and active shipping rates. Admins are
-- signed-in users with app_metadata.role = 'admin' (set only server-side in
-- the dashboard) and read/write everything except order creation. Orders,
-- order items and stripe_events are never visible to anon.
--
-- All money is integer pence (GBP).
-- =============================================================================

set lock_timeout = '5s';

-- Helpers ---------------------------------------------------------------------
create or replace function private.is_admin()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false)
$$;
revoke all on function private.is_admin() from public, anon;
grant execute on function private.is_admin() to authenticated, service_role;

create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.set_updated_at() from public, anon, authenticated;

-- artworks --------------------------------------------------------------------
create table public.artworks (
  id                   uuid primary key default gen_random_uuid(),
  slug                 text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title                text not null,
  description          text,
  medium               text not null default 'Acrylic on canvas',
  width_cm             numeric(6,1),
  height_cm            numeric(6,1),
  depth_cm             numeric(6,1),
  year                 integer check (year between 1900 and 2100),
  original_price_pence integer check (original_price_pence >= 0),
  original_status      text not null default 'available'
                       check (original_status in ('available','reserved','sold','not_for_sale')),
  reserved_until       timestamptz,
  reserved_session_id  text,
  prints_enabled       boolean not null default true,
  status               text not null default 'draft' check (status in ('draft','published')),
  featured             boolean not null default false,
  sort_order           integer not null default 0,
  published_at         timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
alter table public.artworks enable row level security;
create index artworks_status_sort_idx on public.artworks (status, sort_order);
create trigger artworks_updated_at before update on public.artworks
  for each row execute function private.set_updated_at();

grant select (id, slug, title, description, medium, width_cm, height_cm, depth_cm, year,
              original_price_pence, original_status, reserved_until, prints_enabled,
              status, featured, sort_order, published_at)
  on public.artworks to anon;
grant select, insert, update, delete on public.artworks to authenticated;
grant all on public.artworks to service_role;

create policy artworks_select_published on public.artworks for select to anon, authenticated
  using (status = 'published');
create policy artworks_select_admin on public.artworks for select to authenticated
  using ((select private.is_admin()));
create policy artworks_insert_admin on public.artworks for insert to authenticated
  with check ((select private.is_admin()));
create policy artworks_update_admin on public.artworks for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy artworks_delete_admin on public.artworks for delete to authenticated
  using ((select private.is_admin()));

-- artwork_images --------------------------------------------------------------
create table public.artwork_images (
  id           uuid primary key default gen_random_uuid(),
  artwork_id   uuid not null references public.artworks(id) on delete cascade,
  storage_path text not null,
  alt          text,
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
alter table public.artwork_images enable row level security;
create index artwork_images_artwork_idx on public.artwork_images (artwork_id, sort_order);
create trigger artwork_images_updated_at before update on public.artwork_images
  for each row execute function private.set_updated_at();

grant select (id, artwork_id, storage_path, alt, sort_order) on public.artwork_images to anon;
grant select, insert, update, delete on public.artwork_images to authenticated;
grant all on public.artwork_images to service_role;

create policy artwork_images_select_published on public.artwork_images for select to anon, authenticated
  using (exists (select 1 from public.artworks a
                 where a.id = artwork_images.artwork_id and a.status = 'published'));
create policy artwork_images_select_admin on public.artwork_images for select to authenticated
  using ((select private.is_admin()));
create policy artwork_images_insert_admin on public.artwork_images for insert to authenticated
  with check ((select private.is_admin()));
create policy artwork_images_update_admin on public.artwork_images for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy artwork_images_delete_admin on public.artwork_images for delete to authenticated
  using ((select private.is_admin()));

-- print_sizes -----------------------------------------------------------------
create table public.print_sizes (
  id                  uuid primary key default gen_random_uuid(),
  label               text not null unique,
  width_cm            numeric(6,1),
  height_cm           numeric(6,1),
  default_price_pence integer not null check (default_price_pence > 0),
  active              boolean not null default true,
  sort_order          integer not null default 0,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
alter table public.print_sizes enable row level security;
create trigger print_sizes_updated_at before update on public.print_sizes
  for each row execute function private.set_updated_at();

grant select (id, label, width_cm, height_cm, default_price_pence, active, sort_order)
  on public.print_sizes to anon;
grant select, insert, update, delete on public.print_sizes to authenticated;
grant all on public.print_sizes to service_role;

create policy print_sizes_select_active on public.print_sizes for select to anon, authenticated
  using (active);
create policy print_sizes_select_admin on public.print_sizes for select to authenticated
  using ((select private.is_admin()));
create policy print_sizes_insert_admin on public.print_sizes for insert to authenticated
  with check ((select private.is_admin()));
create policy print_sizes_update_admin on public.print_sizes for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy print_sizes_delete_admin on public.print_sizes for delete to authenticated
  using ((select private.is_admin()));

-- print_variants (which sizes each artwork is printed in) ------------------------
-- price_pence null = use print_sizes.default_price_pence.
create table public.print_variants (
  id            uuid primary key default gen_random_uuid(),
  artwork_id    uuid not null references public.artworks(id) on delete cascade,
  print_size_id uuid not null references public.print_sizes(id) on delete cascade,
  price_pence   integer check (price_pence > 0),
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (artwork_id, print_size_id)
);
alter table public.print_variants enable row level security;
create index print_variants_size_idx on public.print_variants (print_size_id);
create trigger print_variants_updated_at before update on public.print_variants
  for each row execute function private.set_updated_at();

grant select (id, artwork_id, print_size_id, price_pence, active) on public.print_variants to anon;
grant select, insert, update, delete on public.print_variants to authenticated;
grant all on public.print_variants to service_role;

create policy print_variants_select_published on public.print_variants for select to anon, authenticated
  using (active and exists (select 1 from public.artworks a
                            where a.id = print_variants.artwork_id
                              and a.status = 'published' and a.prints_enabled));
create policy print_variants_select_admin on public.print_variants for select to authenticated
  using ((select private.is_admin()));
create policy print_variants_insert_admin on public.print_variants for insert to authenticated
  with check ((select private.is_admin()));
create policy print_variants_update_admin on public.print_variants for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy print_variants_delete_admin on public.print_variants for delete to authenticated
  using ((select private.is_admin()));

-- shipping_rates ----------------------------------------------------------------
-- Charge for a group of items = amount + packaging + additional_item x (count - 1).
create table public.shipping_rates (
  id                    uuid primary key default gen_random_uuid(),
  name                  text not null,
  applies_to            text not null check (applies_to in ('original','print')),
  region                text not null default 'uk' check (region in ('uk','europe','world')),
  amount_pence          integer not null default 0 check (amount_pence >= 0),
  additional_item_pence integer not null default 0 check (additional_item_pence >= 0),
  packaging_pence       integer not null default 0 check (packaging_pence >= 0),
  min_days              integer check (min_days >= 0),
  max_days              integer check (max_days >= 0),
  active                boolean not null default true,
  sort_order            integer not null default 0,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
alter table public.shipping_rates enable row level security;
create trigger shipping_rates_updated_at before update on public.shipping_rates
  for each row execute function private.set_updated_at();

grant select (id, name, applies_to, region, amount_pence, additional_item_pence, packaging_pence,
              min_days, max_days, active, sort_order)
  on public.shipping_rates to anon;
grant select, insert, update, delete on public.shipping_rates to authenticated;
grant all on public.shipping_rates to service_role;

create policy shipping_rates_select_active on public.shipping_rates for select to anon, authenticated
  using (active);
create policy shipping_rates_select_admin on public.shipping_rates for select to authenticated
  using ((select private.is_admin()));
create policy shipping_rates_insert_admin on public.shipping_rates for insert to authenticated
  with check ((select private.is_admin()));
create policy shipping_rates_update_admin on public.shipping_rates for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
create policy shipping_rates_delete_admin on public.shipping_rates for delete to authenticated
  using ((select private.is_admin()));

-- orders (server writes; admins read and update fulfilment fields) ---------------
create table public.orders (
  id                         uuid primary key default gen_random_uuid(),
  order_number               text not null unique
                             default ('AA-' || to_char(now(), 'YYMMDD') || '-' ||
                                      upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6))),
  status                     text not null default 'pending'
                             check (status in ('pending','paid','payment_failed','expired',
                                               'fulfilled','shipped','cancelled','refunded')),
  customer_email             text,
  customer_name              text,
  customer_phone             text,
  shipping_address           jsonb,
  shipping_region            text check (shipping_region in ('uk','europe','world')),
  shipping_rate_name         text,
  subtotal_pence             integer not null default 0 check (subtotal_pence >= 0),
  shipping_pence             integer not null default 0 check (shipping_pence >= 0),
  total_pence                integer not null default 0 check (total_pence >= 0),
  currency                   text not null default 'gbp',
  stripe_checkout_session_id text unique,
  stripe_payment_intent_id   text,
  needs_review               boolean not null default false,
  review_reason              text,
  notes                      text,
  tracking_number            text,
  paid_at                    timestamptz,
  shipped_at                 timestamptz,
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now()
);
alter table public.orders enable row level security;
create index orders_status_created_idx on public.orders (status, created_at desc);
create trigger orders_updated_at before update on public.orders
  for each row execute function private.set_updated_at();

grant select on public.orders to authenticated;
grant update (status, needs_review, review_reason, notes, tracking_number, shipped_at)
  on public.orders to authenticated;
grant all on public.orders to service_role;

create policy orders_select_admin on public.orders for select to authenticated
  using ((select private.is_admin()));
create policy orders_update_admin on public.orders for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

-- order_items --------------------------------------------------------------------
create table public.order_items (
  id               uuid primary key default gen_random_uuid(),
  order_id         uuid not null references public.orders(id) on delete cascade,
  artwork_id       uuid references public.artworks(id) on delete set null,
  print_variant_id uuid references public.print_variants(id) on delete set null,
  kind             text not null check (kind in ('original','print')),
  title            text not null,
  variant_label    text,
  unit_price_pence integer not null check (unit_price_pence >= 0),
  quantity         integer not null default 1 check (quantity > 0),
  created_at       timestamptz not null default now()
);
alter table public.order_items enable row level security;
create index order_items_order_idx on public.order_items (order_id);
create index order_items_artwork_idx on public.order_items (artwork_id);
create index order_items_variant_idx on public.order_items (print_variant_id);

grant select on public.order_items to authenticated;
grant all on public.order_items to service_role;

create policy order_items_select_admin on public.order_items for select to authenticated
  using ((select private.is_admin()));

-- stripe_events (server only: RLS on, no policies) --------------------------------
create table public.stripe_events (
  id          text primary key,
  type        text not null,
  received_at timestamptz not null default now()
);
alter table public.stripe_events enable row level security;
grant all on public.stripe_events to service_role;

-- Storage: artwork-images ----------------------------------------------------------
-- Public bucket: files are served by URL to everyone (it is the shop's artwork).
-- Only admins can list, upload, replace or delete. Paths: artworks/<artwork_id>/<file>.
-- Shared shop library, so any admin may manage any file (no per-owner folder).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('artwork-images', 'artwork-images', true, 15728640,
        array['image/jpeg','image/png','image/webp','image/avif'])
on conflict (id) do nothing;

create policy artwork_images_storage_select on storage.objects for select to authenticated
  using (bucket_id = 'artwork-images' and (select private.is_admin()));
create policy artwork_images_storage_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'artwork-images' and (select private.is_admin()));
create policy artwork_images_storage_update on storage.objects for update to authenticated
  using (bucket_id = 'artwork-images' and (select private.is_admin()))
  with check (bucket_id = 'artwork-images' and (select private.is_admin()));
create policy artwork_images_storage_delete on storage.objects for delete to authenticated
  using (bucket_id = 'artwork-images' and (select private.is_admin()));

-- Starting settings (GUESSES, editable in the admin area) ---------------------------
insert into public.print_sizes (label, width_cm, height_cm, default_price_pence, sort_order) values
  ('A4 (21 x 29.7 cm)', 21.0, 29.7, 3500, 10),
  ('A3 (29.7 x 42 cm)', 29.7, 42.0, 5500, 20),
  ('A2 (42 x 59.4 cm)', 42.0, 59.4, 8500, 30)
on conflict (label) do nothing;

insert into public.shipping_rates
  (name, applies_to, region, amount_pence, additional_item_pence, packaging_pence, min_days, max_days, sort_order) values
  ('UK tracked (prints)',            'print',    'uk',     495,  100,  150, 2,  4, 10),
  ('UK insured courier (originals)', 'original', 'uk',     1495, 1000, 500, 2,  5, 20),
  ('Europe tracked (prints)',        'print',    'europe', 1295, 200,  150, 5, 10, 30),
  ('Europe courier (originals)',     'original', 'europe', 3995, 2000, 800, 5, 10, 40),
  ('Worldwide tracked (prints)',     'print',    'world',  1795, 300,  150, 7, 14, 50),
  ('Worldwide courier (originals)',  'original', 'world',  5995, 3000, 800, 7, 14, 60);
