import { serverEnv } from '../env';
import type { EnquiryData, OrderData } from '../email/templates';

/**
 * Pushes enquiries and sales into Mirola CRM through a Mirola
 * "Webhook Received" workflow trigger.
 *
 * In Mirola, one workflow listens for these webhooks and runs:
 *   Create Lead (contact, with tags)  ->  Create Opportunity  ->  Add Note
 * branching on `event` ("enquiry" or "order"). Orders go straight to the
 * Won stage; enquiries start in the first open stage.
 *
 * Env vars:
 *   MIROLA_WEBHOOK_URL        webhook URL of the "Website enquiries" workflow
 *   MIROLA_ORDER_WEBHOOK_URL  webhook URL of the "Website orders" workflow
 *   MIROLA_WEBHOOK_SECRET  optional; sent as the X-Webhook-Secret header if set
 *
 * If MIROLA_WEBHOOK_URL is not set, pushes are skipped (logged) so the form
 * and checkout keep working while Mirola is being set up.
 */

export const MIROLA_SOURCE = 'abstractacrylics.co.uk';

export interface MirolaPayload {
  source: typeof MIROLA_SOURCE;
  event: 'enquiry' | 'order';
  /** Contact fields, flat so they're easy to map in the Mirola builder. */
  email: string;
  first_name: string;
  last_name: string;
  full_name: string;
  phone?: string;
  tags: string[];
  /** Opportunity fields. Value is in pounds (not pence). */
  opportunity_name: string;
  opportunity_value: number;
  opportunity_stage: 'new' | 'won';
  /** Free-text note added to the contact / opportunity. */
  note: string;
  /** Extra structured detail, available in Mirola as {{payload.details.*}}. */
  details: Record<string, unknown>;
  occurred_at: string;
}

function splitName(full: string): { first: string; last: string } {
  const parts = full.trim().split(/\s+/);
  return { first: parts[0] ?? '', last: parts.slice(1).join(' ') };
}

export function enquiryToMirola(e: EnquiryData): MirolaPayload {
  const { first, last } = splitName(e.name);
  const topic = e.topic || 'General';
  return {
    source: MIROLA_SOURCE,
    event: 'enquiry',
    email: e.email,
    first_name: first,
    last_name: last,
    full_name: e.name,
    phone: e.phone,
    // Tags must exist in Mirola (Settings > Tags); topic lives in details.topic.
    tags: ['website', 'enquiry'],
    opportunity_name: `Enquiry: ${topic}${e.artwork ? ` (${e.artwork})` : ''} from ${e.name}`,
    opportunity_value: 0,
    opportunity_stage: 'new',
    note: `Website enquiry (${topic})${e.artwork ? ` about ${e.artwork}` : ''}:\n\n${e.message}`,
    details: { topic, artwork: e.artwork ?? null, page_url: e.pageUrl ?? null, message: e.message },
    occurred_at: new Date().toISOString(),
  };
}

function formatAddress(a: OrderData['shippingAddress']): string[] {
  if (!a) return ['(no delivery address collected)'];
  return [a.name, a.line1, a.line2, a.city, a.county, a.postcode, a.country].filter(
    (v): v is string => typeof v === 'string' && v.trim() !== '',
  );
}

/** Human-readable order summary shown on the Mirola opportunity and note. */
function orderNote(o: OrderData, lines: string[]): string {
  return [
    `Website order ${o.orderNumber}`,
    '',
    'Customer:',
    o.customer.name,
    o.customer.email,
    o.customer.phone ? `Phone: ${o.customer.phone}` : 'Phone: (not given)',
    '',
    'Deliver to:',
    ...formatAddress(o.shippingAddress),
    '',
    'Items:',
    ...lines,
    '',
    `Shipping: ${o.shippingMethod ?? 'n/a'} (£${(o.shipping / 100).toFixed(2)})`,
    `Total £${(o.total / 100).toFixed(2)}`,
    o.paymentRef ? `Stripe ref: ${o.paymentRef}` : '',
  ]
    .join('\n')
    .trim();
}

export function orderToMirola(o: OrderData): MirolaPayload {
  const { first, last } = splitName(o.customer.name);
  const hasOriginal = o.items.some((i) => /original/i.test(i.variant));
  const hasPrint = o.items.some((i) => /print/i.test(i.variant));
  const lines = o.items.map((i) => `${i.title} (${i.variant}) x${i.quantity}`);
  return {
    source: MIROLA_SOURCE,
    event: 'order',
    email: o.customer.email,
    first_name: first,
    last_name: last,
    full_name: o.customer.name,
    phone: o.customer.phone,
    tags: ['website', 'customer', ...(hasOriginal ? ['bought-original'] : []), ...(hasPrint ? ['bought-print'] : [])],
    opportunity_name: `Order ${o.orderNumber}: ${lines.join(', ')}`.slice(0, 250),
    opportunity_value: Math.round(o.total) / 100,
    opportunity_stage: 'won',
    note: orderNote(o, lines),
    details: {
      order_number: o.orderNumber,
      payment_ref: o.paymentRef ?? null,
      items: o.items,
      subtotal: o.subtotal / 100,
      shipping: o.shipping / 100,
      total: o.total / 100,
      currency: o.currency ?? 'GBP',
      shipping_method: o.shippingMethod ?? null,
      shipping_address: o.shippingAddress ?? null,
    },
    occurred_at: o.createdAt ?? new Date().toISOString(),
  };
}

export async function pushToMirola(payload: MirolaPayload): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  // Each Mirola workflow has its own webhook URL: enquiries and orders go to
  // separate workflows. Orders fall back to MIROLA_WEBHOOK_URL if unset.
  const url =
    payload.event === 'order'
      ? serverEnv('MIROLA_ORDER_WEBHOOK_URL') ?? serverEnv('MIROLA_WEBHOOK_URL')
      : serverEnv('MIROLA_WEBHOOK_URL');
  if (!url) {
    console.warn('[mirola] MIROLA_WEBHOOK_URL not set; skipping push', payload.event, payload.email);
    return { ok: true, skipped: true };
  }
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const secret = serverEnv('MIROLA_WEBHOOK_SECRET');
  if (secret) headers['X-Webhook-Secret'] = secret;

  try {
    const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(payload) });
    const text = await res.text().catch(() => '');
    const host = (() => { try { return new URL(url).host; } catch { return 'invalid-url'; } })();
    if (!res.ok) {
      return { ok: false, error: `Mirola (${host}) responded ${res.status}: ${text.slice(0, 200)}` };
    }
    const type = res.headers.get('content-type') ?? '';
    if (type.includes('text/html')) {
      // A web page answered, not Mirola's webhook endpoint: the URL is probably wrong.
      return { ok: false, error: `MIROLA_WEBHOOK_URL (${host}) returned an HTML page, not a webhook response. Check the URL.` };
    }
    console.log(`[mirola] pushed ${payload.event} to ${host}: ${res.status} ${text.slice(0, 200)}`);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
