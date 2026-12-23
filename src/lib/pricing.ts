/**
 * Server-side cart pricing. The single source of truth for what a cart costs:
 * every price comes from Supabase, never from the browser.
 *
 * Used by /api/cart (to show the cart) and by the Stripe checkout endpoint.
 * Works with any Supabase client; the anon client is enough because it only
 * reads published artworks, active print variants and active shipping rates.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { ARTWORK_SELECT, isOriginalAvailable, mapArtwork, type Artwork } from './catalogue';
import { isSetAvailable, mapSet, SET_SELECT, splitSetPrice, countWord, type ArtworkSet } from './sets';

export type CartKind = 'original' | 'print' | 'set';
export type ShippingRegion = 'uk' | 'europe' | 'world';
export const SHIPPING_REGIONS: ShippingRegion[] = ['uk', 'europe', 'world'];

export interface CartItemInput {
  /** The artwork's id, or the set's id when kind is 'set'. */
  artworkId: string;
  kind: CartKind;
  printVariantId?: string;
  quantity: number;
}

export interface PricedLine {
  /** The artwork's id, or the set's id when kind is 'set'. */
  artworkId: string;
  slug: string;
  kind: CartKind;
  printVariantId: string | null;
  title: string;
  variantLabel: string | null;
  unitPricePence: number;
  quantity: number;
  lineTotalPence: number;
  imageUrl: string | null;
  /** Sets only: the paintings in it, with the set price shared between them. */
  parts?: { artworkId: string; title: string; pricePence: number }[];
}

export interface ShippingQuote {
  label: string;
  amountPence: number;
  minDays: number | null;
  maxDays: number | null;
  rateIds: string[];
}

export interface PricedCart {
  lines: PricedLine[];
  shipping: ShippingQuote;
  subtotalPence: number;
  totalPence: number;
  currency: 'gbp';
}

export type CartErrorCode = 'empty' | 'invalid' | 'not_found' | 'unavailable' | 'no_shipping_rate';

export class CartError extends Error {
  code: CartErrorCode;
  artworkId?: string;
  /** Which kind of basket line is at fault. Without it, every line for artworkId is. */
  kind?: CartKind;
  constructor(code: CartErrorCode, message: string, artworkId?: string, kind?: CartKind) {
    super(message);
    this.name = 'CartError';
    this.code = code;
    this.artworkId = artworkId;
    this.kind = kind;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_LINES = 50;
const MAX_PRINT_QTY = 20;

/** Validate untrusted input (e.g. a JSON request body) into CartItemInput[]. */
export function parseCartItems(raw: unknown): CartItemInput[] {
  if (!Array.isArray(raw)) throw new CartError('invalid', 'Cart must be a list of items.');
  if (raw.length === 0) throw new CartError('empty', 'Your basket is empty.');
  if (raw.length > MAX_LINES) throw new CartError('invalid', 'Too many items in the basket.');
  return raw.map((r: any) => {
    const kind = r?.kind;
    const artworkId = String(r?.artworkId ?? '');
    const printVariantId = r?.printVariantId == null ? undefined : String(r.printVariantId);
    const quantity = Number.isInteger(r?.quantity) ? r.quantity : 1;
    if (!UUID.test(artworkId)) throw new CartError('invalid', 'Unknown artwork.');
    if (kind !== 'original' && kind !== 'print' && kind !== 'set') throw new CartError('invalid', 'Unknown item type.');
    if (kind === 'print' && (!printVariantId || !UUID.test(printVariantId))) {
      throw new CartError('invalid', 'Choose a print size.', artworkId);
    }
    if (quantity < 1 || quantity > MAX_PRINT_QTY) throw new CartError('invalid', 'Invalid quantity.', artworkId);
    return { artworkId, kind, printVariantId: kind === 'print' ? printVariantId : undefined, quantity };
  });
}

/** Merge duplicate lines (same artwork + kind + variant). Originals and sets are always quantity 1. */
function normalise(items: CartItemInput[]): CartItemInput[] {
  const map = new Map<string, CartItemInput>();
  for (const it of items) {
    const key = `${it.artworkId}|${it.kind}|${it.printVariantId ?? ''}`;
    const existing = map.get(key);
    if (existing) existing.quantity += it.quantity;
    else map.set(key, { ...it });
  }
  return [...map.values()].map((it) =>
    it.kind === 'print' ? { ...it, quantity: Math.min(it.quantity, MAX_PRINT_QTY) } : { ...it, quantity: 1 },
  );
}

interface RateRow {
  id: string;
  name: string;
  applies_to: 'original' | 'print';
  region: ShippingRegion;
  amount_pence: number;
  additional_item_pence: number;
  packaging_pence: number;
  min_days: number | null;
  max_days: number | null;
  sort_order: number;
}

export async function priceCart(
  supabase: SupabaseClient,
  items: CartItemInput[],
  region: ShippingRegion = 'uk',
): Promise<PricedCart> {
  if (!items.length) throw new CartError('empty', 'Your basket is empty.');
  if (!SHIPPING_REGIONS.includes(region)) throw new CartError('invalid', 'Unknown shipping region.');
  const cart = normalise(items);

  const ids = [...new Set(cart.filter((i) => i.kind !== 'set').map((i) => i.artworkId))];
  const { data, error } = await supabase
    .from('artworks')
    .select(ARTWORK_SELECT)
    .eq('status', 'published')
    .in('id', ids);
  if (error) throw error;
  const artworks = new Map<string, Artwork>((data ?? []).map((r: any) => [r.id, mapArtwork(r)]));

  const now = new Date();
  const sets = await loadSets(supabase, cart.filter((i) => i.kind === 'set').map((i) => i.artworkId));
  checkNoPaintingTwice(cart, sets);

  const lines: PricedLine[] = cart.map((it) => {
    if (it.kind === 'set') return priceSet(sets.get(it.artworkId), it.artworkId, now);
    const a = artworks.get(it.artworkId);
    if (!a) throw new CartError('not_found', 'One of the artworks in your basket is no longer listed.', it.artworkId);
    const image = a.images[0]?.url ?? null;

    if (it.kind === 'original') {
      if (!isOriginalAvailable(a, now) || a.original_price_pence == null) {
        throw new CartError('unavailable', `Sorry, the original "${a.title}" is no longer available.`, a.id, 'original');
      }
      return {
        artworkId: a.id,
        slug: a.slug,
        kind: 'original',
        printVariantId: null,
        title: a.title,
        variantLabel: 'Original painting',
        unitPricePence: a.original_price_pence,
        quantity: 1,
        lineTotalPence: a.original_price_pence,
        imageUrl: image,
      };
    }

    const p = a.prints.find((x) => x.variantId === it.printVariantId);
    if (!p) throw new CartError('unavailable', `That print size of "${a.title}" is no longer available.`, a.id, 'print');
    return {
      artworkId: a.id,
      slug: a.slug,
      kind: 'print',
      printVariantId: p.variantId,
      title: a.title,
      variantLabel: `Print, ${p.label}`,
      unitPricePence: p.pricePence,
      quantity: it.quantity,
      lineTotalPence: p.pricePence * it.quantity,
      imageUrl: image,
    };
  });

  const shipping = await quoteShipping(supabase, lines, region);
  const subtotalPence = lines.reduce((s, l) => s + l.lineTotalPence, 0);
  return { lines, shipping, subtotalPence, totalPence: subtotalPence + shipping.amountPence, currency: 'gbp' };
}

async function loadSets(supabase: SupabaseClient, ids: string[]): Promise<Map<string, ArtworkSet>> {
  if (!ids.length) return new Map();
  const { data, error } = await supabase.from('artwork_sets').select(SET_SELECT).in('id', ids);
  if (error) throw error;
  return new Map((data ?? []).map((r: any) => [r.id, mapSet(r)]));
}

function priceSet(set: ArtworkSet | undefined, id: string, now: Date): PricedLine {
  if (!set || !isSetAvailable(set, now)) {
    const name = set ? `the set "${set.title}"` : 'one of the sets in your basket';
    throw new CartError('unavailable', `Sorry, ${name} can't be bought together any more. Any paintings still for sale are in the shop on their own.`, id, 'set');
  }
  const shares = splitSetPrice(set.pricePence, set.artworks.map((a) => a.original_price_pence ?? 0));
  return {
    artworkId: set.id,
    slug: set.slug,
    kind: 'set',
    printVariantId: null,
    title: set.title,
    variantLabel: `Set of ${countWord(set.artworks.length)} original paintings`,
    unitPricePence: set.pricePence,
    quantity: 1,
    lineTotalPence: set.pricePence,
    imageUrl: set.artworks[0].images[0]?.url ?? null,
    parts: set.artworks.map((a, i) => ({ artworkId: a.id, title: a.title, pricePence: shares[i] })),
  };
}

/** Each painting is one of a kind, so it can't be bought alone and in a set, or in two sets. */
function checkNoPaintingTwice(cart: CartItemInput[], sets: Map<string, ArtworkSet>) {
  const inSet = new Map<string, string>(); // painting id -> title of the set it is bought in
  for (const it of cart) {
    const set = it.kind === 'set' ? sets.get(it.artworkId) : undefined;
    for (const a of set?.artworks ?? []) {
      const other = inSet.get(a.id);
      if (other) throw new CartError('unavailable', `"${a.title}" is already in your basket as part of "${other}", so we left out "${set!.title}".`, set!.id, 'set');
      inSet.set(a.id, set!.title);
    }
  }
  for (const it of cart) {
    const title = it.kind === 'original' ? inSet.get(it.artworkId) : undefined;
    if (title) throw new CartError('unavailable', `That painting is already in your basket as part of "${title}", so we removed the single one.`, it.artworkId, 'original');
  }
}

/**
 * Shipping = for each kind present (originals, prints), the first active rate for
 * the region: amount + packaging + additional_item x (item count - 1).
 * Each painting in a set counts as one original.
 */
export async function quoteShipping(
  supabase: SupabaseClient,
  lines: Pick<PricedLine, 'kind' | 'quantity' | 'parts'>[],
  region: ShippingRegion,
): Promise<ShippingQuote> {
  const { data, error } = await supabase
    .from('shipping_rates')
    .select('id,name,applies_to,region,amount_pence,additional_item_pence,packaging_pence,min_days,max_days,sort_order')
    .eq('active', true)
    .eq('region', region)
    .order('sort_order', { ascending: true });
  if (error) throw error;
  const rates = (data ?? []) as RateRow[];

  const quote: ShippingQuote = { label: '', amountPence: 0, minDays: null, maxDays: null, rateIds: [] };
  const labels: string[] = [];
  for (const kind of ['original', 'print'] as const) {
    const count = lines
      .filter((l) => (l.kind === 'print') === (kind === 'print'))
      .reduce((s, l) => s + (l.parts?.length ?? l.quantity), 0);
    if (!count) continue;
    const rate = rates.find((r) => r.applies_to === kind);
    if (!rate) throw new CartError('no_shipping_rate', `Sorry, we can't ship ${kind}s to that region yet. Please get in touch.`);
    quote.amountPence += rate.amount_pence + rate.packaging_pence + rate.additional_item_pence * (count - 1);
    quote.rateIds.push(rate.id);
    labels.push(rate.name);
    if (rate.min_days != null) quote.minDays = Math.max(quote.minDays ?? 0, rate.min_days);
    if (rate.max_days != null) quote.maxDays = Math.max(quote.maxDays ?? 0, rate.max_days);
  }
  quote.label = labels.join(' + ');
  return quote;
}
