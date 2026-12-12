-- SG-20261212-03 (applied 12 Dec 2026 15:26 UTC after Jamie approved it)
-- Project: Abstract Acrylics (xsnqvejywgnvmoetackm), build.
-- What: Supabase created public.rls_auto_enable() (SECURITY DEFINER) with the project,
-- callable by anon and signed-in users through /rest/v1/rpc/rls_auto_enable.
-- Security advisor: 2 WARNs. Our own copy lives in private (baseline). Revoking EXECUTE
-- does not stop an event trigger that uses it (event triggers ignore EXECUTE grants).
-- Same fix as Hoddesdon Plant Hire, 11 Dec 2026.
-- Rollback: grant execute on function public.rls_auto_enable() to public, anon, authenticated;
set lock_timeout = '5s';
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
