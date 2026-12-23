import { isOriginalAvailable, type Artwork, type Category } from './catalogue';

export interface PaintingGroup {
  key: string;
  label: string;
  /** Shop page showing the full version of this group. */
  href: string;
  artworks: Artwork[];
}

/**
 * The filter pills in the homepage "Featured work" section, in display order:
 * For Sale (the default), one per active category, then Featured.
 * Groups with no paintings are left out so a visitor never lands on an empty pill.
 */
export function homeGroups(artworks: Artwork[], categories: Category[], limit = 12): PaintingGroup[] {
  const forSale = artworks.filter((a) => isOriginalAvailable(a));
  // Paintings that can still be bought come first, then the rest in shop order.
  const buyableFirst = [...forSale, ...artworks.filter((a) => !isOriginalAvailable(a))];
  const featured = artworks.filter((a) => a.featured);

  return [
    { key: 'for-sale', label: 'For Sale', href: '/shop?show=originals', artworks: forSale },
    ...categories.map((c) => ({
      key: `category-${c.slug}`,
      label: c.name,
      href: `/shop?category=${c.slug}`,
      artworks: buyableFirst.filter((a) => a.categoryIds.includes(c.id)),
    })),
    // Until something is ticked as featured in the admin, show the first few in shop order.
    { key: 'featured', label: 'Featured', href: featured.length ? '/shop?show=featured' : '/shop', artworks: featured.length ? featured : artworks.slice(0, 6) },
  ]
    .filter((g) => g.artworks.length > 0)
    .map((g) => ({ ...g, artworks: g.artworks.slice(0, limit) }));
}
