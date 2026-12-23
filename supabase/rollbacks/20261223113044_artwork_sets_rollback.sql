-- Rollback for SG-20261223-01 (artwork_sets). Removes all sets; paintings and orders are untouched.
set lock_timeout = '5s';
drop table if exists public.artwork_set_items;
drop table if exists public.artwork_sets;
