-- Rollback for SG-20261212-01 (secure baseline). Only after the shop schema rollback.
drop event trigger if exists ensure_rls;
drop event trigger if exists ensure_no_public_execute;
drop event trigger if exists ensure_view_security_invoker;
drop function if exists private.rls_auto_enable();
drop function if exists private.revoke_public_execute();
drop function if exists private.views_security_invoker();
drop function if exists private.is_server_side();
drop schema if exists backup;
drop schema if exists private;
alter default privileges for role postgres in schema public grant all on tables    to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on functions to anon, authenticated, service_role;
