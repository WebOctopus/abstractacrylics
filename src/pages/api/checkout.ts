import type { APIRoute } from 'astro';
import type Stripe from 'stripe';
import { CartError, parseCartItems, priceCart } from '../../lib/pricing';
import { allowedCountries, parseRegion } from '../../lib/payments/regions';
import { releaseOriginals, reserveOriginals } from '../../lib/payments/originals';
import { stripe } from '../../lib/payments/stripe';
import { supabaseAdmin } from '../../lib/payments/supabase';
import { siteUrl } from '../../lib/payments/env';

export const prerender = false;

// Tags sessions in the Stripe Dashboard so this checkout flow can be tracked.
const INTEGRATION_ID = 'aa-shop-checkout-qzvhmrta';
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

  try {
    const items = parseCartItems((body as { items?: unknown })?.items);
    const region = parseRegion((body as { region?: unknown }).region);
    const db = supabaseAdmin();
    const cart = await priceCart(db, items, region);

    // Hold any originals so nobody else can buy them while this customer pays.
    const originalIds = cart.lines.filter((l) => l.kind === 'original').map((l) => l.artworkId);
    const holdUntil = new Date(Date.now() + HOLD_MINUTES * 60_000);
    if (originalIds.length && !(await reserveOriginals(originalIds, orderRef, holdUntil))) {
      return json(409, { error: 'Sorry, one of the originals in your basket has just been reserved by someone else.' });
    }
    heldOriginals = originalIds;

    const base = siteUrl();
    const { shipping } = cart;
    const params: Stripe.Checkout.SessionCreateParams = {
      mode: 'payment',
      currency: cart.currency,
      client_reference_id: orderRef,
      metadata: { order_ref: orderRef, region },
      payment_intent_data: { metadata: { order_ref: orderRef } },
      integration_identifier: INTEGRATION_ID,
      expires_at: Math.floor(Date.now() / 1000) + SESSION_MINUTES * 60,
      line_items: cart.lines.map((l) => ({
        quantity: l.quantity,
        price_data: {
          currency: cart.currency,
          unit_amount: l.unitPricePence,
          product_data: {
            name: l.variantLabel ? `${l.title} (${l.variantLabel})` : l.title,
            images: l.imageUrl?.startsWith('https://') ? [l.imageUrl] : undefined,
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
      // Payment methods are left to the Stripe Dashboard (dynamic payment methods).
    };

    const session = await stripe().checkout.sessions.create(params, { idempotencyKey: `checkout-${orderRef}` });

    // Record the order as pending. The webhook is the only thing that marks it paid.
    const { data: order, error: orderErr } = await db
      .from('orders')
      .insert({
        stripe_checkout_session_id: session.id,
        status: 'pending',
        currency: cart.currency,
        subtotal_pence: cart.subtotalPence,
        shipping_pence: shipping.amountPence,
        total_pence: cart.totalPence,
        shipping_rate_name: shipping.label,
        shipping_region: region,
      })
      .select('id')
      .single();
    if (orderErr) {
      await stripe().checkout.sessions.expire(session.id).catch(() => undefined);
      throw orderErr;
    }

    const { error: itemsErr } = await db.from('order_items').insert(
      cart.lines.map((l) => ({
        order_id: order.id,
        artwork_id: l.artworkId,
        print_variant_id: l.printVariantId,
        kind: l.kind,
        title: l.title,
        variant_label: l.variantLabel,
        unit_price_pence: l.unitPricePence,
        quantity: l.quantity,
      })),
    );
    if (itemsErr) {
      await stripe().checkout.sessions.expire(session.id).catch(() => undefined);
      throw itemsErr;
    }

    // Holds are keyed on orderRef, which the webhook reads back from client_reference_id.
    return json(200, { url: session.url });
  } catch (err) {
    if (heldOriginals.length) await releaseOriginals(heldOriginals, orderRef).catch(() => undefined);
    if (err instanceof CartError) return json(400, { error: err.message, code: err.code, artworkId: err.artworkId });
    console.error('checkout failed', err instanceof Error ? err.message : err);
    return json(500, { error: 'Sorry, we could not start checkout. Please try again.' });
  }
};
