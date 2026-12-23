import { isOriginalAvailable, type Artwork, type Category } from './catalogue';
import type { ArtworkSet } from './sets';

/** A category for paintings sold as a set ("Acrylic Sets"). It lists the sets themselves, with no ticking needed. */
export const isSetsCategory = (name: string) => /\bsets?\b/i.test(name);

/** The first row of shop filters. Sets and Featured only appear when they add something. */
export function shopTabs(show: string, artworks: Artwork[], categories: Category[], sets: ArtworkSet[]) {
  const setsTagged = categories.some((c) => isSetsCategory(c.name));
  return [
    { key: 'all', label: 'All work' },
    { key: 'originals', label: 'Originals available' },
    ...((sets.length && !setsTagged) || show === 'sets' ? [{ key: 'sets', label: 'Sets' }] : []),
    { key: 'prints', label: 'Prints' },
    ...(artworks.some((a) => a.featured) || show === 'featured' ? [{ key: 'featured', label: 'Featured' }] : []),
  ];
}

/** The paintings and sets to list for the chosen filter and category. */
export function filterShop(show: string, category: Category | null, artworks: Artwork[], sets: ArtworkSet[]) {
  const inCategory = (a: Artwork) => !category || a.categoryIds.includes(category.id);
  const matches = (a: Artwork) => {
    if (show === 'sets') return false;
    if (show === 'originals') return isOriginalAvailable(a);
    if (show === 'prints') return a.prints.length > 0;
    if (show === 'featured') return a.featured;
    return true;
  };
  const allSets = category !== null && isSetsCategory(category.name);
  return {
    artworks: artworks.filter((a) => matches(a) && inCategory(a)),
    sets: show === 'prints' || show === 'featured' ? [] : sets.filter((s) => allSets || s.artworks.every(inCategory)),
  };
}
