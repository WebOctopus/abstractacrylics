/**
 * Sets: two or more matching paintings sold together at one price.
 *
 * Whether a set can be bought is worked out from its paintings every time, so there is
 * nothing to update when a painting sells on its own: the set simply stops being offered
 * and the paintings that are left carry on as single products.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { ARTWORK_SELECT, isOriginalAvailable, mapArtwork, type Artwork } from './catalogue';
import { formatSizeBoth } from './format';

export interface ArtworkSet {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  pricePence: number;
  active: boolean;
  /** Left to right, as they hang on the wall. Published paintings only. */
  artworks: Artwork[];
  /** False if a painting in the set isn't published, so it must not be sold as a set. */
  complete: boolean;
}

export const SET_SELECT =
  `id,slug,title,description,price_pence,sort_order,active,artwork_set_items(position,artworks(status,${ARTWORK_SELECT}))`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function mapSet(row: any): ArtworkSet {
  const items = [...(row.artwork_set_items ?? [])].sort((a, b) => a.position - b.position);
  // Visitors get null for an unpublished painting; the server's own client gets the draft row.
  const published = items.filter((i) => i.artworks?.status === 'published');
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    pricePence: row.price_pence,
    active: row.active,
    artworks: published.map((i) => mapArtwork(i.artworks)),
    complete: published.length === items.length,
  };
}

/** A set can be bought only while every painting in it can. */
export function isSetAvailable(set: ArtworkSet, now = new Date()): boolean {
  return set.active && set.complete && set.artworks.length >= 2 && set.artworks.every((a) => isOriginalAvailable(a, now));
}

/** What the paintings cost when bought one by one. */
export const separatePrice = (set: ArtworkSet) => set.artworks.reduce((sum, a) => sum + (a.original_price_pence ?? 0), 0);

/** Every set that can be bought now, in shop order. */
export async function listAvailableSets(supabase: SupabaseClient): Promise<ArtworkSet[]> {
  const { data, error } = await supabase
    .from('artwork_sets')
    .select(SET_SELECT)
    .eq('active', true)
    .order('sort_order', { ascending: true })
    .order('title', { ascending: true });
  if (error) throw error;
  return (data ?? []).map(mapSet).filter((s) => isSetAvailable(s));
}

export async function getSetBySlug(supabase: SupabaseClient, slug: string): Promise<ArtworkSet | null> {
  const { data, error } = await supabase
    .from('artwork_sets')
    .select(SET_SELECT)
    .eq('active', true)
    .eq('slug', slug)
    .maybeSingle();
  if (error) throw error;
  return data ? mapSet(data) : null;
}

/**
 * Share the set price between its paintings, in proportion to their own prices, so an order
 * can list each painting and still add up to exactly the set price.
 */
export function splitSetPrice(pricePence: number, separatePences: number[]): number[] {
  const total = separatePences.reduce((s, p) => s + p, 0);
  let left = pricePence;
  return separatePences.map((p, i) => {
    if (i === separatePences.length - 1) return left;
    const share = Math.floor(total ? (pricePence * p) / total : pricePence / separatePences.length);
    left -= share;
    return share;
  });
}

/** "50 x 100 cm (19.5 x 39.5 in) each", or each size in turn. Empty if any size is missing. */
export function setSizes(artworks: Pick<Artwork, 'width_cm' | 'height_cm'>[]): string {
  const sizes = artworks.map((a) => formatSizeBoth(a.width_cm, a.height_cm));
  if (sizes.some((s) => !s)) return '';
  return new Set(sizes).size === 1 ? `${sizes[0]} each` : sizes.join(' and ');
}

const NUMBERS = ['', '', 'two', 'three', 'four', 'five', 'six'];
/** 2 -> "two", 9 -> "9". */
export const countWord = (n: number) => NUMBERS[n] || String(n);
