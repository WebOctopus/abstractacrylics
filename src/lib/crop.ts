/** Cropping photos in the admin: the geometry, and where cropped files are kept. */
import { isBucketPath } from './supabase';

export interface Point { x: number; y: number }
/** Corners of the crop: top left, top right, bottom right, bottom left. */
export type Quad = [Point, Point, Point, Point];
export interface Size { width: number; height: number }

/** Longest side of a photo we keep, in pixels. */
export const MAX_SIDE = 2400;
/** A crop this close to the painting's shape is taken to be the whole painting, seen at a slight angle. */
const NEARLY = 0.15;

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Roughly how big the cropped area is, once its corners are square. */
export function quadSize([tl, tr, br, bl]: Quad): Size {
  return { width: (distance(tl, tr) + distance(bl, br)) / 2, height: (distance(tl, bl) + distance(tr, br)) / 2 };
}

/** False if the corners have been dragged past each other, or the area is tiny. */
export function isUsable(quad: Quad, smallest = 8): boolean {
  const { width, height } = quadSize(quad);
  if (width < smallest || height < smallest) return false;
  return quad.every((p, i) => {
    const next = quad[(i + 1) % 4];
    const after = quad[(i + 2) % 4];
    return (next.x - p.x) * (after.y - next.y) - (next.y - p.y) * (after.x - next.x) > 0;
  });
}

export const nearlyShape = (quad: Quad, ratio: number) => {
  const { width, height } = quadSize(quad);
  return Math.abs(width / height / ratio - 1) <= NEARLY;
};

/** Pixel size of the finished photo. With a ratio (width / height), exactly that shape. */
export function outputSize(quad: Quad, ratio: number | null, max = MAX_SIDE): Size {
  let { width, height } = quadSize(quad);
  if (ratio) {
    height = Math.sqrt((width * height) / ratio);
    width = height * ratio;
  }
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Maps a point of the finished photo (0 to 1 each way) to the original, allowing for perspective. */
export function project([p0, p1, p2, p3]: Quad): (u: number, v: number) => Point {
  const dx1 = p1.x - p2.x, dy1 = p1.y - p2.y;
  const dx2 = p3.x - p2.x, dy2 = p3.y - p2.y;
  const sx = p0.x - p1.x + p2.x - p3.x, sy = p0.y - p1.y + p2.y - p3.y;
  const det = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / det;
  const h = (dx1 * sy - sx * dy1) / det;
  const a = p1.x - p0.x + g * p1.x, b = p3.x - p0.x + h * p3.x;
  const d = p1.y - p0.y + g * p1.y, e = p3.y - p0.y + h * p3.y;
  return (u, v) => {
    const w = g * u + h * v + 1;
    return { x: (a * u + b * v + p0.x) / w, y: (d * u + e * v + p0.y) / w };
  };
}

interface Pixels extends Size { data: Uint8ClampedArray }

/** Fills `out` with the area inside the corners, straightened. */
export function straighten(source: Pixels, quad: Quad, out: Pixels): void {
  const at = project(quad);
  const { data: src, width: sw, height: sh } = source;
  const { data: dst, width, height } = out;
  let i = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = at((x + 0.5) / width, (y + 0.5) / height);
      const px = Math.min(Math.max(p.x - 0.5, 0), sw - 1);
      const py = Math.min(Math.max(p.y - 0.5, 0), sh - 1);
      const x0 = Math.floor(px), y0 = Math.floor(py);
      const fx = px - x0, fy = py - y0;
      const right = x0 < sw - 1 ? 4 : 0, down = y0 < sh - 1 ? sw * 4 : 0;
      const o = (y0 * sw + x0) * 4;
      for (let c = 0; c < 3; c++) {
        const top = src[o + c] * (1 - fx) + src[o + right + c] * fx;
        const bottom = src[o + down + c] * (1 - fx) + src[o + down + right + c] * fx;
        dst[i + c] = top * (1 - fy) + bottom * fy;
      }
      dst[i + 3] = 255;
      i += 4;
    }
  }
}

// A cropped photo is a new file. The original is kept, and the crop's path says which file that is and
// how big the crop is, so it can be cropped again or undone without anything extra in the database:
//   artworks/<artwork id>/crops/<original>/<width>x<height>-<random id>.jpg
// where <original> is a file in artworks/<artwork id>/, or "site/..." for a photo shipped with the site.
const CROP = /^(artworks\/[^/]+\/)crops\/(.+)\/(\d+)x(\d+)-[0-9a-f-]+\.jpg$/;

export function cropPath(folder: string, original: string, { width, height }: Size, id: string): string {
  const from = original.startsWith('/') ? `site${original}` : original.slice(folder.length);
  return `${folder}crops/${from}/${width}x${height}-${id}.jpg`;
}

/** What a crop was made from and its size, or null if the photo isn't a crop. */
export function parseCrop(storagePath: string): (Size & { original: string }) | null {
  const m = CROP.exec(storagePath);
  if (!m || !Number(m[3]) || !Number(m[4])) return null;
  return {
    original: m[2].startsWith('site/') ? m[2].slice(4) : m[1] + m[2],
    width: Number(m[3]),
    height: Number(m[4]),
  };
}

export const originalOf = (storagePath: string) => parseCrop(storagePath)?.original ?? storagePath;

/** Every file in the bucket that belongs to a photo: the photo itself, and the original if it is a crop. */
export const bucketFiles = (storagePath: string) =>
  [...new Set([storagePath, originalOf(storagePath)])].filter(isBucketPath);
