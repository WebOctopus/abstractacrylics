import { serverEnv } from './env';
import { sendEmail } from './email/resend';
import {
  enquiryAutoReply,
  enquiryNotification,
  newOrderNotification,
  orderConfirmation,
  type EnquiryData,
  type OrderData,
} from './email/templates';
import { enquiryToMirola, orderToMirola, pushToMirola } from './mirola/client';

/**
 * The two entry points the rest of the site uses:
 *   handleEnquiry(enquiry)  - from /api/enquiry
 *   handleOrderPaid(order)  - from the Stripe webhook after checkout.session.completed
 *
 * Each step runs independently and failures are logged, never thrown, so a
 * Resend or Mirola outage can't break checkout or lose a Stripe webhook.
 *
 * Env: ADMIN_NOTIFY_EMAIL = where Jamie's "new enquiry / new order" alerts go.
 */

export interface StepResult {
  step: string;
  ok: boolean;
  skipped?: boolean;
  error?: string;
}

async function run(step: string, fn: () => Promise<{ ok: boolean; skipped?: boolean; error?: string }>): Promise<StepResult> {
  try {
    const r = await fn();
    if (!r.ok) console.error(`[notify] ${step} failed:`, r.error);
    return { step, ...r };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    console.error(`[notify] ${step} threw:`, error);
    return { step, ok: false, error };
  }
}

function adminEmail(): string | undefined {
  return serverEnv('ADMIN_NOTIFY_EMAIL');
}

export async function handleEnquiry(e: EnquiryData): Promise<StepResult[]> {
  const admin = adminEmail();
  return Promise.all([
    run('email:admin', async () => {
      if (!admin) return { ok: true, skipped: true };
      const m = enquiryNotification(e);
      return sendEmail({ to: admin, replyTo: e.email, ...m, tags: [{ name: 'type', value: 'enquiry_admin' }] });
    }),
    run('email:auto-reply', async () => {
      const m = enquiryAutoReply(e);
      return sendEmail({ to: e.email, ...m, tags: [{ name: 'type', value: 'enquiry_reply' }] });
    }),
    run('mirola', () => pushToMirola(enquiryToMirola(e))),
  ]);
}

export async function handleOrderPaid(o: OrderData): Promise<StepResult[]> {
  const admin = adminEmail();
  const key = o.paymentRef ?? o.orderNumber;
  return Promise.all([
    run('email:order-confirmation', async () => {
      const m = orderConfirmation(o);
      return sendEmail({
        to: o.customer.email,
        ...m,
        idempotencyKey: `order-confirmation/${key}`,
        tags: [{ name: 'type', value: 'order_confirmation' }],
      });
    }),
    run('email:admin', async () => {
      if (!admin) return { ok: true, skipped: true };
      const m = newOrderNotification(o);
      return sendEmail({
        to: admin,
        replyTo: o.customer.email,
        ...m,
        idempotencyKey: `order-admin/${key}`,
        tags: [{ name: 'type', value: 'order_admin' }],
      });
    }),
    run('mirola', () => pushToMirola(orderToMirola(o))),
  ]);
}
