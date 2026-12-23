import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FILLED_IN_PHOTOS, FLAT_PHOTOS } from '../../src/data/flat-photos';
import { mapArtwork } from '../../src/lib/catalogue';
import { ROOMS, fitsWall, flatPhoto, hang, roomImage, sameShape, wallMask } from '../../src/lib/rooms';

describe('hang', () => {
  it('keeps the painting to scale and centred', () => {
    const p = hang([{ widthCm: 50, heightCm: 100 }], ROOMS[0])[0];
    expect(p.width).toBeCloseTo(12.5); // 50 of 400 cm
    expect(p.height).toBeCloseTo(33.33, 1); // 100 of 300 cm
    expect(p.left).toBeCloseTo(43.75);
  });
  it('hangs small paintings at eye level and tall ones just above the furniture', () => {
    expect(hang([{ widthCm: 40, heightCm: 40 }], { clear: 108 })[0].top).toBeCloseTo(((258 - 170) / 300) * 100);
    expect(hang([{ widthCm: 50, heightCm: 100 }], { clear: 125 })[0].top).toBeCloseTo(((258 - 225) / 300) * 100);
  });
  it('never pushes a very tall painting into the ceiling', () => {
    expect(hang([{ widthCm: 100, heightCm: 180 }], { clear: 125 })[0].top).toBeCloseTo(((258 - 248) / 300) * 100);
  });
});

describe('a set', () => {
  it('hangs side by side in order, centred, 8 cm apart and with middles in line', () => {
    const [a, b] = hang([{ widthCm: 50, heightCm: 100 }, { widthCm: 60, heightCm: 80 }], ROOMS[0]);
    expect(a.left).toBeCloseTo(((400 - 118) / 2 / 400) * 100);
    expect(b.left - (a.left + a.width)).toBeCloseTo(2); // 8 of 400 cm
    expect(a.left + (b.left + b.width)).toBeCloseTo(100);
    expect(a.top + a.height / 2).toBeCloseTo(b.top + b.height / 2);
  });
  it('knows when the paintings are too wide for the wall', () => {
    const wide = { widthCm: 150, heightCm: 100 };
    expect(fitsWall([wide, wide])).toBe(true);
    expect(fitsWall([wide, wide, wide])).toBe(false);
  });
});

describe('photos', () => {
  const a4 = (slug: string) => ({ slug, width_cm: 21, height_cm: 29.7 });
  it('has a file for every room and every prepared crop', () => {
    const files = [...ROOMS.flatMap((r) => [roomImage(r.id), wallMask(r.id)]), ...[...FLAT_PHOTOS].map((s) => `/artworks/${s}/flat.jpg`), ...[...FILLED_IN_PHOTOS].map((s) => `/artworks/${s}/room.jpg`)];
    expect(files.filter((f) => !existsSync(`public${f}`))).toEqual([]);
  });
  it('uses the prepared crop for imported paintings, and nothing when there is none', () => {
    const imported = { storage_path: '/artworks/x/01.jpg', url: '/artworks/x/01.jpg' };
    expect(flatPhoto(a4('red-and-blue-city'), imported)).toEqual({ url: '/artworks/red-and-blue-city/flat.jpg', checkShape: false, filledIn: false });
    expect(flatPhoto(a4('orange-flowers-i'), imported)).toMatchObject({ url: '/artworks/orange-flowers-i/room.jpg', filledIn: true });
    expect(flatPhoto(a4('gold-fronds'), imported)).toBeNull();
    expect(flatPhoto(a4('no-photos'))).toBeNull();
  });
  it('prefers a new uploaded first photo, once its shape is checked', () => {
    expect(flatPhoto(a4('red-and-blue-city'), { storage_path: 'artworks/1/a.jpg', url: 'https://x/a.jpg' })).toEqual({ url: 'https://x/a.jpg', checkShape: true, filledIn: false });
    expect(sameShape(0.5, 50, 100)).toBe(true);
    expect(sameShape(1, 50, 100)).toBe(false);
  });
  it('uses a crop made in the admin if it is the shape of the painting, or else the prepared photo', () => {
    const crop = (size: string) => ({ storage_path: `artworks/1/crops/site/artworks/x/01.jpg/${size}-ab.jpg`, url: 'https://x/crop.jpg' });
    expect(flatPhoto(a4('orange-flowers-i'), crop('210x297'))).toEqual({ url: 'https://x/crop.jpg', checkShape: false, filledIn: false });
    expect(flatPhoto(a4('orange-flowers-i'), crop('340x390'))).toMatchObject({ url: '/artworks/orange-flowers-i/room.jpg', filledIn: true });
    expect(flatPhoto(a4('gold-fronds'), crop('340x390'))).toBeNull();
  });
});

describe('paintings on paper', () => {
  const row = (category: string) => ({ title: 'X', medium: 'Acrylic on canvas', depth_cm: 2, artwork_categories: [{ category_id: 'c', categories: { name: category } }] });
  it('have no depth, and say paper', () => {
    expect(mapArtwork(row('Acrylics on Paper'))).toMatchObject({ onPaper: true, depth_cm: null, medium: 'Acrylic on paper' });
    expect(mapArtwork(row('Acrylics on Canvas'))).toMatchObject({ onPaper: false, depth_cm: 2, medium: 'Acrylic on canvas' });
    expect(mapArtwork({ ...row('Acrylics on Paper'), medium: 'Ink on card' }).medium).toBe('Ink on card');
  });
});
