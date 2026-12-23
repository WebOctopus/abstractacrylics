import { describe, expect, it } from 'vitest';
import { parseRowEdits, selectedIds, diffLinks, isBulkAction, parseSort, parseCm } from '../../src/lib/admin/bulk';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C1 = '33333333-3333-4333-8333-333333333333';
const C2 = '44444444-4444-4444-8444-444444444444';

function row(fd: FormData, id: string, v: Record<string, string | string[]>) {
  fd.append('row', id);
  for (const [k, val] of Object.entries(v)) for (const x of [val].flat()) fd.append(`r_${id}_${k}`, x);
}

describe('parseRowEdits', () => {
  it('only reads the rows marked dirty', () => {
    const fd = new FormData();
    row(fd, A, { title: 'Ocean Gold', status: 'published', original: 'available', price: '450', prints: 'on', order: '5' });
    row(fd, B, { title: 'Other', status: 'draft', original: 'not_for_sale', price: '', order: '6' });
    fd.set('dirty', A);
    const { rows, errors } = parseRowEdits(fd);
    expect(errors).toEqual([]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: A,
      patch: { title: 'Ocean Gold', status: 'published', original_status: 'available', original_price_pence: 45000, prints_enabled: true, featured: false, sort_order: 5 },
      categories: null,
    });
  });

  it('reads every row when there is no dirty list (no JavaScript)', () => {
    const fd = new FormData();
    row(fd, A, { title: 'One', status: 'draft', original: 'not_for_sale' });
    row(fd, B, { title: 'Two', status: 'draft', original: 'sold', price: '£1,200.50' });
    const { rows } = parseRowEdits(fd);
    expect(rows.map((r) => r.id)).toEqual([A, B]);
    expect(rows[1].patch.original_price_pence).toBe(120050);
  });

  it('rejects for-sale originals with no price, bad prices and blank titles', () => {
    const fd = new FormData();
    row(fd, A, { title: 'No price', status: 'draft', original: 'available', price: '' });
    row(fd, B, { title: '', status: 'draft', original: 'not_for_sale', price: 'abc' });
    const { rows, errors } = parseRowEdits(fd);
    expect(rows).toEqual([]);
    expect(errors.join(' ')).toMatch(/No price: set a price/);
    expect(errors.join(' ')).toMatch(/needs a title/);
    expect(errors.join(' ')).toMatch(/price must be a number/);
  });

  it('falls back to safe values for unknown statuses and reads categories', () => {
    const fd = new FormData();
    row(fd, A, { title: 'X', status: 'hacked', original: 'free', cats_present: '1', cats: [C1, 'nope', C1] });
    const { rows } = parseRowEdits(fd);
    expect(rows[0].patch.status).toBe('draft');
    expect(rows[0].patch.original_status).toBe('not_for_sale');
    expect(rows[0].categories).toEqual([C1]);
  });

  it('treats an empty category picker as "no categories"', () => {
    const fd = new FormData();
    row(fd, A, { title: 'X', status: 'draft', original: 'sold', cats_present: '1' });
    expect(parseRowEdits(fd).rows[0].categories).toEqual([]);
  });
});

describe('sizes', () => {
  it('reads width, height and depth from a row', () => {
    const fd = new FormData();
    row(fd, A, { title: 'X', status: 'draft', original: 'sold', w: '50', h: '100,5', d: '' });
    expect(parseRowEdits(fd).rows[0].patch).toMatchObject({ width_cm: 50, height_cm: 100.5, depth_cm: null });
  });
  it('rejects a size that is not a number of cm', () => {
    const fd = new FormData();
    row(fd, A, { title: 'Big', status: 'draft', original: 'sold', w: '50cm' });
    const { rows, errors } = parseRowEdits(fd);
    expect(rows).toEqual([]);
    expect(errors[0]).toMatch(/Big: sizes must be numbers/);
  });
  it('parseCm', () => {
    expect(parseCm('')).toBeNull();
    expect(parseCm(' 60.04 ')).toBe(60);
    expect(Number.isNaN(parseCm('-1'))).toBe(true);
    expect(Number.isNaN(parseCm('10000'))).toBe(true);
  });
});

describe('helpers', () => {
  it('selectedIds keeps unique valid ids', () => {
    const fd = new FormData();
    for (const v of [A, A, 'x', B]) fd.append('select', v);
    expect(selectedIds(fd)).toEqual([A, B]);
  });
  it('diffLinks', () => {
    expect(diffLinks(A, [C1], [C2])).toEqual({ add: [{ artwork_id: A, category_id: C2 }], remove: [C1] });
    expect(diffLinks(A, [C1, C2], [C2, C1])).toEqual({ add: [], remove: [] });
  });
  it('validates bulk actions and sorts', () => {
    expect(isBulkAction('publish')).toBe(true);
    expect(isBulkAction('toString')).toBe(false);
    expect(parseSort('price')).toBe('price');
    expect(parseSort('constructor')).toBe('order');
    expect(parseSort(null)).toBe('order');
  });
});
