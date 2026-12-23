import { beforeEach, describe, expect, it, vi } from 'vitest';
import Stripe from 'stripe';
import { FakeDb } from './fake-db';

const WEBHOOK_SECRET = 'whsec_test_secret';
const realStripe = new Stripe('sk_test_dummy'); // offline: only .webhooks is used

let db: FakeDb;
const sessions = new Map<string, any>();
const stripeMock = {
  webhooks: realStripe.webhooks,
  checkout: {
    sessions: {
      create: vi.fn(),
      retrieve: vi.fn(async (id: string) => {
        const s = sessions.get(id);
        if (!s) throw new Error('no such session');
        return structuredClone(s);
      }),
      expire: vi.fn(),
    },
  },
  charges: { retrieve: vi.fn() },
};
const notify = vi.fn(async (_order: unknown) => []);

vi.mock('../../src/lib/payments/stripe', () => ({ stripe: () => stripeMock }));
vi.mock('../../src/lib/payments/supabase', () => ({ supabaseAdmin: () => db }));
vi.mock('../../src/lib/notify', () => ({ handleOrderPaid: (o: unknown) => notify(o) }));
vi.mock('../../src/lib/pricing', async (orig) => {
  const actual: any = await orig();
  return { ...actual, priceCart: vi.fn() };
});

const { POST: checkout } = await import('../../src/pages/api/checkout');
const { POST: webhook } = await import('../../src/pages/api/stripe-webhook');
const pricing: any = await import('../../src/lib/pricing');

process.env.STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;
process.env.PUBLIC_SITE_URL = 'https://example.test';

const ART = '11111111-1111-4111-8111-111111111111';
const PRINT_ART = '22222222-2222-4222-8222-222222222222';
const VARIANT = '33333333-3333-4333-8333-333333333333';

function cart() {
  return {
    lines: [
      { artworkId: ART, slug: 'blue', kind: 'original', printVariantId: null, title: 'Blue', variantLabel: 'Original painting', unitPricePence: 50000, quantity: 1, lineTotalPence: 50000, imageUrl: null },
      { artworkId: PRINT_ART, slug: 'red', kind: 'print', printVariantId: VARIANT, title: 'Red', variantLabel: 'Print, A3', unitPricePence: 4000, quantity: 2, lineTotalPence: 8000, imageUrl: null },
    ],
    shipping: { label: 'UK tracked', amountPence: 1500, minDays: 2, maxDays: 4, rateIds: ['r1'] },
    subtotalPence: 58000,
    totalPence: 59500,
    currency: 'gbp',
  };
}

const ctx = (request: Request) => ({ request }) as any;

async function startCheckout() {
  const res = await checkout(ctx(new Request('https://example.test/api/checkout', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      items: [
        { artworkId: ART, kind: 'original', quantity: 1 },
        { artworkId: PRINT_ART, kind: 'print', printVariantId: VARIANT, quantity: 2 },
      ],
      region: 'uk',
    }),
  })));
  return res;
}

function paidSession(id: string, orderId: string, overrides: Record<string, any> = {}) {
  return {
    id,
    object: 'checkout.session',
    client_reference_id: orderId,
    status: 'complete',
    payment_status: 'paid',
    amount_subtotal: 58000,
    amount_total: 59500,
    currency: 'gbp',
    currency_conversion: null,
    payment_intent: 'pi_123',
    shipping_cost: { amount_total: 1500, shipping_rate: { display_name: 'UK tracked' } },
    customer_details: { email: 'buyer@example.invalid', name: 'Test Buyer', phone: null },
    collected_information: { shipping_details: { name: 'Test Buyer', address: { line1: '1 Test St', city: 'London', postal_code: 'N1 1AA', country: 'GB' } } },
    ...overrides,
  };
}

let eventCounter = 0;
async function sendEvent(type: string, object: any, id = `evt_${++eventCounter}`) {
  const payload = JSON.stringify({ id, object: 'event', type, data: { object } });
  const header = realStripe.webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET });
  return webhook(ctx(new Request('https://example.test/api/stripe-webhook', {
    method: 'POST',
    headers: { 'stripe-signature': header },
    body: payload,
  })));
}

beforeEach(() => {
  db = new FakeDb();
  db.tables.artworks.push(
    { id: ART, original_status: 'available', reserved_until: null, reserved_session_id: null },
    { id: PRINT_ART, original_status: 'not_for_sale', reserved_until: null, reserved_session_id: null },
  );
  sessions.clear();
  vi.clearAllMocks();
  pricing.priceCart.mockResolvedValue(cart());
  stripeMock.checkout.sessions.create.mockImplementation(async (params: any) => {
    const s = { id: 'cs_test_1', url: 'https://checkout.stripe.com/c/pay/cs_test_1', ...params };
    sessions.set(s.id, { ...paidSession(s.id, params.client_reference_id), status: 'open', payment_status: 'unpaid' });
    return s;
  });
});

describe('POST /api/checkout', () => {
  it('saves the order before calling Stripe, holds the original and links the session', async () => {
    let orderExistedAtCreate = false;
    stripeMock.checkout.sessions.create.mockImplementationOnce(async (params: any) => {
      orderExistedAtCreate = db.tables.orders.some((o) => o.id === params.client_reference_id);
      return { id: 'cs_test_1', url: 'https://checkout.stripe.com/c/pay/cs_test_1' };
    });
    const res = await startCheckout();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ url: 'https://checkout.stripe.com/c/pay/cs_test_1' });
    expect(orderExistedAtCreate).toBe(true);

    const [params, opts] = stripeMock.checkout.sessions.create.mock.calls[0];
    const order = db.tables.orders[0];
    expect(order).toMatchObject({ status: 'pending', stripe_checkout_session_id: 'cs_test_1', total_pence: 59500 });
    expect(params).toMatchObject({ ui_mode: 'hosted_page', origin_context: 'web', integration_identifier: 'hosted_web_0001', client_reference_id: order.id, adaptive_pricing: { enabled: true } });
    expect(params).not.toHaveProperty('payment_method_types');
    expect(opts).toEqual({ idempotencyKey: `checkout-${order.id}` });
    expect(db.tables.order_items).toHaveLength(2);
    expect(db.tables.artworks[0]).toMatchObject({ original_status: 'reserved', reserved_session_id: order.id });
  });

  it('cancels the order and releases the original if Stripe fails', async () => {
    stripeMock.checkout.sessions.create.mockRejectedValueOnce(new Error('timeout'));
    const res = await startCheckout();
    expect(res.status).toBe(500);
    expect(db.tables.orders[0].status).toBe('cancelled');
    expect(db.tables.artworks[0]).toMatchObject({ original_status: 'available', reserved_session_id: null });
  });

  it('refuses an original someone else is paying for', async () => {
    Object.assign(db.tables.artworks[0], { original_status: 'reserved', reserved_until: new Date(Date.now() + 60_000).toISOString(), reserved_session_id: 'other' });
    const res = await startCheckout();
    expect(res.status).toBe(409);
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
    expect(db.tables.orders).toHaveLength(0);
  });

  it('rejects malformed baskets without touching Stripe', async () => {
    const res = await checkout(ctx(new Request('https://example.test/api/checkout', { method: 'POST', body: JSON.stringify({ items: [] }) })));
    expect(res.status).toBe(400);
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled();
  });
});

describe('buying a set', () => {
  const OTHER = '55555555-5555-4555-8555-555555555555';
  const SET = '66666666-6666-4666-8666-666666666666';
  beforeEach(() => {
    db.tables.artworks.push({ id: OTHER, original_status: 'available', reserved_until: null, reserved_session_id: null });
    pricing.priceCart.mockResolvedValue({
      ...cart(),
      lines: [{ artworkId: SET, slug: 'pair', kind: 'set', printVariantId: null, title: 'Pair', variantLabel: 'Set of two original paintings', unitPricePence: 58000, quantity: 1, lineTotalPence: 58000, imageUrl: null,
        parts: [{ artworkId: ART, title: 'Blue', pricePence: 28000 }, { artworkId: OTHER, title: 'Gold', pricePence: 30000 }] }],
    });
  });
  const statuses = () => [ART, OTHER].map((a) => db.tables.artworks.find((r) => r.id === a)!.original_status);

  it('charges one set price, holds every painting, and marks them all sold once paid', async () => {
    expect((await startCheckout()).status).toBe(200);
    const [params] = stripeMock.checkout.sessions.create.mock.calls[0];
    expect(params.line_items).toHaveLength(1);
    expect(params.line_items[0].price_data.unit_amount).toBe(58000);
    expect(statuses()).toEqual(['reserved', 'reserved']);
    expect(db.tables.order_items.map((i) => [i.artwork_id, i.kind, i.title, i.unit_price_pence])).toEqual([
      [ART, 'original', 'Blue (from the set "Pair")', 28000],
      [OTHER, 'original', 'Gold (from the set "Pair")', 30000],
    ]);
    const order = db.tables.orders[0];
    sessions.set('cs_test_1', paidSession('cs_test_1', order.id));
    await sendEvent('checkout.session.completed', { id: 'cs_test_1' });
    expect(order).toMatchObject({ status: 'paid', needs_review: false });
    expect(statuses()).toEqual(['sold', 'sold']);
  });

  it('lets go of the first painting if someone else is buying the second', async () => {
    Object.assign(db.tables.artworks.find((r) => r.id === OTHER)!, { original_status: 'reserved', reserved_until: '2999-01-01T00:00:00Z', reserved_session_id: 'other' });
    expect((await startCheckout()).status).toBe(409);
    expect(statuses()).toEqual(['available', 'reserved']);
  });
});

describe('POST /api/stripe-webhook', () => {
  async function paidOrder() {
    await startCheckout();
    const order = db.tables.orders[0];
    sessions.set('cs_test_1', paidSession('cs_test_1', order.id));
    return order;
  }

  it('rejects a bad signature', async () => {
    const res = await webhook(ctx(new Request('https://example.test/api/stripe-webhook', { method: 'POST', headers: { 'stripe-signature': 't=1,v1=bad' }, body: '{}' })));
    expect(res.status).toBe(400);
  });

  it('marks the order paid, sells the original and notifies once', async () => {
    const order = await paidOrder();
    const res = await sendEvent('checkout.session.completed', { id: 'cs_test_1' });
    expect(res.status).toBe(200);
    expect(order).toMatchObject({ status: 'paid', customer_email: 'buyer@example.invalid', stripe_payment_intent_id: 'pi_123', needs_review: false });
    expect(db.tables.artworks[0]).toMatchObject({ original_status: 'sold', reserved_session_id: order.id });
    expect(notify).toHaveBeenCalledTimes(1);
    expect((notify.mock.calls[0][0] as any).items.map((i: any) => i.variant)).toEqual(['Original', 'Print, A3']);
  });

  it('ignores a duplicate delivery of the same event', async () => {
    await paidOrder();
    await sendEvent('checkout.session.completed', { id: 'cs_test_1' }, 'evt_dup');
    const res = await sendEvent('checkout.session.completed', { id: 'cs_test_1' }, 'evt_dup');
    expect(res.status).toBe(200);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('does nothing on a retry after completion (different event, same session)', async () => {
    const order = await paidOrder();
    await sendEvent('checkout.session.completed', { id: 'cs_test_1' });
    await sendEvent('checkout.session.async_payment_succeeded', { id: 'cs_test_1' });
    expect(order.status).toBe('paid');
    expect(order.needs_review).toBe(false);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('an older "expired" event after payment does not undo it', async () => {
    const order = await paidOrder();
    await sendEvent('checkout.session.completed', { id: 'cs_test_1' });
    const res = await sendEvent('checkout.session.expired', { id: 'cs_test_1' });
    expect(res.status).toBe(200);
    expect(order.status).toBe('paid');
    expect(db.tables.artworks[0].original_status).toBe('sold');
  });

  it('returns an error so Stripe retries when the order is not saved yet', async () => {
    sessions.set('cs_unknown', paidSession('cs_unknown', '44444444-4444-4444-8444-444444444444'));
    const res = await sendEvent('checkout.session.completed', { id: 'cs_unknown' }, 'evt_early');
    expect(res.status).toBe(500);
    expect(db.tables.stripe_events).toHaveLength(0); // not marked processed
  });

  it('leaves the order pending while an async payment is still processing', async () => {
    const order = await paidOrder();
    sessions.get('cs_test_1').payment_status = 'unpaid';
    await sendEvent('checkout.session.completed', { id: 'cs_test_1' });
    expect(order.status).toBe('pending');
    expect(notify).not.toHaveBeenCalled();
  });

  it('flags for review when the amounts paid differ from the order', async () => {
    const order = await paidOrder();
    sessions.get('cs_test_1').amount_total = 100;
    await sendEvent('checkout.session.completed', { id: 'cs_test_1' });
    expect(order).toMatchObject({ status: 'paid', needs_review: true });
    expect(order.review_reason).toMatch(/differ/);
  });

  it('uses GBP amounts when the buyer paid in another currency (Adaptive Pricing)', async () => {
    const order = await paidOrder();
    Object.assign(sessions.get('cs_test_1'), {
      currency: 'eur', amount_subtotal: 67000, amount_total: 68700,
      currency_conversion: { amount_subtotal: 58000, amount_total: 59500, fx_rate: '1.155', source_currency: 'gbp' },
    });
    await sendEvent('checkout.session.completed', { id: 'cs_test_1' });
    expect(order).toMatchObject({ status: 'paid', needs_review: false, total_pence: 59500, shipping_pence: 1500 });
  });

  it('flags for review when the original was sold to someone else meanwhile', async () => {
    const order = await paidOrder();
    Object.assign(db.tables.artworks[0], { original_status: 'sold', reserved_session_id: 'another-order' });
    await sendEvent('checkout.session.completed', { id: 'cs_test_1' });
    expect(order).toMatchObject({ status: 'paid', needs_review: true });
  });

  it('expiry closes the order and puts the original back on sale', async () => {
    const order = await paidOrder();
    Object.assign(sessions.get('cs_test_1'), { status: 'expired', payment_status: 'unpaid' });
    await sendEvent('checkout.session.expired', { id: 'cs_test_1' });
    expect(order.status).toBe('expired');
    expect(db.tables.artworks[0]).toMatchObject({ original_status: 'available', reserved_session_id: null });
  });

  it('records a full refund', async () => {
    const order = await paidOrder();
    await sendEvent('checkout.session.completed', { id: 'cs_test_1' });
    stripeMock.charges.retrieve.mockResolvedValueOnce({ id: 'ch_1', refunded: true, payment_intent: 'pi_123' });
    await sendEvent('charge.refunded', { id: 'ch_1' });
    expect(order.status).toBe('refunded');
  });
});
