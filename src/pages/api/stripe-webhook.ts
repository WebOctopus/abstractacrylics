import type { APIRoute } from 'astro';
import type Stripe from 'stripe';
import { stripe } from '../../lib/payments/stripe';
import { supabaseAdmin } from '../../lib/payments/supabase';
import { requireEnv } from '../../lib/payments/env';
import { markClosed, markPaid, markRefunded, OrderNotReady } from '../../lib/payments/fulfilment';

export const prerender = false;

// Subscribe the Stripe webhook endpoint to exactly these events.
const HANDLED = new Set([
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed',
  'checkout.session.expired',
  'charge.refunded',
]);

export const POST: APIRoute = async ({ request }) => {
  const signature = request.headers.get('stripe-signature');
  if (!signature) return new Response('Missing signature', { status: 400 });

  let event: Stripe.Event;
  try {
    // Signature check needs the raw, unparsed body.
    const payload = await request.text();
    event = await stripe().webhooks.constructEventAsync(payload, signature, requireEnv('STRIPE_WEBHOOK_SECRET'));
  } catch {
    return new Response('Invalid signature', { status: 400 });
  }

  if (!HANDLED.has(event.type)) return new Response('Ignored', { status: 200 });

  const db = supabaseAdmin();
  const { data: seen } = await db.from('stripe_events').select('id').eq('id', event.id).maybeSingle();
  if (seen) return new Response('Already processed', { status: 200 });

  try {
    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded':
        // markPaid re-reads the session and skips it while payment_status is 'unpaid'.
        await markPaid(event.data.object.id);
        break;
      case 'checkout.session.async_payment_failed':
        await markClosed(event.data.object.id, 'payment_failed');
        break;
      case 'checkout.session.expired':
        await markClosed(event.data.object.id, 'expired');
        break;
      case 'charge.refunded':
        await markRefunded(event.data.object.id);
        break;
    }
  } catch (err) {
    if (err instanceof OrderNotReady) return new Response('Order not ready', { status: 500 }); // Stripe retries
    console.error(`webhook ${event.type} ${event.id} failed`, err instanceof Error ? err.message : err);
    return new Response('Processing failed', { status: 500 }); // Stripe retries
  }

  // Each handler is idempotent; recording the event just saves repeat work on retries.
  await db.from('stripe_events').insert({ id: event.id, type: event.type });
  return new Response('ok', { status: 200 });
};
