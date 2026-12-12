import type { APIRoute } from 'astro';
import { handleEnquiry } from '../../lib/notify';
import type { EnquiryData } from '../../lib/email/templates';

// Server-rendered on Netlify (needs the @astrojs/netlify adapter).
export const prerender = false;

const TOPICS = ['General', 'Original artwork', 'Print', 'Commission', 'Order'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function clean(v: FormDataEntryValue | unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/**
 * Accepts either a normal form POST (works without JavaScript; redirects to
 * /contact/thanks) or a JSON/fetch POST (returns JSON).
 */
export const POST: APIRoute = async ({ request, redirect }) => {
  const type = request.headers.get('content-type') ?? '';
  const wantsJson = type.includes('application/json') || (request.headers.get('accept') ?? '').includes('application/json');

  let raw: Record<string, unknown> = {};
  try {
    if (type.includes('application/json')) {
      raw = await request.json();
    } else {
      raw = Object.fromEntries((await request.formData()).entries());
    }
  } catch {
    return json(400, { ok: false, error: 'Invalid request' });
  }

  // Honeypot: real people never fill the hidden field. Named so browser
  // autofill won't touch it (a field called "company_website" was being
  // autofilled, silently dropping real enquiries).
  if (clean(raw.aa_hp_field, 200)) {
    console.warn('[enquiry] honeypot filled; dropping submission', clean(raw.email, 200));
    return wantsJson ? json(200, { ok: true }) : redirect('/contact/thanks', 303);
  }

  const topic = clean(raw.topic, 40);
  const enquiry: EnquiryData = {
    name: clean(raw.name, 120),
    email: clean(raw.email, 200).toLowerCase(),
    phone: clean(raw.phone, 40) || undefined,
    topic: TOPICS.includes(topic) ? topic : 'General',
    artwork: clean(raw.artwork, 200) || undefined,
    message: clean(raw.message, 5000),
    pageUrl: clean(raw.page_url, 500) || request.headers.get('referer') || undefined,
  };

  const errors: string[] = [];
  if (!enquiry.name) errors.push('Please enter your name.');
  if (!EMAIL_RE.test(enquiry.email)) errors.push('Please enter a valid email address.');
  if (enquiry.message.length < 5) errors.push('Please enter a message.');
  if (errors.length) {
    return wantsJson ? json(422, { ok: false, errors }) : redirect('/contact?error=1', 303);
  }

  const results = await handleEnquiry(enquiry);
  console.log('[enquiry] results', JSON.stringify(results));
  // Count it as delivered if Jamie got the alert or it reached Mirola.
  const delivered = results.some((r) => (r.step === 'email:admin' || r.step === 'mirola') && r.ok && !r.skipped);
  if (!delivered) {
    return wantsJson
      ? json(502, { ok: false, errors: ['Sorry, your message could not be sent. Please try again or email us directly.'] })
      : redirect('/contact?error=send', 303);
  }
  return wantsJson ? json(200, { ok: true }) : redirect('/contact/thanks', 303);
};
