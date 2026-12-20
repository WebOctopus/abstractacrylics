/**
 * Supabase clients for the site.
 *
 * Env vars (set in Netlify > Site configuration > Environment variables):
 *   PUBLIC_SUPABASE_URL              https://xsnqvejywgnvmoetackm.supabase.co
 *   PUBLIC_SUPABASE_PUBLISHABLE_KEY  the publishable (anon) key, safe in the browser
 *
 * Only the publishable key is used here. Server-only code that needs the
 * service role (e.g. the Stripe webhook) must read its own secret env var
 * and never import it into a page that renders in the browser.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createBrowserClient, createServerClient, parseCookieHeader } from '@supabase/ssr';
import type { AstroCookies } from 'astro';

export const SUPABASE_URL: string = import.meta.env?.PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_PUBLISHABLE_KEY: string = import.meta.env?.PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
export const IMAGE_BUCKET = 'artwork-images';

export function isSupabaseConfigured(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY);
}

function assertConfigured() {
  if (!isSupabaseConfigured()) {
    throw new Error(
      'Supabase is not configured: set PUBLIC_SUPABASE_URL and PUBLIC_SUPABASE_PUBLISHABLE_KEY.',
    );
  }
}

/** Anonymous client with no session: public catalogue reads (published rows only). */
export function createPublicClient(): SupabaseClient {
  assertConfigured();
  return createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * Per-request server client that reads and writes the auth session cookies.
 * Use in .astro pages and API routes: createServerSupabase(Astro) or (context).
 */
export function createServerSupabase(ctx: { request: Request; cookies: AstroCookies }): SupabaseClient {
  assertConfigured();
  return createServerClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll() {
        return parseCookieHeader(ctx.request.headers.get('cookie') ?? '').map((c) => ({
          name: c.name,
          value: c.value ?? '',
        }));
      },
      setAll(cookiesToSet) {
        for (const { name, value, options } of cookiesToSet) {
          ctx.cookies.set(name, value, options);
        }
      },
    },
  });
}

/** Browser client (for client-side scripts, e.g. admin uploads). */
export function createBrowserSupabase(): SupabaseClient {
  return createBrowserClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
}

/** True when the signed-in user is a shop admin (app_metadata.role = 'admin'). */
export async function isAdmin(supabase: SupabaseClient): Promise<boolean> {
  const { data } = await supabase.auth.getUser();
  return data.user?.app_metadata?.role === 'admin';
}

/**
 * Public URL of an artwork photo. storage_path is normally a path in the
 * artwork-images bucket, but it may also be a full URL, or a site path
 * starting with "/" for photos shipped with the site (public/artworks/...,
 * e.g. the Facebook photo import).
 */
export function imageUrl(storagePath: string | null | undefined): string | null {
  if (!storagePath) return null;
  if (/^https?:\/\//.test(storagePath)) return storagePath;
  if (storagePath.startsWith('/')) return storagePath;
  const path = storagePath.split('/').map(encodeURIComponent).join('/');
  return `${SUPABASE_URL}/storage/v1/object/public/${IMAGE_BUCKET}/${path}`;
}

/** True when storage_path points into the artwork-images bucket (not a URL or a site path). */
export function isBucketPath(storagePath: string): boolean {
  return !storagePath.startsWith('/') && !/^https?:\/\//.test(storagePath);
}
