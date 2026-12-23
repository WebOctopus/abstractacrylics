/**
 * Browser-side basket, stored in localStorage. It holds only IDs and
 * quantities; prices always come from the server (/api/cart, /api/checkout).
 */
import type { CartItemInput, ShippingRegion } from './pricing';

const KEY = 'aa_basket_v1';
const REGION_KEY = 'aa_region_v1';
const EVENT = 'aa:basket';

export type BasketItem = CartItemInput;

export function readBasket(): BasketItem[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function write(items: BasketItem[]) {
  localStorage.setItem(KEY, JSON.stringify(items));
  window.dispatchEvent(new CustomEvent(EVENT));
}

function sameLine(a: BasketItem, b: BasketItem) {
  return a.artworkId === b.artworkId && a.kind === b.kind && (a.printVariantId ?? '') === (b.printVariantId ?? '');
}

/** paintingIds: for a set, the paintings in it. */
export function addToBasket(item: BasketItem, paintingIds: string[] = []) {
  // A painting is one of a kind: buying the set replaces any of its paintings already in the basket.
  const items = readBasket().filter((i) => !(i.kind === 'original' && paintingIds.includes(i.artworkId)));
  const existing = items.find((i) => sameLine(i, item));
  if (existing) {
    existing.quantity = item.kind === 'print' ? Math.min(existing.quantity + item.quantity, 20) : 1;
  } else {
    items.push({ ...item, quantity: item.kind === 'print' ? item.quantity : 1 });
  }
  write(items);
}

export function setQuantity(item: BasketItem, quantity: number) {
  const items = readBasket()
    .map((i) => (sameLine(i, item) ? { ...i, quantity } : i))
    .filter((i) => i.quantity > 0);
  write(items);
}

export function removeFromBasket(item: BasketItem) {
  write(readBasket().filter((i) => !sameLine(i, item)));
}

export function clearBasket() {
  write([]);
}

export function basketCount(): number {
  return readBasket().reduce((s, i) => s + i.quantity, 0);
}

export function onBasketChange(fn: () => void) {
  window.addEventListener(EVENT, fn);
  window.addEventListener('storage', (e) => e.key === KEY && fn());
}

export function readRegion(): ShippingRegion {
  const r = localStorage.getItem(REGION_KEY);
  return r === 'europe' || r === 'world' ? r : 'uk';
}

export function writeRegion(r: ShippingRegion) {
  localStorage.setItem(REGION_KEY, r);
}
