import Stripe from 'stripe';
import { requireEnv } from './env';

let client: Stripe | undefined;

/** Shared StripeClient instance. Uses the SDK's pinned API version (2026-11-18.endive). */
export function stripe(): Stripe {
  client ??= new Stripe(requireEnv('STRIPE_SECRET_KEY'), {
    maxNetworkRetries: 2,
    appInfo: { name: 'abstractacrylics', url: 'https://www.abstractacrylics.co.uk' },
  });
  return client;
}
