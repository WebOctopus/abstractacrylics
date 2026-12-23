/** Rooms for the "See it in your home" preview. Pictures come from scripts/rooms/render.py. */
import { parseCrop } from './crop';
import { FILLED_IN_PHOTOS, FLAT_PHOTOS } from '../data/flat-photos';

/** What the pictures show, measured at the wall in cm. Must match FRAME_* in render.py. */
const FRAME = { width: 400, top: 258, height: 300 };
/** Paintings hang with their middle at about eye level, if the furniture leaves room. */
const EYE_LEVEL = 150;
const HIGHEST = 248;

export const ROOMS = [
  { id: 'living', name: 'Living room', clear: 108, scale: 'The sofa is 2.1 m wide.' },
  { id: 'bedroom', name: 'Bedroom', clear: 125, scale: 'The bed is a king size, 1.5 m wide.' },
  { id: 'kitchen', name: 'Kitchen', clear: 120, scale: 'Each cupboard is 60 cm wide.' },
  { id: 'dining', name: 'Dining area', clear: 120, scale: 'The table is 1.8 m wide.' },
] as const;
export type Room = (typeof ROOMS)[number];

export const WALLS = [
  { name: 'Warm white', hex: '#f4efe6' },
  { name: 'Soft grey', hex: '#cfd0ce' },
  { name: 'Beige', hex: '#d9c7ae' },
  { name: 'Blush', hex: '#e3bfb3' },
  { name: 'Terracotta', hex: '#b96a4b' },
  { name: 'Sage', hex: '#a3ae93' },
  { name: 'Duck egg', hex: '#a9c4c2' },
  { name: 'Navy', hex: '#2c3e57' },
  { name: 'Charcoal', hex: '#4a4c4f' },
] as const;

export const roomImage = (id: string) => `/rooms/${id}.webp`;
export const wallMask = (id: string) => `/rooms/${id}-wall.webp`;

/** Space between the paintings of a set. */
export const GAP = 8;
/** Widest row of paintings the picture has room for. */
const WIDEST = 370;

export interface FlatPhoto {
  url: string;
  /** An uploaded photo, which might show a room rather than just the painting. */
  checkShape: boolean;
  /** Part of the painting is missing from the photo and has been filled in. Room view only. */
  filledIn: boolean;
}

export interface WallSize { widthCm: number; heightCm: number }

const rowWidth = (paintings: WallSize[]) => paintings.reduce((sum, p) => sum + p.widthCm, GAP * (paintings.length - 1));

/** False if the paintings, side by side, are wider than the wall in the picture. */
export const fitsWall = (paintings: WallSize[]) => rowWidth(paintings) <= WIDEST;

/**
 * Where paintings go in the room picture, to scale, as percentages of the picture.
 * They hang side by side in the order given, with their middles in line.
 */
export function hang(paintings: WallSize[], room: Pick<Room, 'clear'>) {
  const tallest = Math.max(...paintings.map((p) => p.heightCm));
  const wanted = Math.max(room.clear, EYE_LEVEL - tallest / 2);
  const middle = Math.min(wanted, HIGHEST - tallest) + tallest / 2;
  let x = (FRAME.width - rowWidth(paintings)) / 2;
  return paintings.map(({ widthCm, heightCm }) => {
    const left = x;
    x += widthCm + GAP;
    return {
      left: (left / FRAME.width) * 100,
      top: ((FRAME.top - middle - heightCm / 2) / FRAME.height) * 100,
      width: (widthCm / FRAME.width) * 100,
      height: (heightCm / FRAME.height) * 100,
    };
  });
}

/**
 * The photo to hang. A first photo cropped to the painting's shape in the admin comes first. Imported
 * paintings otherwise use their prepared crop. For photos uploaded in the admin without cropping it is
 * the first photo, which the page only uses once it has checked that the photo is the same shape as
 * the painting (a photo of a room is not).
 */
export function flatPhoto(
  { slug, width_cm, height_cm }: { slug: string; width_cm: number | null; height_cm: number | null },
  firstImage?: { storage_path: string; url: string | null },
): FlatPhoto | null {
  const crop = firstImage?.url ? parseCrop(firstImage.storage_path) : null;
  if (crop) {
    if (width_cm && height_cm && sameShape(crop.width / crop.height, width_cm, height_cm)) return { url: firstImage!.url!, checkShape: false, filledIn: false };
  } else if (firstImage?.url && !firstImage.storage_path.startsWith('/')) return { url: firstImage.url, checkShape: true, filledIn: false };
  if (FLAT_PHOTOS.has(slug)) return { url: `/artworks/${slug}/flat.jpg`, checkShape: false, filledIn: false };
  if (FILLED_IN_PHOTOS.has(slug)) return { url: `/artworks/${slug}/room.jpg`, checkShape: false, filledIn: true };
  return null;
}

/** True if a photo is the same shape as the painting, give or take 6%. */
export const sameShape = (photoRatio: number, widthCm: number, heightCm: number) =>
  Math.abs(photoRatio / (widthCm / heightCm) - 1) <= 0.06;
