import type Stripe from 'stripe';
import { stripe } from './stripe';
import { supabaseAdmin } from './supabase';
import { releaseOriginals } from './originals';
import { handleOrderPaid } from '../notify';

async function findOrder(sessionId: string) {
  const { data, error } = await supabaseAdmin()
    .from('orders')
    .select('id, order_number, status, created_at, order_items(artwork_id, kind, title, variant_label, quantity, unit_price_pence)')
    .eq('stripe_checkout_session_id', sessionId)
    .maybeSingle();
  if (error) throw error;
  return data as {
    id: string;
    order_number: string;
    status: string;
    created_at: string;
    order_items: {
      artwork_id: string | null;
      kind: string;
      title: string;
      variant_label: string | null;
      quantity: number;
      unit_price_pence: number;
    }[];
  } | null;
}

function originalIds(order: NonNullable<Awaited<ReturnType<typeof findOrder>>>): string[] {
  return order.order_items.filter((i) => i.kind === 'original' && i.artwork_id).map((i) => i.artwork_id!);
}

/** Mark the order paid and the originals sold. Safe to run more than once. */
export async function markPaid(sessionId: string): Promise<void> {
  const db = supabaseAdmin();
  const session = await stripe().checkout.sessions.retrieve(sessionId, { expand: ['shipping_cost.shipping_rate'] });
  if (session.payment_status === 'unpaid') return; // async payment still pending

  const order = await findOrder(session.id);
  if (!order) {
    // Should not happen (the order is written before redirecting to Stripe), but never drop a payment.
    await db.from('orders').insert({
      stripe_checkout_session_id: session.id,
      status: 'paid',
      paid_at: new Date().toISOString(),
      total_pence: session.amount_total ?? 0,
      customer_email: session.customer_details?.email ?? null,
      needs_review: true,
      review_reason: 'Payment received but no matching order was found; check the Stripe Dashboard.',
    });
    return;
  }
  if (order.status === 'paid' || order.status === 'fulfilled' || order.status === 'refunded') return;

  const orderRef = session.client_reference_id ?? '';
  const reviewReasons: string[] = [];
  if (order.status === 'expired') reviewReasons.push('Paid after the checkout had been marked expired.');

  // Originals: sell only if still held by this checkout, or nobody else has it.
  const nowIso = new Date().toISOString();
  for (const artworkId of originalIds(order)) {
    const { data, error } = await db
      .from('artworks')
      .update({ original_status: 'sold', reserved_until: null, reserved_session_id: null })
      .eq('id', artworkId)
      .or(
        `reserved_session_id.eq.${orderRef},original_status.eq.available,and(original_status.eq.reserved,reserved_until.lt.${nowIso})`,
      )
      .neq('original_status', 'sold')
      .select('id');
    if (error) throw error;
    if (!data?.length) reviewReasons.push(`Original ${artworkId} was already sold or held by another customer; refund or contact the buyer.`);
  }

  const shippingRate = session.shipping_cost?.shipping_rate;
  const shippingDetails = session.collected_information?.shipping_details;
  const pi = session.payment_intent;
  const { error } = await db
    .from('orders')
    .update({
      status: 'paid',
      paid_at: nowIso,
      stripe_payment_intent_id: typeof pi === 'string' ? pi : pi?.id ?? null,
      subtotal_pence: session.amount_subtotal ?? 0,
      shipping_pence: session.shipping_cost?.amount_total ?? 0,
      total_pence: session.amount_total ?? 0,
      shipping_rate_name: typeof shippingRate === 'object' && shippingRate ? shippingRate.display_name : undefined,
      customer_email: session.customer_details?.email ?? null,
      customer_name: shippingDetails?.name ?? session.customer_details?.name ?? null,
      customer_phone: session.customer_details?.phone ?? null,
      shipping_address: shippingDetails?.address ?? null,
      needs_review: reviewReasons.length > 0,
      review_reason: reviewReasons.length ? reviewReasons.join(' ') : null,
    })
    .eq('id', order.id);
  if (error) throw error;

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
      variant: i.kind === 'original' ? 'Original' : `Print ${i.variant_label ?? ''}`.trim(),
      quantity: i.quantity,
      unitPrice: i.unit_price_pence,
    })),
    subtotal: session.amount_subtotal ?? 0,
    shipping: session.shipping_cost?.amount_total ?? 0,
    total: session.amount_total ?? 0,
    currency: session.currency ?? 'gbp',
    shippingMethod: typeof shippingRate === 'object' && shippingRate ? shippingRate.display_name ?? undefined : undefined,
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
export async function markClosed(session: Stripe.Checkout.Session, status: 'payment_failed' | 'expired'): Promise<void> {
  const order = await findOrder(session.id);
  if (!order || order.status !== 'pending') return;
  const { error } = await supabaseAdmin()
    .from('orders')
    .update({ status })
    .eq('id', order.id)
    .eq('status', 'pending');
  if (error) throw error;
  if (session.client_reference_id) await releaseOriginals(originalIds(order), session.client_reference_id);
}

/** Record a refund made in the Stripe Dashboard. */
export async function markRefunded(charge: Stripe.Charge): Promise<void> {
  if (!charge.refunded) return; // partial refunds are left for manual handling
  const pi = typeof charge.payment_intent === 'string' ? charge.payment_intent : charge.payment_intent?.id;
  if (!pi) return;
  const { error } = await supabaseAdmin()
    .from('orders')
    .update({ status: 'refunded' })
    .eq('stripe_payment_intent_id', pi);
  if (error) throw error;
}
