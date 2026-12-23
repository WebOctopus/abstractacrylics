import { str, optStr, optInt, optNum, bool, poundsToPence, slugify } from './form';

export const ORIGINAL_STATUSES = ['available', 'reserved', 'sold', 'not_for_sale'] as const;
export const ARTWORK_STATUSES = ['draft', 'published'] as const;

export type ArtworkInput = {
  title: string;
  slug: string;
  description: string | null;
  medium: string | null;
  width_cm: number | null;
  height_cm: number | null;
  depth_cm: number | null;
  year: number | null;
  original_price_pence: number | null;
  original_status: (typeof ORIGINAL_STATUSES)[number];
  prints_enabled: boolean;
  status: (typeof ARTWORK_STATUSES)[number];
  featured: boolean;
  sort_order: number;
};

export function parseArtwork(fd: FormData): { values: ArtworkInput; errors: string[] } {
  const errors: string[] = [];
  const title = str(fd, 'title');
  if (!title) errors.push('Title is required.');
  const slug = slugify(str(fd, 'slug') || title);
  if (!slug) errors.push('Slug could not be made from the title.');

  const priceRaw = str(fd, 'original_price');
  const original_price_pence = poundsToPence(priceRaw);
  if (Number.isNaN(original_price_pence)) errors.push('Original price must be a number like 450 or 450.00.');

  const os = str(fd, 'original_status') as ArtworkInput['original_status'];
  const original_status = ORIGINAL_STATUSES.includes(os) ? os : 'not_for_sale';
  if (original_status === 'available' && !original_price_pence) {
    errors.push('Set a price for the original if it is for sale.');
  }
  const st = str(fd, 'status') as ArtworkInput['status'];
  const status = ARTWORK_STATUSES.includes(st) ? st : 'draft';

  const year = optInt(fd, 'year');
  if (year !== null && (year < 1900 || year > 2100)) errors.push('Year looks wrong.');

  return {
    errors,
    values: {
      title,
      slug,
      description: optStr(fd, 'description'),
      medium: optStr(fd, 'medium'),
      width_cm: optNum(fd, 'width_cm'),
      height_cm: optNum(fd, 'height_cm'),
      depth_cm: optNum(fd, 'depth_cm'),
      year,
      original_price_pence: Number.isNaN(original_price_pence) ? null : original_price_pence,
      original_status,
      prints_enabled: bool(fd, 'prints_enabled'),
      status,
      featured: bool(fd, 'featured'),
      sort_order: optInt(fd, 'sort_order') ?? 0,
    },
  };
}

/** Friendly text for common Postgres errors. */
export function dbMessage(err: { code?: string; message: string }): string {
  if (err.code === '23505') return 'That slug is already used by another artwork. Choose a different one.';
  if (err.code === '23503') return 'A painting that is part of a set can\'t be deleted. Take it out of the set first (under Sets).';
  if (err.code === '42501') return 'Permission denied. Is your account an admin? Try signing out and in again.';
  return err.message;
}
