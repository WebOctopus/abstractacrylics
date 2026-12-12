import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { optionalEnv, requireEnv } from './env';

let client: SupabaseClient | undefined;

/** Server-only Supabase client using the secret key (bypasses RLS). */
export function supabaseAdmin(): SupabaseClient {
  client ??= createClient(optionalEnv('SUPABASE_URL') ?? requireEnv('PUBLIC_SUPABASE_URL'), requireEnv('SUPABASE_SECRET_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return client;
}
