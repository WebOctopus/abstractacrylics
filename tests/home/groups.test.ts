import { describe, expect, it } from 'vitest';
import { homeGroups } from '../../src/lib/home';
import type { Artwork, Category } from '../../src/lib/catalogue';

const art = (slug: string, over: Partial<Artwork> = {}): Artwork => ({
  id: slug, slug, title: slug, description: null, medium: 'Acrylic on canvas',
  width_cm: null, height_cm: null, depth_cm: null, year: null,
  original_price_pence: null, original_status: 'sold', reserved_until: null,
  prints_enabled: false, featured: false, sort_order: 0, images: [], prints: [], categoryIds: [], onPaper: false, ...over,
});
const forSale = { original_status: 'available', original_price_pence: 7500 } as const;
const cats: Category[] = [
  { id: 'c', slug: 'acrylics-on-canvas', name: 'Acrylics on Canvas', description: null },
  { id: 'p', slug: 'acrylics-on-paper', name: 'Acrylics on Paper', description: null },
];
const slugs = (a: Artwork[]) => a.map((x) => x.slug);

describe('homeGroups', () => {
  it('puts For Sale first, then categories, then Featured', () => {
    const groups = homeGroups([
      art('sold-canvas', { categoryIds: ['c'] }),
      art('canvas', { ...forSale, categoryIds: ['c'] }),
      art('paper', { categoryIds: ['p'], featured: true }),
    ], cats);
    expect(groups.map((g) => g.label)).toEqual(['For Sale', 'Acrylics on Canvas', 'Acrylics on Paper', 'Featured']);
    expect(groups.map((g) => slugs(g.artworks))).toEqual([['canvas'], ['canvas', 'sold-canvas'], ['paper'], ['paper']]);
  });

  it('leaves out empty groups and falls back to shop order for Featured', () => {
    const groups = homeGroups([art('a'), art('b')], cats);
    expect(groups.map((g) => g.key)).toEqual(['featured']);
    expect(slugs(groups[0].artworks)).toEqual(['a', 'b']);
    expect(homeGroups([], cats)).toEqual([]);
  });

  it('does not count an available painting without a price as for sale', () => {
    expect(homeGroups([art('a', { original_status: 'available' })], []).map((g) => g.key)).toEqual(['featured']);
  });

  it('caps each group', () => {
    const many = Array.from({ length: 20 }, (_, i) => art(`a${i}`, forSale));
    expect(homeGroups(many, [], 12)[0].artworks).toHaveLength(12);
  });
});
