-- Rollback for SG-20261212-02 (shop schema). Build stage only: drops all shop data.
set lock_timeout = '5s';
drop policy if exists artwork_images_storage_select on storage.objects;
drop policy if exists artwork_images_storage_insert on storage.objects;
drop policy if exists artwork_images_storage_update on storage.objects;
drop policy if exists artwork_images_storage_delete on storage.objects;
-- The bucket must be emptied in the dashboard (Storage) before it can be removed.
delete from storage.buckets where id = 'artwork-images';
drop table if exists public.stripe_events, public.order_items, public.orders,
  public.shipping_rates, public.print_variants, public.print_sizes,
  public.artwork_images, public.artworks cascade;
drop function if exists private.set_updated_at();
drop function if exists private.is_admin();
