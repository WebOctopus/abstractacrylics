// Bulk actions and inline (spreadsheet-style) edits for the artworks list.
import { str, poundsToPence, optInt } from './form';
import { ORIGINAL_STATUSES, ARTWORK_STATUSES } from './artworks';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: string) => UUID.test(s);

export const BULK_ACTIONS = {
  publish: 'Publish',
  draft: 'Move to draft (hide)',
  feature: 'Feature on home page',
  unfeature: 'Remove from home page',
  prints_on: 'Sell prints',
  prints_off: 'Stop selling prints',
  add_all_sizes: 'Offer all active print sizes',
  original_available: 'Original: for sale',
  original_not_for_sale: 'Original: not for sale',
  original_sold: 'Original: sold',
  set_price: 'Set original price…',
  add_category: 'Add to category…',
  remove_category: 'Remove from category…',
  delete: 'Delete permanently',
} as const;
export type BulkAction = keyof typeof BULK_ACTIONS;

export function isBulkAction(s: string): s is BulkAction {
  return Object.prototype.hasOwnProperty.call(BULK_ACTIONS, s);
}

/** Ticked artwork ids from the list form. */
export function selectedIds(fd: FormData): string[] {
  return [...new Set(fd.getAll('select').map(String).filter(isUuid))];
}

export type RowEdit = {
  id: string;
  patch: {
    title: string;
    status: (typeof ARTWORK_STATUSES)[number];
    original_status: (typeof ORIGINAL_STATUSES)[number];
    original_price_pence: number | null;
    prints_enabled: boolean;
    featured: boolean;
    sort_order: number;
  };
  /** Category ids for this row, or null if the row's form had no category picker. */
  categories: string[] | null;
};

/**
 * Reads the inline-edit fields (r_<id>_<field>) for the rows listed in `rows`.
 * The browser lists only the rows that were changed in `dirty`; without
 * JavaScript every row on the page is sent.
 */
export function parseRowEdits(fd: FormData): { rows: RowEdit[]; errors: string[] } {
  const all = fd.getAll('row').map(String).filter(isUuid);
  const dirtyRaw = fd.get('dirty');
  const ids =
    typeof dirtyRaw === 'string'
      ? all.filter((id) => dirtyRaw.split(',').includes(id))
      : all;
  const rows: RowEdit[] = [];
  const errors: string[] = [];
  for (const id of ids) {
    const f = (k: string) => `r_${id}_${k}`;
    const title = str(fd, f('title'));
    const label = title || 'An artwork';
    const price = poundsToPence(str(fd, f('price')));
    const st = str(fd, f('status')) as RowEdit['patch']['status'];
    const os = str(fd, f('original')) as RowEdit['patch']['original_status'];
    const original_status = ORIGINAL_STATUSES.includes(os) ? os : 'not_for_sale';
    let ok = true;
    if (!title) { errors.push('Every artwork needs a title.'); ok = false; }
    if (Number.isNaN(price)) { errors.push(`${label}: price must be a number like 450 or 450.00.`); ok = false; }
    if (original_status === 'available' && !price) {
      errors.push(`${label}: set a price before marking the original for sale.`);
      ok = false;
    }
    if (!ok) continue;
    rows.push({
      id,
      patch: {
        title,
        status: ARTWORK_STATUSES.includes(st) ? st : 'draft',
        original_status,
        original_price_pence: Number.isNaN(price) ? null : price,
        prints_enabled: fd.get(f('prints')) === 'on',
        featured: fd.get(f('featured')) === 'on',
        sort_order: optInt(fd, f('order')) ?? 0,
      },
      categories: fd.get(f('cats_present'))
        ? [...new Set(fd.getAll(f('cats')).map(String).filter(isUuid))]
        : null,
    });
  }
  return { rows, errors };
}

/** Which category links to add and remove to go from `current` to `wanted`. */
export function diffLinks(
  artworkId: string,
  current: string[],
  wanted: string[],
): { add: { artwork_id: string; category_id: string }[]; remove: string[] } {
  const cur = new Set(current);
  const want = new Set(wanted);
  return {
    add: [...want].filter((c) => !cur.has(c)).map((category_id) => ({ artwork_id: artworkId, category_id })),
    remove: [...cur].filter((c) => !want.has(c)),
  };
}

export const SORTS = {
  order: 'sort_order',
  title: 'title',
  price: 'original_price_pence',
  status: 'status',
  updated: 'updated_at',
  created: 'created_at',
} as const;
export type SortKey = keyof typeof SORTS;
export function parseSort(s: string | null): SortKey {
  return s && Object.prototype.hasOwnProperty.call(SORTS, s) ? (s as SortKey) : 'order';
}
