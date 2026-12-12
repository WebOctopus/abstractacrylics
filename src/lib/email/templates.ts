/**
 * Plain, inline-styled HTML email templates. Kept dependency-free so they
 * render the same in every mail client and need no build step.
 */

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatMoney(minorUnits: number, currency = 'GBP'): string {
  return new Intl.NumberFormat('en-GB', { style: 'currency', currency }).format(minorUnits / 100);
}

const SITE_URL = 'https://abstractacrylics.co.uk';
/** Name used to sign off customer emails. GUESS: change if you sign as Jay. */
const SIGN_OFF = 'Jamie';

function layout(title: string, bodyHtml: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background:#f5f3ef;font-family:Helvetica,Arial,sans-serif;color:#1d1d1f;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f3ef;padding:24px 0;">
    <tr><td align="center">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:8px;overflow:hidden;">
        <tr><td style="padding:28px 32px;border-bottom:1px solid #eee;">
          <a href="${SITE_URL}" style="font-size:20px;font-weight:bold;letter-spacing:1px;color:#1d1d1f;text-decoration:none;">ABSTRACT ACRYLICS</a>
        </td></tr>
        <tr><td style="padding:28px 32px;font-size:15px;line-height:1.6;">${bodyHtml}</td></tr>
        <tr><td style="padding:20px 32px;background:#fafafa;font-size:12px;color:#777;">
          Abstract Acrylics &middot; <a href="${SITE_URL}" style="color:#777;">abstractacrylics.co.uk</a>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

/* ------------------------------------------------------------------ */
/* Enquiries                                                           */
/* ------------------------------------------------------------------ */

export interface EnquiryData {
  name: string;
  email: string;
  phone?: string;
  /** e.g. "General", "Commission", "Original artwork", "Print", "Order" */
  topic?: string;
  /** Slug or title of the artwork the enquiry is about, if any. */
  artwork?: string;
  message: string;
  pageUrl?: string;
}

/** Sent to Jamie when someone submits the contact form. */
export function enquiryNotification(e: EnquiryData) {
  const rows: [string, string | undefined][] = [
    ['Name', e.name],
    ['Email', e.email],
    ['Phone', e.phone],
    ['Topic', e.topic],
    ['Artwork', e.artwork],
    ['Sent from', e.pageUrl],
  ];
  const table = rows
    .filter(([, v]) => v)
    .map(
      ([k, v]) =>
        `<tr><td style="padding:4px 12px 4px 0;color:#777;vertical-align:top;">${k}</td><td style="padding:4px 0;">${escapeHtml(v)}</td></tr>`,
    )
    .join('');
  const subject = `New enquiry${e.topic ? ` (${e.topic})` : ''} from ${e.name}`;
  const html = layout(
    subject,
    `<h2 style="margin:0 0 16px;font-size:18px;">${escapeHtml(subject)}</h2>
     <table role="presentation" cellpadding="0" cellspacing="0" style="font-size:14px;margin-bottom:16px;">${table}</table>
     <div style="white-space:pre-wrap;padding:16px;background:#f7f7f7;border-radius:6px;">${escapeHtml(e.message)}</div>
     <p style="font-size:13px;color:#777;">Reply to this email to answer ${escapeHtml(e.name)} directly. It has also been added to Mirola.</p>`,
  );
  const text = `${subject}\n\n${rows
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n')}\n\n${e.message}`;
  return { subject, html, text };
}

/** Auto-reply sent to the person who made the enquiry. */
export function enquiryAutoReply(e: EnquiryData) {
  const firstName = e.name.split(' ')[0] || 'there';
  const subject = 'Thanks for getting in touch | Abstract Acrylics';
  const html = layout(
    subject,
    `<p>Hi ${escapeHtml(firstName)},</p>
     <p>Thanks for your message${e.artwork ? ` about <strong>${escapeHtml(e.artwork)}</strong>` : ''}. I've received it and will get back to you as soon as I can, usually within a couple of days.</p>
     <p>Here's a copy of what you sent:</p>
     <div style="white-space:pre-wrap;padding:16px;background:#f7f7f7;border-radius:6px;font-size:14px;">${escapeHtml(e.message)}</div>
     <p>In the meantime, you can browse the latest pieces at <a href="${SITE_URL}/shop" style="color:#1d1d1f;">abstractacrylics.co.uk/shop</a>.</p>
     <p>Best wishes,<br>${SIGN_OFF}<br>Abstract Acrylics</p>`,
  );
  const text = `Hi ${firstName},\n\nThanks for your message. I've received it and will get back to you as soon as I can, usually within a couple of days.\n\nYour message:\n${e.message}\n\nBest wishes,\n${SIGN_OFF}\nAbstract Acrylics`;
  return { subject, html, text };
}

/* ------------------------------------------------------------------ */
/* Orders                                                              */
/* ------------------------------------------------------------------ */

export interface OrderItem {
  title: string;
  /** e.g. "Original", "Print A3", "Print 50x70cm" */
  variant: string;
  quantity: number;
  /** Price per unit in pence. */
  unitPrice: number;
  imageUrl?: string;
}

export interface OrderAddress {
  name?: string;
  line1?: string;
  line2?: string;
  city?: string;
  county?: string;
  postcode?: string;
  country?: string;
}

export interface OrderData {
  /** Human-friendly order reference, e.g. "AA-1042". */
  orderNumber: string;
  /** Stripe Checkout Session id or payment intent id; used for idempotency. */
  paymentRef?: string;
  customer: { name: string; email: string; phone?: string };
  items: OrderItem[];
  /** All amounts in pence. */
  subtotal: number;
  shipping: number;
  total: number;
  currency?: string;
  shippingMethod?: string;
  shippingAddress?: OrderAddress;
  createdAt?: string;
}

function itemsTable(o: OrderData): string {
  const cur = o.currency ?? 'GBP';
  const rows = o.items
    .map(
      (i) => `<tr>
        <td style="padding:10px 0;border-bottom:1px solid #eee;">
          <strong>${escapeHtml(i.title)}</strong><br>
          <span style="color:#777;font-size:13px;">${escapeHtml(i.variant)}${i.quantity > 1 ? ` &times; ${i.quantity}` : ''}</span>
        </td>
        <td align="right" style="padding:10px 0;border-bottom:1px solid #eee;white-space:nowrap;">${formatMoney(i.unitPrice * i.quantity, cur)}</td>
      </tr>`,
    )
    .join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;margin:16px 0;">
    ${rows}
    <tr><td style="padding:8px 0;color:#777;">Subtotal</td><td align="right" style="padding:8px 0;">${formatMoney(o.subtotal, cur)}</td></tr>
    <tr><td style="padding:4px 0;color:#777;">Shipping${o.shippingMethod ? ` (${escapeHtml(o.shippingMethod)})` : ''}</td><td align="right" style="padding:4px 0;">${formatMoney(o.shipping, cur)}</td></tr>
    <tr><td style="padding:10px 0;font-weight:bold;border-top:2px solid #1d1d1f;">Total</td><td align="right" style="padding:10px 0;font-weight:bold;border-top:2px solid #1d1d1f;">${formatMoney(o.total, cur)}</td></tr>
  </table>`;
}

function addressBlock(a?: OrderAddress): string {
  if (!a) return '';
  const lines = [a.name, a.line1, a.line2, a.city, a.county, a.postcode, a.country].filter(Boolean);
  if (!lines.length) return '';
  return `<p style="font-size:14px;"><strong>Delivering to</strong><br>${lines.map(escapeHtml).join('<br>')}</p>`;
}

function itemsText(o: OrderData): string {
  const cur = o.currency ?? 'GBP';
  return [
    ...o.items.map((i) => `- ${i.title} (${i.variant}) x${i.quantity}: ${formatMoney(i.unitPrice * i.quantity, cur)}`),
    `Subtotal: ${formatMoney(o.subtotal, cur)}`,
    `Shipping: ${formatMoney(o.shipping, cur)}`,
    `Total: ${formatMoney(o.total, cur)}`,
  ].join('\n');
}

/** Sent to the customer once payment succeeds. */
export function orderConfirmation(o: OrderData) {
  const firstName = o.customer.name.split(' ')[0] || 'there';
  const hasOriginal = o.items.some((i) => /original/i.test(i.variant));
  const subject = `Your order ${o.orderNumber} is confirmed | Abstract Acrylics`;
  const html = layout(
    subject,
    `<p>Hi ${escapeHtml(firstName)},</p>
     <p>Thank you so much for your order. Payment has been received and your order <strong>${escapeHtml(o.orderNumber)}</strong> is confirmed.</p>
     ${itemsTable(o)}
     ${addressBlock(o.shippingAddress)}
     <p>${
       hasOriginal
         ? 'Original pieces are carefully wrapped and packed by hand, so please allow a few working days for dispatch.'
         : 'Prints are made to order, so please allow a few working days for dispatch.'
     } I'll email you again with tracking details once it's on its way.</p>
     <p>If you have any questions, just reply to this email.</p>
     <p>Best wishes,<br>${SIGN_OFF}<br>Abstract Acrylics</p>`,
  );
  const text = `Hi ${firstName},\n\nThank you for your order. Order ${o.orderNumber} is confirmed.\n\n${itemsText(o)}\n\nI'll email you again with tracking details once it's on its way.\n\nBest wishes,\n${SIGN_OFF}\nAbstract Acrylics`;
  return { subject, html, text };
}

/** Sent to Jamie when a new paid order comes in. */
export function newOrderNotification(o: OrderData) {
  const subject = `New order ${o.orderNumber}: ${formatMoney(o.total, o.currency ?? 'GBP')} from ${o.customer.name}`;
  const html = layout(
    subject,
    `<h2 style="margin:0 0 16px;font-size:18px;">${escapeHtml(subject)}</h2>
     <p style="font-size:14px;">${escapeHtml(o.customer.name)} &lt;${escapeHtml(o.customer.email)}&gt;${o.customer.phone ? `<br>${escapeHtml(o.customer.phone)}` : ''}</p>
     ${itemsTable(o)}
     ${addressBlock(o.shippingAddress)}
     ${o.paymentRef ? `<p style="font-size:12px;color:#777;">Stripe ref: ${escapeHtml(o.paymentRef)}</p>` : ''}`,
  );
  const text = `${subject}\n\n${o.customer.name} <${o.customer.email}>\n\n${itemsText(o)}`;
  return { subject, html, text };
}
