/**
 * POST /api/cart  { items: CartItemInput[], region?: 'uk'|'europe'|'world' }
 * Returns the server-priced basket (PricedCart) or { error, code, artworkId, kind }.
 */
import type { APIRoute } from 'astro';
import { createPublicClient } from '../../lib/supabase';
import { CartError, parseCartItems, priceCart, SHIPPING_REGIONS, type ShippingRegion } from '../../lib/pricing';

export const prerender = false;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });

export const POST: APIRoute = async ({ request }) => {
  let body: any;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid request.', code: 'invalid' }, 400);
  }
  const region: ShippingRegion = SHIPPING_REGIONS.includes(body?.region) ? body.region : 'uk';
  try {
    const items = parseCartItems(body?.items);
    const priced = await priceCart(createPublicClient(), items, region);
    return json(priced);
  } catch (e) {
    if (e instanceof CartError) {
      return json({ error: e.message, code: e.code, artworkId: e.artworkId ?? null, kind: e.kind ?? null }, e.code === 'empty' ? 200 : 409);
    }
    console.error('api/cart failed', e);
    return json({ error: 'Something went wrong pricing your basket.', code: 'server' }, 500);
  }
};
