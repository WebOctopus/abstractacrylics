import type Stripe from 'stripe';
import { stripe } from './stripe';
import { supabaseAdmin } from './supabase';
import { releaseOriginals } from './originals';
import { handleOrderPaid } from '../notify';

/** Thrown when the order isn't saved yet; the webhook answers 500 so Stripe retries. */
export class OrderNotReady extends Error {}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OPEN_STATUSES = ['pending', 'payment_failed', 'expired', 'cancelled'];

interface OrderRow {
  id: string;
  order_number: string;
  status: string;
  created_at: string;
  stripe_checkout_session_id: string | null;
  subtotal_pence: number;
  total_pence: number;
  order_items: {
    artwork_id: string | null;
    kind: string;
    title: string;
    variant_label: string | null;
    quantity: number;
    unit_price_pence: number;
  }[];
}

/** Find our order from our own reference on the session (client_reference_id = orders.id). */
async function findOrder(session: Stripe.Checkout.Session): Promise<OrderRow | null> {
  const ref = session.client_reference_id;
  const query = supabaseAdmin()
    .from('orders')
    .select(
      'id, order_number, status, created_at, stripe_checkout_session_id, subtotal_pence, total_pence, ' +
        'order_items(artwork_id, kind, title, variant_label, quantity, unit_price_pence)',
    );
  const { data, error } =
    ref && UUID.test(ref)
      ? await query.eq('id', ref).maybeSingle()
      : await query.eq('stripe_checkout_session_id', session.id).maybeSingle();
  if (error) throw error;
  return data as unknown as OrderRow | null;
}

function originalIds(order: OrderRow): string[] {
  return order.order_items.filter((i) => i.kind === 'original' && i.artwork_id).map((i) => i.artwork_id!);
}

/**
 * Amounts in GBP. With Adaptive Pricing the session's own amounts are in the buyer's
 * currency, and currency_conversion holds the original GBP figures.
 */
export function gbpAmounts(session: Stripe.Checkout.Session) {
  const conv = session.currency_conversion;
  const subtotal = conv?.amount_subtotal ?? session.amount_subtotal ?? 0;
  const total = conv?.amount_total ?? session.amount_total ?? 0;
  return { subtotal, total, shipping: total - subtotal };
}

/** Mark the order paid and the originals sold. Safe to run more than once, in any order. */
export async function markPaid(sessionId: string): Promise<void> {
  const db = supabaseAdmin();
  // Always act on the current object from Stripe, not the event payload.
  const session = await stripe().checkout.sessions.retrieve(sessionId, { expand: ['shipping_cost.shipping_rate'] });
  if (session.payment_status === 'unpaid') return; // async payment still pending

  const order = await findOrder(session);
  if (!order) throw new OrderNotReady(`No order for session ${session.id}`);
  if (!OPEN_STATUSES.includes(order.status)) return; // already paid (or later)

  const reviewReasons: string[] = [];
  if (order.stripe_checkout_session_id && order.stripe_checkout_session_id !== session.id) {
    reviewReasons.push(`Paid through session ${session.id}, but the order was linked to ${order.stripe_checkout_session_id}.`);
  }
  const amounts = gbpAmounts(session);
  if (amounts.subtotal !== order.subtotal_pence || amounts.total !== order.total_pence) {
    reviewReasons.push(
      `Stripe amounts (subtotal ${amounts.subtotal}, total ${amounts.total} pence) differ from the order ` +
        `(subtotal ${order.subtotal_pence}, total ${order.total_pence}).`,
    );
  }
  if (order.status !== 'pending') reviewReasons.push(`Paid after the order was marked ${order.status}.`);

  // Originals: sell only if held by (or already sold to) this order, or nobody else has it.
  // reserved_session_id keeps the buying order's id after the sale, so a replay matches again.
  const nowIso = new Date().toISOString();
  for (const artworkId of originalIds(order)) {
    // Counted rather than selected, for the reason given in reserveOriginals.
    const { count, error } = await db
      .from('artworks')
      .update({ original_status: 'sold', reserved_until: null, reserved_session_id: order.id }, { count: 'exact' })
      .eq('id', artworkId)
      .or(
        `reserved_session_id.eq.${order.id},original_status.eq.available,and(original_status.eq.reserved,reserved_until.lt.${nowIso})`,
      );
    if (error) throw error;
    if (!count) reviewReasons.push(`Original ${artworkId} was already sold or held by another customer; refund or contact the buyer.`);
  }

  const shippingRate = session.shipping_cost?.shipping_rate;
  const rateName = typeof shippingRate === 'object' && shippingRate ? shippingRate.display_name ?? undefined : undefined;
  const shippingDetails = session.collected_information?.shipping_details;
  const pi = session.payment_intent;

  // Compare-and-set: only an open order moves to paid, so replays and late events change nothing.
  const { data: updated, error } = await db
    .from('orders')
    .update({
      status: 'paid',
      paid_at: nowIso,
      stripe_checkout_session_id: session.id,
      stripe_payment_intent_id: typeof pi === 'string' ? pi : pi?.id ?? null,
      subtotal_pence: amounts.subtotal,
      shipping_pence: amounts.shipping,
      total_pence: amounts.total,
      shipping_rate_name: rateName,
      customer_email: session.customer_details?.email ?? null,
      customer_name: shippingDetails?.name ?? session.customer_details?.name ?? null,
      customer_phone: session.customer_details?.phone ?? null,
      shipping_address: shippingDetails?.address ?? null,
      needs_review: reviewReasons.length > 0,
      review_reason: reviewReasons.length ? reviewReasons.join(' ') : null,
    })
    .eq('id', order.id)
    .in('status', OPEN_STATUSES)
    .select('id');
  if (error) throw error;
  if (!updated?.length) return; // another delivery got there first

  // Confirmation emails (customer + Jamie) and the Mirola sale record. Never throws;
  // Resend uses the session id as idempotency key, so a retried webhook won't double-send.
  const addr = shippingDetails?.address;
  await handleOrderPaid({
    orderNumber: order.order_number,
    paymentRef: session.id,
    customer: {
      name: shippingDetails?.name ?? session.customer_details?.name ?? '',
      email: session.customer_details?.email ?? '',
      phone: session.customer_details?.phone ?? undefined,
    },
    items: order.order_items.map((i) => ({
      title: i.title,
      variant: i.kind === 'original' ? 'Original' : i.variant_label ?? 'Print', // label already reads 'Print, A4 ...'
      quantity: i.quantity,
      unitPrice: i.unit_price_pence,
    })),
    subtotal: amounts.subtotal,
    shipping: amounts.shipping,
    total: amounts.total,
    currency: 'gbp',
    shippingMethod: rateName,
    shippingAddress: addr
      ? {
          name: shippingDetails?.name ?? '',
          line1: addr.line1 ?? '',
          line2: addr.line2 ?? undefined,
          city: addr.city ?? '',
          county: addr.state ?? undefined,
          postcode: addr.postal_code ?? '',
          country: addr.country ?? '',
        }
      : undefined,
    createdAt: order.created_at,
  });
}

/** Payment failed or the checkout timed out: close the order and put originals back on sale. */
export async function markClosed(sessionId: string, status: 'payment_failed' | 'expired'): Promise<void> {
  const session = await stripe().checkout.sessions.retrieve(sessionId);
  // Re-check against the current object: a late 'expired' must not close a paid session.
  if (session.payment_status === 'paid' || session.payment_status === 'no_payment_required') return;
  if (status === 'expired' && session.status !== 'expired') return;

  const order = await findOrder(session);
  if (!order) throw new OrderNotReady(`No order for session ${session.id}`);
  const { data: updated, error } = await supabaseAdmin()
    .from('orders')
    .update({ status, stripe_checkout_session_id: session.id })
    .eq('id', order.id)
    .eq('status', 'pending')
    .select('id');
  if (error) throw error;
  if (updated?.length) await releaseOriginals(originalIds(order), order.id);
}

/** Record a full refund made in the Stripe Dashboard. */
export async function markRefunded(chargeId: string): Promise<void> {
  const charge = await stripe().charges.retrieve(chargeId);
  if (!charge.refunded) return; // partial refunds are left for manual handling
  const pi = typeof charge.payment_intent === 'string' ? charge.payment_intent : charge.payment_intent?.id;
  if (!pi) return;
  const { error } = await supabaseAdmin()
    .from('orders')
    .update({ status: 'refunded' })
    .eq('stripe_payment_intent_id', pi)
    .in('status', ['paid', 'fulfilled', 'shipped']);
  if (error) throw error;
}
