# Abstract Acrylics

Shop for original abstract acrylic paintings and fine-art prints at
[abstractacrylics.co.uk](https://abstractacrylics.co.uk).

- **Astro 7** (server output) on **Netlify** via `@astrojs/netlify`
- **Supabase** (`xsnqvejywgnvmoetackm`) for the catalogue, prices, shipping and orders
- **Stripe** Checkout for payments, **Resend** for email, **Mirola** CRM for enquiries

## Local development

```sh
cp .env.example .env   # fill in the publishable key
npm install
npm run dev
```

## Environment variables (Netlify > Site configuration > Environment variables)

| Name | What | Secret? |
|---|---|---|
| `PUBLIC_SUPABASE_URL` | `https://xsnqvejywgnvmoetackm.supabase.co` | no |
| `PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase publishable (anon) key | no, browser-safe |

Server secrets (Stripe, Resend, Supabase service role) are documented by the
code that uses them. **This repo is public: never commit a key.**

## How the shop works

- `artworks`: one row per painting. The original has its own `original_price_pence`
  and `original_status` (available / reserved / sold / not_for_sale).
- `print_sizes`: the sizes on offer (A4, A3, A2…) with a default price each.
- `print_variants`: which sizes each artwork is sold in; `price_pence` overrides the
  size's default for that artwork (leave empty to use the default).
- `shipping_rates`: per region (UK / Europe / world) and per kind (original / print):
  `amount + packaging` for the first item, `+ additional_item` for each extra.
- Images live in the public `artwork-images` bucket at `artworks/<artwork_id>/<file>`.
- The basket lives in the browser (IDs and quantities only). Every price is
  recalculated on the server by `priceCart()` in `src/lib/pricing.ts`, used by
  `/api/cart` and the Stripe `/api/checkout` endpoint.
- Admins are Supabase users with `app_metadata.role = 'admin'` (set in the
  Supabase dashboard). Only they can edit products, prices, shipping and images.

## Database

Migrations are in `supabase/migrations/`, with matching rollback scripts in
`supabase/rollbacks/`. Money is always integer pence (GBP).
