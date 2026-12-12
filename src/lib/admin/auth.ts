import type { AstroCookies } from 'astro';
import type { User } from '@supabase/supabase-js';
import { createServerSupabase } from '../supabase';

type Ctx = { request: Request; cookies: AstroCookies; url: URL };

export function isAdmin(user: User | null): boolean {
  // app_metadata can only be set server-side (dashboard / service role),
  // unlike user_metadata which users can edit themselves.
  return !!user && (user.app_metadata as Record<string, unknown>)?.role === 'admin';
}

/**
 * Call at the top of every admin page. Returns the client and user, or a
 * redirect Response to the login page. RLS is the real boundary; this just
 * keeps non-admins away from the UI.
 */
export async function requireAdmin(ctx: Ctx) {
  const supabase = createServerSupabase(ctx);
  const { data } = await supabase.auth.getUser();
  const user = data.user;
  if (!isAdmin(user)) {
    const next = encodeURIComponent(ctx.url.pathname + ctx.url.search);
    const reason = user ? '&error=not_admin' : '';
    return { redirect: new Response(null, { status: 303, headers: { Location: `/admin/login?next=${next}${reason}` } }) } as const;
  }
  return { supabase, user: user! } as const;
}

/** Only allow same-site relative redirects after login. */
export function safeNext(next: string | null): string {
  if (!next || !next.startsWith('/admin') || next.startsWith('//')) return '/admin';
  return next;
}
