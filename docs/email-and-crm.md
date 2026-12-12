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
Create one workflow in Mirola:
- **Trigger:** Webhook Received, filtered to `source = abstractacrylics.co.uk`. Copy its inbound URL into Netlify as `MIROLA_WEBHOOK_URL`.
- **Create Lead:** map `email`, `first_name`, `last_name`, `phone`; include payload tags.
- **Create Opportunity:** name `{{payload.opportunity_name}}`, value `{{payload.opportunity_value}}`, source `Website`, in the sales pipeline.
- **If/Else** on `payload.event = order` → **Move to Stage: Won**.
- **Add Note:** `{{payload.note}}`.

Until `MIROLA_WEBHOOK_URL` is set, Mirola pushes are skipped and everything else still works.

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
