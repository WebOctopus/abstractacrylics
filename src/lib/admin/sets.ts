// Reading the set form, and explaining to the admin why a set isn't showing in the shop.
import { isOriginalAvailable, type Artwork } from '../catalogue';
import { fitsWall, flatPhoto } from '../rooms';
import type { ArtworkSet } from '../sets';
import { isUuid } from './bulk';
import { bool, optInt, optStr, poundsToPence, slugify, str } from './form';

export function parseSet(fd: FormData) {
  const errors: string[] = [];
  const title = str(fd, 'title');
  if (!title) errors.push('Give the set a name.');
  const slug = slugify(str(fd, 'slug') || title);
  if (title && !slug) errors.push("Couldn't make a web address from that name. Type one in.");
  const price = poundsToPence(str(fd, 'price'));
  if (!price) errors.push('Enter the price for the set, like 450 or 450.00.');
  const artworkIds = [...new Set(fd.getAll('artwork').map(String).filter(isUuid))];
  if (artworkIds.length < 2) errors.push('Choose at least two paintings.');
  return {
    errors,
    artworkIds,
    values: {
      title,
      slug,
      description: optStr(fd, 'description'),
      price_pence: price || 0,
      sort_order: optInt(fd, 'sort_order') ?? 0,
      active: bool(fd, 'active'),
    },
  };
}

/** Why the set isn't for sale right now, or null if it is. */
export function setProblem(set: ArtworkSet): string | null {
  if (!set.active) return 'Hidden';
  if (!set.complete) return 'A painting in it is still a draft';
  const gone = set.artworks.filter((a) => !isOriginalAvailable(a));
  if (gone.length) {
    return gone.map((a) => {
      if (a.original_status === 'sold') return `${a.title} has sold`;
      if (a.original_status === 'reserved') return `${a.title} is reserved`;
      return a.original_status === 'available' ? `${a.title} has no price` : `${a.title} isn't for sale`;
    }).join('; ');
  }
  return set.artworks.length < 2 ? 'Needs at least two paintings' : null;
}

type RoomArtwork = Pick<Artwork, 'slug' | 'title' | 'width_cm' | 'height_cm'> & { images: Parameters<typeof flatPhoto>[1][] };

/** Why the page of a painting, or a set of them, can't show the room view, or null if it can. Depth is never needed. */
export function roomProblem(artworks: RoomArtwork[]): string | null {
  const noSize = artworks.filter((a) => !a.width_cm || !a.height_cm);
  if (noSize.length) return `add a width and height for ${noSize.map((a) => a.title).join(' and ')}`;
  const noPhoto = artworks.filter((a) => !flatPhoto(a.slug, a.images[0]));
  if (noPhoto.length) return `make a straight-on photo, cropped to the painting's edges, the first photo of ${noPhoto.map((a) => a.title).join(' and ')}`;
  if (!fitsWall(artworks.map((a) => ({ widthCm: a.width_cm!, heightCm: a.height_cm! })))) return 'the paintings are too wide to fit side by side on the wall in the picture';
  return null;
}
