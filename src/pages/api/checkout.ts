import type { APIRoute } from 'astro';
import type Stripe from 'stripe';
import { CartError, parseCartItems, priceCart, type PricedCart, type ShippingRegion } from '../../lib/pricing';
import { allowedCountries, parseRegion } from '../../lib/payments/regions';
import { releaseOriginals, reserveOriginals } from '../../lib/payments/originals';
import { stripe } from '../../lib/payments/stripe';
import { supabaseAdmin } from '../../lib/payments/supabase';
import { siteUrl } from '../../lib/payments/env';

export const prerender = false;

// Tags sessions in the Stripe Dashboard so this checkout flow can be tracked.
// Integration shape accepted by Stripe's implementation planner.
const INTEGRATION_ID = 'hosted_web_0001';
// Stripe's minimum session lifetime is 30 minutes; originals are held a little longer.
const SESSION_MINUTES = 30;
const HOLD_MINUTES = 35;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export const POST: APIRoute = async ({ request }) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: 'Invalid request.' });
  }

  const orderRef = crypto.randomUUID();
  let heldOriginals: string[] = [];
  let orderSaved = false;

  try {
    const items = parseCartItems((body as { items?: unknown })?.items);
    const region = parseRegion((body as { region?: unknown }).region);
    const db = supabaseAdmin();
    const cart = await priceCart(db, items, region);

    // Hold any originals so nobody else can buy them while this customer pays.
    const originalIds = cart.lines.flatMap((l) => l.parts?.map((p) => p.artworkId) ?? (l.kind === 'original' ? [l.artworkId] : []));
    const holdUntil = new Date(Date.now() + HOLD_MINUTES * 60_000);
    if (originalIds.length && !(await reserveOriginals(originalIds, orderRef, holdUntil))) {
      return json(409, { error: 'Sorry, one of the originals in your basket has just been reserved by someone else.' });
    }
    heldOriginals = originalIds;

    // Record the order before calling Stripe, so a payment can never arrive for an
    // order we don't know about. Its id is our reference on the Stripe session.
    const { error: orderErr } = await db.from('orders').insert({
      id: orderRef,
      status: 'pending',
      currency: cart.currency,
      subtotal_pence: cart.subtotalPence,
      shipping_pence: cart.shipping.amountPence,
      total_pence: cart.totalPence,
      shipping_rate_name: cart.shipping.label,
      shipping_region: region,
    });
    if (orderErr) throw orderErr;
    orderSaved = true;

    const { error: itemsErr } = await db.from('order_items').insert(
      cart.lines.flatMap((l) =>
        // A set is saved as its paintings, so each one is held, sold and packed like any other original.
        (l.parts ?? [{ artworkId: l.artworkId, title: l.title, pricePence: l.unitPricePence }]).map((p) => ({
          order_id: orderRef,
          artwork_id: p.artworkId,
          print_variant_id: l.printVariantId,
          kind: l.kind === 'print' ? 'print' : 'original',
          title: l.kind === 'set' ? `${p.title} (from the set "${l.title}")` : p.title,
          variant_label: l.kind === 'set' ? 'Original painting' : l.variantLabel,
          unit_price_pence: p.pricePence,
          quantity: l.quantity,
        })),
      ),
    );
    if (itemsErr) throw itemsErr;

    // The SDK retries network failures with the same idempotency key and params,
    // so a retried create returns the original session rather than a second one.
    const session = await stripe().checkout.sessions.create(sessionParams(orderRef, region, cart), {
      idempotencyKey: `checkout-${orderRef}`,
    });

    // Store the Stripe id straight away. If this write fails the webhook still finds
    // the order through client_reference_id and fills it in.
    const { error: linkErr } = await db
      .from('orders')
      .update({ stripe_checkout_session_id: session.id })
      .eq('id', orderRef);
    if (linkErr) console.error('checkout: could not store session id', orderRef, linkErr.message);

    return json(200, { url: session.url });
  } catch (err) {
    if (orderSaved) {
      await supabaseAdmin().from('orders').update({ status: 'cancelled' }).eq('id', orderRef).eq('status', 'pending');
    }
    if (heldOriginals.length) await releaseOriginals(heldOriginals, orderRef).catch(() => undefined);
    if (err instanceof CartError) return json(400, { error: err.message, code: err.code, artworkId: err.artworkId });
    console.error('checkout failed', err instanceof Error ? err.message : err);
    return json(500, { error: 'Sorry, we could not start checkout. Please try again.' });
  }
};

export function sessionParams(orderRef: string, region: ShippingRegion, cart: PricedCart): Stripe.Checkout.SessionCreateParams {
  const base = siteUrl();
  const { shipping } = cart;
  return {
    mode: 'payment',
    ui_mode: 'hosted_page',
    origin_context: 'web',
    integration_identifier: INTEGRATION_ID,
    currency: cart.currency,
    client_reference_id: orderRef,
    metadata: { order_ref: orderRef, region },
    payment_intent_data: { metadata: { order_ref: orderRef } },
    expires_at: Math.floor(Date.now() / 1000) + SESSION_MINUTES * 60,
    // Shows prices in the buyer's local currency; we're still paid in GBP.
    adaptive_pricing: { enabled: true },
    line_items: cart.lines.map((l) => ({
      quantity: l.quantity,
      price_data: {
        currency: cart.currency,
        unit_amount: l.unitPricePence,
        product_data: {
          name: l.variantLabel ? `${l.title} (${l.variantLabel})` : l.title,
          images: stripeImage(l.imageUrl),
          metadata: { artwork_id: l.artworkId, kind: l.kind, print_variant_id: l.printVariantId ?? '' },
        },
      },
    })),
    shipping_address_collection: { allowed_countries: allowedCountries(region) },
    shipping_options: [
      {
        shipping_rate_data: {
          type: 'fixed_amount',
          display_name: shipping.label,
          fixed_amount: { amount: shipping.amountPence, currency: cart.currency },
          delivery_estimate:
            shipping.minDays && shipping.maxDays
              ? {
                  minimum: { unit: 'business_day', value: shipping.minDays },
                  maximum: { unit: 'business_day', value: shipping.maxDays },
                }
              : undefined,
          metadata: { shipping_rate_ids: shipping.rateIds.join(',') },
        },
      },
    ],
    phone_number_collection: { enabled: true },
    success_url: `${base}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${base}/checkout/cancelled`,
    // Payment methods (cards, Link, wallets) are managed in the Dashboard: dynamic payment methods.
  };
}

/** Stripe needs an absolute https URL; site paths ("/artworks/...") get the site origin. */
function stripeImage(url: string | null | undefined): string[] | undefined {
  if (!url) return undefined;
  const abs = url.startsWith('/') ? `${siteUrl()}${url}` : url;
  return abs.startsWith('https://') ? [abs] : undefined;
}
