/** Rooms for the "See it in your home" preview. Pictures come from scripts/rooms/render.py. */
import { FLAT_PHOTOS } from '../data/flat-photos';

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

/** Where the painting goes in the room picture, to scale, as percentages of the picture. */
export function hang(widthCm: number, heightCm: number, room: Pick<Room, 'clear'>) {
  const wanted = Math.max(room.clear, EYE_LEVEL - heightCm / 2);
  const bottom = Math.min(wanted, HIGHEST - heightCm);
  return {
    left: ((FRAME.width - widthCm) / 2 / FRAME.width) * 100,
    top: ((FRAME.top - bottom - heightCm) / FRAME.height) * 100,
    width: (widthCm / FRAME.width) * 100,
    height: (heightCm / FRAME.height) * 100,
  };
}

/**
 * The photo to hang. Imported paintings use their prepared crop. For photos uploaded in the admin
 * it is the first photo, which the page only uses once it has checked that the photo is the same
 * shape as the painting (a photo of a room is not).
 */
export function flatPhoto(slug: string, firstImage?: { storage_path: string; url: string | null }): { url: string; checkShape: boolean } | null {
  if (firstImage?.url && !firstImage.storage_path.startsWith('/')) return { url: firstImage.url, checkShape: true };
  return FLAT_PHOTOS.has(slug) ? { url: `/artworks/${slug}/flat.jpg`, checkShape: false } : null;
}

/** True if a photo is the same shape as the painting, give or take 6%. */
export const sameShape = (photoRatio: number, widthCm: number, heightCm: number) =>
  Math.abs(photoRatio / (widthCm / heightCm) - 1) <= 0.06;
