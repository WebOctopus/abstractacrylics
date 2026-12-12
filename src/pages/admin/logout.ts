import type { APIRoute } from 'astro';
import { createServerSupabase } from '../../lib/supabase';
export const prerender = false;

export const POST: APIRoute = async (ctx) => {
  const supabase = createServerSupabase(ctx);
  await supabase.auth.signOut();
  return ctx.redirect('/admin/login', 303);
};
