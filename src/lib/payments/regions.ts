import type Stripe from 'stripe';
import type { ShippingRegion } from '../pricing';

type Country = Stripe.Checkout.SessionCreateParams.ShippingAddressCollection.AllowedCountry;

// Countries the customer may enter in Stripe Checkout for each shipping region,
// so a UK-priced delivery can't be used with an overseas address.
const UK: Country[] = ['GB', 'IM', 'JE', 'GG'];
const EUROPE: Country[] = [
  'IE', 'FR', 'DE', 'NL', 'BE', 'LU', 'ES', 'PT', 'IT', 'AT', 'DK', 'SE', 'FI', 'NO', 'IS', 'CH', 'LI',
  'PL', 'CZ', 'SK', 'HU', 'SI', 'HR', 'RO', 'BG', 'GR', 'CY', 'MT', 'EE', 'LV', 'LT', 'MC', 'AD', 'SM',
];
const WORLD: Country[] = ['US', 'CA', 'AU', 'NZ', 'JP', 'SG', 'HK', 'AE', 'ZA', 'IL', 'KR', 'MX', 'BR'];

export function allowedCountries(region: ShippingRegion): Country[] {
  return region === 'uk' ? UK : region === 'europe' ? EUROPE : WORLD;
}

export function parseRegion(value: unknown): ShippingRegion {
  return value === 'europe' || value === 'world' ? value : 'uk';
}
