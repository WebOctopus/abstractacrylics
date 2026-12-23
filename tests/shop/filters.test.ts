import { describe, expect, it } from 'vitest';
import type { Artwork, Category } from '../../src/lib/catalogue';
import type { ArtworkSet } from '../../src/lib/sets';
import { filterShop, shopTabs } from '../../src/lib/shop';

const art = (slug: string, over: Partial<Artwork> = {}): Artwork => ({
  id: slug, slug, title: slug, description: null, medium: 'Acrylic on canvas',
  width_cm: null, height_cm: null, depth_cm: null, year: null,
  original_price_pence: null, original_status: 'sold', reserved_until: null,
  prints_enabled: false, featured: false, sort_order: 0, images: [], prints: [], categoryIds: [], onPaper: false, ...over,
});
const paper: Category = { id: 'p', slug: 'acrylics-on-paper', name: 'Acrylics on Paper', description: null };
const setsCat: Category = { id: 's', slug: 'acrylic-sets', name: 'Acrylic Sets', description: null };
const one = art('one', { original_status: 'available', original_price_pence: 7500, categoryIds: ['p'] });
const two = art('two', { featured: true });
const set: ArtworkSet = {
  id: 'set', slug: 'set', title: 'Set', description: null, pricePence: 13000, active: true, artworks: [one, two], complete: true,
};
const result = (show: string, cat: Category | null) => {
  const r = filterShop(show, cat, [one, two], [set]);
  return [...r.sets.map((s) => s.slug), ...r.artworks.map((a) => a.slug)];
};
const labels = (...args: Parameters<typeof shopTabs>) => shopTabs(...args).map((t) => t.label);

describe('shop filters', () => {
  it('filters by tab and category together', () => {
    expect(result('all', null)).toEqual(['set', 'one', 'two']);
    expect(result('originals', null)).toEqual(['set', 'one']);
    expect(result('sets', null)).toEqual(['set']);
    expect(result('prints', null)).toEqual([]);
    expect(result('featured', null)).toEqual(['two']);
    expect(result('all', paper)).toEqual(['one']);
    expect(result('featured', paper)).toEqual([]);
  });

  it('lists every set in a sets category', () => {
    expect(result('all', setsCat)).toEqual(['set']);
  });

  it('drops the Sets tab when a sets category already covers it, but keeps old links working', () => {
    expect(labels('all', [one], [paper], [set])).toEqual(['All work', 'Originals available', 'Sets', 'Prints']);
    expect(labels('all', [one], [paper, setsCat], [set])).toEqual(['All work', 'Originals available', 'Prints']);
    expect(labels('sets', [one], [setsCat], [set])).toContain('Sets');
  });

  it('shows Featured only once a painting is ticked', () => {
    expect(labels('all', [one], [], [])).not.toContain('Featured');
    expect(labels('all', [two], [], [])).toContain('Featured');
  });
});
