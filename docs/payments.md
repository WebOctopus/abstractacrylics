# Payments (Stripe Checkout)

## How it works

1. The basket page POSTs `{ items: [{ artworkId, kind: 'original' | 'print', printVariantId?, quantity }], region?: 'uk' | 'europe' | 'world' }` to `/api/checkout`.
2. `/api/checkout` re-prices everything from Supabase (`priceCart` in `src/lib/pricing.ts`; prices from the browser are ignored), holds any originals for 35 minutes, creates a Stripe Checkout Session (GBP, shipping address limited to the region, one shipping option from `shipping_rates`, phone number collected), writes a `pending` order with its items, and returns `{ url }`. The browser redirects there.
3. Stripe calls `/api/stripe-webhook`. The handler verifies the signature, then:
   - `checkout.session.completed` / `checkout.session.async_payment_succeeded`: when `payment_status` is not `unpaid`, marks the order `paid`, stores customer and shipping details, marks originals `sold`, then calls `handleOrderPaid` (Resend emails + Mirola). If an original was taken by someone else in the meantime, the order is flagged `needs_review`.
   - `checkout.session.async_payment_failed` → `payment_failed`; `checkout.session.expired` → `expired`. Both put held originals back on sale.
   - `charge.refunded` (full refund) → `refunded`.
4. `/checkout/success` thanks the customer; it never records anything.

Built to the plan from Stripe's implementation planner (hosted Checkout, `integration_identifier: hosted_web_0001`, Link, dynamic payment methods, Adaptive Pricing so overseas buyers see local prices while you're paid in GBP). The order is saved before Stripe is called; the webhook finds it by `client_reference_id`, checks the GBP amounts match, and only moves open orders forward, so duplicate or late events change nothing.

Payment methods are not hard-coded: turn them on or off in the Stripe Dashboard (Settings > Payment methods). Card, Apple Pay, Google Pay and Link work out of the box.

## Setup checklist

1. **Stripe account**: use a sandbox while testing.
2. **Restricted API key** (Developers > API keys > Create restricted key): Checkout Sessions *Write*, Shipping rates *Read*, Charges *Read* (for refunds). Add a permission only if Stripe's logs show a 403.
3. **Netlify environment variables** (Site configuration > Environment variables), never in the repo:
   - `STRIPE_SECRET_KEY` (the restricted `rk_...` key)
   - `STRIPE_WEBHOOK_SECRET` (`whsec_...`, from step 4)
   - `PUBLIC_SUPABASE_URL` (already set for the shop)
   - `SUPABASE_SECRET_KEY` (Supabase secret / service role key)
   - `PUBLIC_SITE_URL` = `https://www.abstractacrylics.co.uk`
4. **Webhook endpoint** (Developers > Webhooks > Add destination): URL `https://www.abstractacrylics.co.uk/api/stripe-webhook`, events `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `charge.refunded`.
5. **Local testing**: `stripe listen --forward-to localhost:4321/api/stripe-webhook` and use the printed `whsec_` in `.env`. Test card `4242 4242 4242 4242`, any future date, any CVC.
6. **Before going live**: business details and payout bank account in Stripe, statement descriptor (e.g. `ABSTRACT ACRYLICS`), branding (Settings > Branding), live keys + live webhook, and Stripe's go-live checklist: https://docs.stripe.com/get-started/checklist/go-live

## Tests

`npm test` runs the checkout and webhook routes with Stripe and Supabase mocked: failed Stripe call, duplicate webhook, retry after completion, an old `expired` after payment, a webhook before the order exists, async payments, amount mismatch, Adaptive Pricing, an original sold elsewhere, expiry and refunds.

## Not done yet

- **VAT**: `automatic_tax` is off. If the business becomes VAT-registered, enable Stripe Tax and add the UK registration first, otherwise Stripe collects nothing.
- Partial refunds are left for manual handling.
- Emails and Mirola run through `handleOrderPaid` in `src/lib/notify.ts`, which needs its own env vars (see `.env.example`).

## Sets

A basket line with `kind: 'set'` carries the set's id in `artworkId`. `priceCart` checks every painting in
the set is still for sale and returns one line with `parts` (each painting and its share of the price).
Checkout holds every painting, shows Stripe one line at the set price, and saves one `original` order item
per painting, so the webhook, emails and orders admin treat them like any other original. A basket can't
hold the same painting twice (alone and in a set, or in two sets).
