/**
 * PLACEHOLDER. The Stripe payments work replaces this file with the real
 * Stripe Checkout Session endpoint.
 *
 * Contract: POST { items: CartItemInput[], region?: 'uk'|'europe'|'world' }
 *   -> 200 { url } (redirect the browser to Stripe Checkout)
 *   -> 4xx { error, code, artworkId? } (same error shape as /api/cart)
 * It must price the basket with priceCart() from src/lib/pricing.ts.
 */
import type { APIRoute } from 'astro';

export const prerender = false;

export const POST: APIRoute = async () =>
  new Response(JSON.stringify({ error: 'Online checkout is not switched on yet. Please get in touch to buy.', code: 'not_ready' }), {
    status: 501,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
