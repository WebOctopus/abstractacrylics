/**
 * Read-only catalogue queries. Anon reads need explicit column lists
 * (the anon role has column-level grants, so select('*') would fail).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { isPaperCategory } from './paper';
import { imageUrl } from './supabase';

export type OriginalStatus = 'available' | 'reserved' | 'sold' | 'not_for_sale';

export interface ArtworkImage {
  id: string;
  storage_path: string;
  alt: string | null;
  sort_order: number;
  url: string | null;
}

export interface PrintOption {
  variantId: string;
  sizeId: string;
  label: string;
  widthCm: number | null;
  heightCm: number | null;
  pricePence: number;
  sortOrder: number;
}

export interface Artwork {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  medium: string;
  width_cm: number | null;
  height_cm: number | null;
  depth_cm: number | null;
  year: number | null;
  original_price_pence: number | null;
  original_status: OriginalStatus;
  reserved_until: string | null;
  prints_enabled: boolean;
  featured: boolean;
  sort_order: number;
  images: ArtworkImage[];
  prints: PrintOption[];
  /** Ids of the artwork's active categories. */
  categoryIds: string[];
  /** In a paper category: depth is left out and the default medium reads "on paper". */
  onPaper: boolean;
}

export interface Category {
  id: string;
  slug: string;
  name: string;
  description: string | null;
}

export const ARTWORK_COLUMNS =
  'id,slug,title,description,medium,width_cm,height_cm,depth_cm,year,original_price_pence,original_status,reserved_until,prints_enabled,featured,sort_order';
const IMAGE_COLUMNS = 'artwork_images(id,storage_path,alt,sort_order)';
const VARIANT_COLUMNS =
  'print_variants(id,price_pence,active,print_size_id,print_sizes(id,label,width_cm,height_cm,default_price_pence,sort_order,active))';

export const ARTWORK_SELECT = `${ARTWORK_COLUMNS},${IMAGE_COLUMNS},${VARIANT_COLUMNS},artwork_categories(category_id,categories(name))`;

/** An original can be bought if it is available, or its checkout hold has lapsed. */
export function isOriginalAvailable(
  a: Pick<Artwork, 'original_status' | 'original_price_pence' | 'reserved_until'>,
  now = new Date(),
): boolean {
  if (a.original_price_pence == null) return false;
  if (a.original_status === 'available') return true;
  if (a.original_status === 'reserved') {
    return !a.reserved_until || new Date(a.reserved_until) < now;
  }
  return false;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function mapArtwork(row: any): Artwork {
  const images: ArtworkImage[] = (row.artwork_images ?? [])
    .map((i: any) => ({ ...i, url: imageUrl(i.storage_path) }))
    .sort((a: ArtworkImage, b: ArtworkImage) => a.sort_order - b.sort_order);

  const prints: PrintOption[] = row.prints_enabled
    ? (row.print_variants ?? [])
        .filter((v: any) => v.active && v.print_sizes && v.print_sizes.active !== false)
        .map((v: any) => ({
          variantId: v.id,
          sizeId: v.print_sizes.id,
          label: v.print_sizes.label,
          widthCm: v.print_sizes.width_cm,
          heightCm: v.print_sizes.height_cm,
          pricePence: v.price_pence ?? v.print_sizes.default_price_pence,
          sortOrder: v.print_sizes.sort_order ?? 0,
        }))
        .sort((a: PrintOption, b: PrintOption) => a.sortOrder - b.sortOrder)
    : [];

  const categoryIds: string[] = (row.artwork_categories ?? []).map((l: any) => l.category_id);
  const { artwork_images: _i, print_variants: _v, artwork_categories: _c, ...rest } = row;
  const onPaper = (row.artwork_categories ?? []).some((l: any) => isPaperCategory(l.categories?.name ?? ''));
  if (onPaper) {
    rest.depth_cm = null;
    if (rest.medium === 'Acrylic on canvas') rest.medium = 'Acrylic on paper'; // canvas is only the form's default
  }
  return { ...rest, images, prints, categoryIds, onPaper };
}

export async function listArtworks(
  supabase: SupabaseClient,
  opts: { featuredOnly?: boolean; limit?: number } = {},
): Promise<Artwork[]> {
  let q = supabase
    .from('artworks')
    .select(ARTWORK_SELECT)
    .eq('status', 'published')
    .order('sort_order', { ascending: true })
    .order('published_at', { ascending: false, nullsFirst: false });
  if (opts.featuredOnly) q = q.eq('featured', true);
  if (opts.limit) q = q.limit(opts.limit);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []).map(mapArtwork);
}

/** Titles of the given artworks that are currently published, keyed by slug. */
export async function listPublishedTitles(supabase: SupabaseClient, slugs: string[]): Promise<Map<string, string>> {
  const { data, error } = await supabase
    .from('artworks')
    .select('slug,title')
    .eq('status', 'published')
    .in('slug', slugs);
  if (error) throw error;
  return new Map((data ?? []).map((a) => [a.slug, a.title]));
}

/** Active categories, in display order. */
export async function listCategories(supabase: SupabaseClient): Promise<Category[]> {
  const { data, error } = await supabase
    .from('categories')
    .select('id,slug,name,description')
    .eq('active', true)
    .order('sort_order', { ascending: true })
    .order('name', { ascending: true });
  if (error) throw error;
  return data ?? [];
}

export async function getArtworkBySlug(supabase: SupabaseClient, slug: string): Promise<Artwork | null> {
  const { data, error } = await supabase
    .from('artworks')
    .select(ARTWORK_SELECT)
    .eq('status', 'published')
    .eq('slug', slug)
    .maybeSingle();
  if (error) throw error;
  return data ? mapArtwork(data) : null;
}

/** Lowest price a visitor can buy this artwork for (a print or the original). */
export function fromPrice(a: Artwork): number | null {
  const prices = a.prints.map((p) => p.pricePence);
  if (isOriginalAvailable(a) && a.original_price_pence != null) prices.push(a.original_price_pence);
  return prices.length ? Math.min(...prices) : null;
}
