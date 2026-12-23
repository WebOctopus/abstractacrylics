import { describe, expect, it } from 'vitest';
import { bucketFiles, cropPath, isUsable, nearlyShape, originalOf, outputSize, parseCrop, project, straighten, type Quad } from '../../src/lib/crop';

const rect = (x: number, y: number, w: number, h: number): Quad => [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }];
const angled: Quad = [{ x: 10, y: 20 }, { x: 90, y: 5 }, { x: 95, y: 98 }, { x: 5, y: 80 }];

describe('crop geometry', () => {
  it('sends the corners of the finished photo to the corners that were picked', () => {
    const at = project(angled);
    [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([u, v], i) => {
      expect(at(u, v).x).toBeCloseTo(angled[i].x);
      expect(at(u, v).y).toBeCloseTo(angled[i].y);
    });
  });
  it('keeps straight lines straight: the diagonals still cross in the middle', () => {
    const { x, y } = project(angled)(0.5, 0.5);
    const cross = (a: { x: number; y: number }, b: { x: number; y: number }) => (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
    expect(cross(angled[0], angled[2])).toBeCloseTo(0);
    expect(cross(angled[1], angled[3])).toBeCloseTo(0);
  });
  it('copies a plain rectangle pixel for pixel', () => {
    const data = new Uint8ClampedArray(6 * 5 * 4).map((_, i) => (i % 4 === 3 ? 255 : i));
    const out = { width: 3, height: 2, data: new Uint8ClampedArray(3 * 2 * 4) };
    straighten({ width: 6, height: 5, data }, rect(2, 1, 3, 2), out);
    const px = (x: number, y: number) => [...data.slice((y * 6 + x) * 4, (y * 6 + x) * 4 + 4)];
    expect([...out.data]).toEqual([...px(2, 1), ...px(3, 1), ...px(4, 1), ...px(2, 2), ...px(3, 2), ...px(4, 2)]);
  });
  it('keeps the size of the crop, or makes it exactly the shape of the painting', () => {
    expect(outputSize(rect(0, 0, 300, 400), null)).toEqual({ width: 300, height: 400 });
    expect(outputSize(rect(0, 0, 6000, 3000), null)).toEqual({ width: 2400, height: 1200 });
    const { width, height } = outputSize(rect(0, 0, 720, 1000), 29.7 / 42);
    expect(width / height).toBeCloseTo(29.7 / 42, 2);
    expect(nearlyShape(rect(0, 0, 720, 1000), 29.7 / 42)).toBe(true);
    expect(nearlyShape(rect(0, 0, 342, 396), 29.7 / 42)).toBe(false); // Orange Flowers I, bottom cut off
  });
  it('refuses crops that are folded over or tiny', () => {
    const [tl, tr, br, bl] = rect(0, 0, 100, 100);
    expect(isUsable([tl, tr, br, bl])).toBe(true);
    expect(isUsable([tr, tl, br, bl])).toBe(false);
    expect(isUsable(rect(0, 0, 100, 3))).toBe(false);
  });
});

describe('where crops are kept', () => {
  const folder = 'artworks/123/';
  const size = { width: 594, height: 840 };
  it('remembers the original, for uploads and for photos shipped with the site', () => {
    for (const original of ['artworks/123/abc.jpg', '/artworks/orange-flowers-i/01.jpg']) {
      const path = cropPath(folder, original, size, '0f-1a');
      expect(path.startsWith(folder)).toBe(true);
      expect(parseCrop(path)).toEqual({ ...size, original });
      expect(originalOf(path)).toBe(original);
    }
    expect(parseCrop('artworks/123/abc.jpg')).toBeNull();
    expect(originalOf('artworks/123/abc.jpg')).toBe('artworks/123/abc.jpg');
  });
  it('removes the original along with the crop, but never a photo shipped with the site', () => {
    const upload = cropPath(folder, 'artworks/123/abc.jpg', size, 'a');
    const site = cropPath(folder, '/artworks/x/01.jpg', size, 'a');
    expect(bucketFiles(upload)).toEqual([upload, 'artworks/123/abc.jpg']);
    expect(bucketFiles(site)).toEqual([site]);
    expect(bucketFiles('/artworks/x/01.jpg')).toEqual([]);
  });
});
