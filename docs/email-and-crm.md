# Enquiries, order emails and Mirola

## What happens

**Contact form** (`/contact`, or `<EnquiryForm artwork="..."/>` on a product page) posts to `/api/enquiry`, which:
1. emails Jamie (`ADMIN_NOTIFY_EMAIL`) with reply-to set to the customer,
2. sends the customer an auto-reply,
3. pushes the enquiry to Mirola as a contact (tags `website`, `enquiry`, `enquiry:<topic>`) plus an opportunity at the first open stage.

**Paid order** (Stripe webhook calls `handleOrderPaid(order)` from `src/lib/notify.ts`):
1. sends the customer an order confirmation,
2. emails Jamie a new-order alert,
3. pushes the sale to Mirola as a contact (tags `website`, `customer`, `bought-original` / `bought-print`) plus a Won opportunity with the order total.

Every step is independent and logged; none can break checkout.

## Setup

### Resend
1. In Resend, add and verify the domain `abstractacrylics.co.uk` (add the DNS records it shows wherever the domain's DNS is managed).
2. Create an API key with "Sending access".
3. In Netlify set `RESEND_API_KEY`, `ADMIN_NOTIFY_EMAIL`, and optionally `EMAIL_FROM` / `EMAIL_REPLY_TO`.

### Mirola
Two active workflows in Mirola, each with its own "Webhook Received" URL:
- **Website enquiries**: Create Lead (payload tags) -> Create Opportunity at **Lead** -> Add Note. URL goes in `MIROLA_WEBHOOK_URL`.
- **Website orders**: Create Lead (payload tags) -> Create Opportunity at **Closed Won** (value = order total) -> Add Note. URL goes in `MIROLA_ORDER_WEBHOOK_URL`.

There is no If/Else step. Mirola's webhook enrolments carry no contact, so an If/Else condition skips. Every tag the site sends must already exist under Settings > Tags: `website`, `enquiry`, `customer`, `bought-original`, `bought-print`.

Until a URL is set, that push is skipped and everything else still works.

### Payload sent to Mirola
```json
{
  "source": "abstractacrylics.co.uk",
  "event": "enquiry | order",
  "email": "", "first_name": "", "last_name": "", "full_name": "", "phone": "",
  "tags": ["website", "..."],
  "opportunity_name": "", "opportunity_value": 0, "opportunity_stage": "new | won",
  "note": "",
  "details": { "...": "order lines, totals, address, or enquiry topic/artwork/message" },
  "occurred_at": "ISO date"
}
```
