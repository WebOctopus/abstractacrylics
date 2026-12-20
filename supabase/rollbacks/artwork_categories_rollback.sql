-- Rollback for SG-20261220-01 (artwork_categories). Removes categories and all
-- artwork-to-category links. Artworks themselves are untouched.
set lock_timeout = '5s';
drop table if exists public.artwork_categories;
drop table if exists public.categories;
