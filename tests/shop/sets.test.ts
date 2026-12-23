import { beforeEach, describe, expect, it } from 'vitest';
import { parseCartItems, priceCart } from '../../src/lib/pricing';
import { isSetAvailable, mapSet, setSizes, splitSetPrice } from '../../src/lib/sets';
import { parseSet, setProblem } from '../../src/lib/admin/sets';
import { FakeDb } from '../payments/fake-db';

const id = (n: number) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
const painting = (n: number, over = {}) => ({
  id: id(n), slug: `p${n}`, title: `P${n}`, status: 'published', original_status: 'available',
  original_price_pence: n * 10000, reserved_until: null, prints_enabled: false, artwork_images: [], print_variants: [], ...over,
});
const row = (n: number, paintings: any[], price = 25000) => ({
  id: id(n), slug: `s${n}`, title: `S${n}`, description: null, price_pence: price, active: true,
  artwork_set_items: paintings.map((artworks, position) => ({ position, artworks })),
});
const p1 = painting(1), p2 = painting(2), p3 = painting(3);

describe('when a set is for sale', () => {
  const ok = (paintings: any[]) => isSetAvailable(mapSet(row(8, paintings)));
  it('needs every painting to be published and for sale', () => {
    expect(ok([p1, p2])).toBe(true);
    expect(ok([p1, painting(2, { original_status: 'sold' })])).toBe(false);
    expect(ok([p1, painting(2, { original_status: 'reserved', reserved_until: '2999-01-01' })])).toBe(false);
    expect(ok([p1, p2, painting(3, { status: 'draft' })])).toBe(false); // server sees the draft
    expect(ok([p1, p2, null])).toBe(false); // visitors don't
    expect(ok([p1])).toBe(false);
  });
  it('tells the admin what ended it', () => {
    expect(setProblem(mapSet(row(8, [p1, painting(2, { original_status: 'sold' })])))).toBe('P2 has sold');
    expect(setProblem(mapSet(row(8, [p1, p2])))).toBeNull();
  });
});

describe('basket pricing', () => {
  let db: FakeDb;
  const price = (items: any[]) => priceCart(db as any, parseCartItems(items), 'uk');
  const set = (n: number) => ({ artworkId: id(n), kind: 'set', quantity: 3 });
  const single = (n: number) => ({ artworkId: id(n), kind: 'original', quantity: 1 });
  beforeEach(() => {
    db = new FakeDb();
    db.tables.artworks.push(p1, p2, p3);
    db.tables.artwork_sets = [row(8, [p1, p2]), row(9, [p2, p3])];
    db.tables.shipping_rates.push({ id: 'r', name: 'Courier', applies_to: 'original', region: 'uk', active: true, amount_pence: 1495, additional_item_pence: 1000, packaging_pence: 500, min_days: 2, max_days: 5 });
  });
  it('charges the set price once, and delivery for each painting', async () => {
    const cart = await price([set(8), single(3)]);
    expect(cart.subtotalPence).toBe(25000 + 30000);
    expect(cart.shipping.amountPence).toBe(1495 + 500 + 2 * 1000);
    expect(cart.lines[0]).toMatchObject({ kind: 'set', quantity: 1, parts: [{ artworkId: id(1), pricePence: 8333 }, { artworkId: id(2), pricePence: 16667 }] });
  });
  it('refuses the set once one of its paintings has sold', async () => {
    db.tables.artwork_sets = [row(8, [p1, painting(2, { original_status: 'sold' })])];
    await expect(price([set(8)])).rejects.toMatchObject({ code: 'unavailable', artworkId: id(8), kind: 'set' });
    expect((await price([single(1)])).subtotalPence).toBe(10000); // the other one is still for sale
  });
  it('never sells the same painting twice', async () => {
    await expect(price([set(8), single(1)])).rejects.toMatchObject({ artworkId: id(1), kind: 'original' });
    await expect(price([set(8), set(9)])).rejects.toMatchObject({ artworkId: id(9), kind: 'set' });
  });
});

describe('helpers', () => {
  it('splits the price so it always adds up', () => {
    for (const parts of [[10000, 20000], [7500, 7500, 7500], [0, 0], [1, 99999]]) {
      const shares = splitSetPrice(25001, parts);
      expect(shares.reduce((a, b) => a + b, 0)).toBe(25001);
      expect(Math.min(...shares)).toBeGreaterThanOrEqual(0);
    }
  });
  it('describes the sizes', () => {
    const a = { width_cm: 50, height_cm: 100 }, b = { width_cm: 60, height_cm: 80 };
    expect(setSizes([a, a])).toBe('50 x 100 cm (19.5 x 39.5 in) each');
    expect(setSizes([a, b])).toContain(' and 60 x 80 cm');
    expect(setSizes([a, { width_cm: null, height_cm: null }])).toBe('');
  });
  it('reads the admin form, keeping the paintings in order', () => {
    const fd = new FormData();
    fd.set('title', 'City Pair'); fd.set('price', '£450');
    fd.append('artwork', id(2)); fd.append('artwork', id(1));
    expect(parseSet(fd)).toMatchObject({ errors: [], artworkIds: [id(2), id(1)], values: { slug: 'city-pair', price_pence: 45000, active: false } });
    fd.delete('artwork'); fd.set('price', '0');
    expect(parseSet(fd).errors).toHaveLength(2);
  });
});
