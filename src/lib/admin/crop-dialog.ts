/** Runs the crop window (components/admin/CropDialog.astro) in the browser. */
import { MAX_SIDE, isUsable, nearlyShape, outputSize, quadSize, straighten, type Point, type Quad, type Size } from '../crop';
import { sameShape } from '../rooms';

export type CropResult =
  | { kind: 'crop'; blob: Blob; size: Size }
  | { kind: 'whole' } // keep this photo as it is
  | { kind: 'whole-rest' } // keep this one and all those after it as they are
  | { kind: 'cancel' };

export interface CropOptions {
  heading: string;
  /** Choosing photos to upload, rather than cropping one that is already there. */
  adding?: { more: boolean };
  /** The photo will be the painting's main photo, which the room view uses. */
  main: boolean;
}

/** Big enough for a sharp crop, small enough for phones to handle. */
const MAX_SOURCE = 4000;
const PREVIEW = 260;

function draw(image: CanvasImageSource & Size, scale: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff'; // behind see-through PNGs
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

const pixels = (c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(0, 0, c.width, c.height);
const scaled = (quad: Quad, by: number) => quad.map((p) => ({ x: p.x * by, y: p.y * by })) as Quad;

function render(source: ImageData, quad: Quad, size: Size, canvas: HTMLCanvasElement) {
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext('2d')!;
  const out = ctx.createImageData(size.width, size.height);
  straighten(source, quad, out);
  ctx.putImageData(out, 0, 0);
}

export async function openCropDialog(file: Blob, { heading, adding, main }: CropOptions): Promise<CropResult> {
  const dialog = document.querySelector<HTMLDialogElement>('[data-crop-dialog]')!;
  const get = <T extends Element = HTMLElement>(name: string) => dialog.querySelector<T>(`[data-${name}]`)!;
  const widthCm = Number(dialog.dataset.width) || 0;
  const heightCm = Number(dialog.dataset.height) || 0;
  const shape = widthCm && heightCm ? widthCm / heightCm : null;

  const bitmap = await createImageBitmap(file);
  const full = draw(bitmap, Math.min(1, MAX_SOURCE / Math.max(bitmap.width, bitmap.height)));
  bitmap.close();
  const W = full.width, H = full.height;
  const smallScale = Math.min(1, 700 / Math.max(W, H));
  const small = pixels(draw(full, smallScale));

  const picture = get<HTMLCanvasElement>('picture');
  const onScreen = draw(full, Math.min(1, 1600 / Math.max(W, H)));
  picture.width = onScreen.width;
  picture.height = onScreen.height;
  picture.getContext('2d')!.drawImage(onScreen, 0, 0);

  const stage = get('stage');
  stage.style.setProperty('--ratio', String(W / H));
  const outline = get<SVGPathElement>('outline');
  const shade = get<SVGPathElement>('shade');
  const handles = [...dialog.querySelectorAll<HTMLButtonElement>('[data-corners]')];
  const match = get<HTMLInputElement>('match');
  const note = get('note');
  const error = get('error');
  const save = get<HTMLButtonElement>('save');
  const buttons = [...dialog.querySelectorAll<HTMLButtonElement>('[data-actions] button')];

  const whole = (): Quad => [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }];
  let quad = whole();
  let matchChosen = false; // until it is ticked or unticked by hand, the box follows the shape of the crop
  let queued = 0;

  const update = () => {
    const near = shape !== null && nearlyShape(quad, shape);
    if (!matchChosen) match.checked = near;
    const matching = shape !== null && match.checked;

    handles.forEach((handle) => {
      const points = handle.dataset.corners!.split('').map((i) => quad[Number(i)]);
      handle.style.left = `${(points.reduce((s, p) => s + p.x, 0) / points.length / W) * 100}%`;
      handle.style.top = `${(points.reduce((s, p) => s + p.y, 0) / points.length / H) * 100}%`;
    });
    const path = `M${quad.map((p) => `${(p.x / W) * 100} ${(p.y / H) * 100}`).join('L')}Z`;
    outline.setAttribute('d', path);
    shade.setAttribute('d', `M0 0H100V100H0Z${path}`);

    const { width, height } = quadSize(quad);
    const fits = matching || (shape !== null && sameShape(width / height, widthCm, heightCm));
    note.classList.toggle('warn', matching && !near);
    note.textContent = shape === null ? (main ? 'Add the painting\'s width and height below to use its photo in “See it in your home”.' : '')
      : matching && !near ? 'This will stretch the photo, because the area you picked is a different shape from the painting. Check the corners are on the painting\'s edges, or untick the box.'
      : !main ? ''
      : fits ? '“See it in your home” will use this photo.'
      : '“See it in your home” won\'t use this, because it isn\'t the shape of the painting. If the corners are on the edges of the whole painting, tick the box. If the photo cuts part of it off, leave it unticked.';

    cancelAnimationFrame(queued);
    queued = requestAnimationFrame(() =>
      render(small, scaled(quad, smallScale), outputSize(scaled(quad, smallScale), matching ? shape : null, PREVIEW), get<HTMLCanvasElement>('preview')));
  };

  /** Moves some corners together, stopping at the edge of the photo. Ignores moves that would fold the crop over. */
  const move = (from: Quad, corners: number[], dx: number, dy: number) => {
    const limit = (d: number, values: number[], max: number) => Math.min(Math.max(d, -Math.min(...values)), max - Math.max(...values));
    const x = limit(dx, corners.map((i) => from[i].x), W);
    const y = limit(dy, corners.map((i) => from[i].y), H);
    const next = from.map((p, i): Point => (corners.includes(i) ? { x: p.x + x, y: p.y + y } : p)) as Quad;
    if (!isUsable(next, Math.min(W, H) * 0.03)) return;
    quad = next;
    update();
  };

  const events = new AbortController();
  const on = (target: EventTarget, type: string, run: (e: any) => void) => target.addEventListener(type, run, { signal: events.signal });

  const draggable = (element: Element, corners: number[]) => {
    on(element, 'pointerdown', (down: PointerEvent) => {
      if (down.button !== 0) return;
      const from = quad;
      const box = picture.getBoundingClientRect();
      const drag = new AbortController();
      element.setPointerCapture(down.pointerId);
      element.addEventListener('pointermove', (e) => {
        const p = e as PointerEvent;
        if (p.pointerId === down.pointerId) move(from, corners, ((p.clientX - down.clientX) / box.width) * W, ((p.clientY - down.clientY) / box.height) * H);
      }, { signal: drag.signal });
      for (const end of ['pointerup', 'pointercancel']) element.addEventListener(end, () => drag.abort(), { signal: drag.signal });
    });
  };
  for (const handle of handles) {
    const corners = handle.dataset.corners!.split('').map(Number);
    draggable(handle, corners);
    on(handle, 'keydown', (e: KeyboardEvent) => {
      const [dx, dy] = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key] ?? [];
      if (dx === undefined) return;
      e.preventDefault();
      const step = (Math.max(W, H) / 400) * (e.shiftKey ? 10 : 1);
      move(quad, corners, dx * step, dy * step);
    });
  }
  draggable(outline, [0, 1, 2, 3]);

  get('heading').textContent = heading;
  get('match-row').hidden = shape === null;
  get('whole').hidden = !adding;
  get('whole-rest').hidden = !adding?.more;
  error.textContent = '';
  save.textContent = adding ? 'Use this crop' : 'Save crop';
  buttons.forEach((b) => { b.disabled = false; });
  update();

  return new Promise<CropResult>((resolve) => {
    const finish = (result: CropResult) => {
      events.abort();
      cancelAnimationFrame(queued);
      dialog.close();
      resolve(result);
    };
    on(match, 'change', () => { matchChosen = true; update(); });
    on(get('reset'), 'click', () => { quad = whole(); matchChosen = false; update(); });
    on(get('cancel'), 'click', () => finish({ kind: 'cancel' }));
    on(get('whole'), 'click', () => finish({ kind: 'whole' }));
    on(get('whole-rest'), 'click', () => finish({ kind: 'whole-rest' }));
    on(dialog, 'cancel', (e: Event) => { e.preventDefault(); if (!save.disabled) finish({ kind: 'cancel' }); });
    on(save, 'click', async () => {
      buttons.forEach((b) => { b.disabled = true; });
      save.textContent = 'Cropping…';
      await new Promise((r) => setTimeout(r, 30)); // let the button repaint first
      try {
        const size = outputSize(quad, match.checked ? shape : null);
        // Shrink first if the crop is bigger than we keep, so fine detail stays smooth.
        const by = Math.min(1, MAX_SIDE / Math.max(quadSize(quad).width, quadSize(quad).height));
        const canvas = document.createElement('canvas');
        render(pixels(by < 1 ? draw(full, by) : full), scaled(quad, by), size, canvas);
        const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.92));
        if (!blob) throw new Error('no picture');
        finish({ kind: 'crop', blob, size });
      } catch {
        error.textContent = 'That crop didn\'t work. Please try again.';
        save.textContent = adding ? 'Use this crop' : 'Save crop';
        buttons.forEach((b) => { b.disabled = false; });
      }
    });
    dialog.showModal();
  });
}
