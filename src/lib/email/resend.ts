import { requireServerEnv, serverEnv } from '../env';

/**
 * Minimal Resend client using the REST API directly, so the site needs no
 * extra npm dependency. Docs: https://resend.com/docs/api-reference/emails/send-email
 *
 * Env vars (set in Netlify > Site configuration > Environment variables):
 *   RESEND_API_KEY      required, starts with "re_"
 *   EMAIL_FROM          optional, default "Abstract Acrylics <hello@abstractacrylics.co.uk>"
 *                       (the domain must be verified in Resend)
 *   EMAIL_REPLY_TO      optional, where customer replies go
 */

export interface SendEmailInput {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
  replyTo?: string | string[];
  /** Resend tags, useful for filtering in the Resend dashboard. */
  tags?: { name: string; value: string }[];
  /** Prevents duplicate sends if a webhook is retried. */
  idempotencyKey?: string;
}

export interface SendEmailResult {
  ok: boolean;
  id?: string;
  error?: string;
}

const DEFAULT_FROM = 'Abstract Acrylics <hello@abstractacrylics.co.uk>';

export async function sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
  const apiKey = requireServerEnv('RESEND_API_KEY');
  const from = serverEnv('EMAIL_FROM') ?? DEFAULT_FROM;
  const replyTo = input.replyTo ?? serverEnv('EMAIL_REPLY_TO');

  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
  };
  if (input.idempotencyKey) headers['Idempotency-Key'] = input.idempotencyKey;

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      from,
      to: input.to,
      subject: input.subject,
      html: input.html,
      text: input.text,
      reply_to: replyTo,
      tags: input.tags,
    }),
  });

  const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
  if (!res.ok) {
    return { ok: false, error: body.message ?? `Resend responded ${res.status}` };
  }
  return { ok: true, id: body.id };
}
