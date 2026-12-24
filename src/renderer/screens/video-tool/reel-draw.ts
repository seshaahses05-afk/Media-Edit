// Reel edit's drawing: added clips filled to the frame or where the box
// put them (over Reframe's fill, as the export does), transitions mixed the way the export's xfade does them, and the
// rows' layers, stickers and texts (moving as their animations say) lowest row first, the selected one marked.
// Also finds the thing under the mouse on the picture.
import { drawBlurCover } from '../../lib/perf.js';
import { clipRect, type ClipPlace } from '../../../core/reel/clip-place.js';
import { transitionAt, type ReelPart } from '../../../core/reel/reel.js';
import type { FillMode } from '../../../shared/types.js';
import { textAnimAt } from '../../../core/reel/text-anim.js';
import { layerPlace, type ReelLayer } from '../../../core/reel/reel-layer.js';
import type { RowItem, Stack } from '../../../core/reel/rows.js';
import { drawSticker } from './reel-sticker.js';
import { mixTransition } from './transition-mix.js';
import { drawReelText } from './reel-text.js';
import type { ReelSel } from './reel-timeline.js';

type Box = { x: number; y: number; w: number; h: number };

export type Media = HTMLVideoElement | HTMLImageElement;

/** A video's or photo's own picture size (0 × 0 before it has loaded). */
export function mediaSize(m: Media): { w: number; h: number } {
  return m instanceof HTMLVideoElement ? { w: m.videoWidth, h: m.videoHeight } : { w: m.naturalWidth, h: m.naturalHeight };
}

/** What of the main video to draw: all of it, only Reframe's fill (the bottom), or only its picture. */
export type MainPart = 'all' | 'fill' | 'picture';

/**
 * An added clip or photo (as the export does): filled to the frame and centred, or at its place — scaled,
 * turned, over Reframe's fill (a blurred copy of itself, a colour, or black; none for a layer, `bg` null).
 */
export function drawPlaced(ctx: CanvasRenderingContext2D, m: Media, W: number, H: number, place: ClipPlace | undefined, bg: { fill: FillMode; color: string } | null, what: MainPart = 'all'): void {
  const { w: mw, h: mh } = mediaSize(m);
  if (!mw || !mh) return;
  if (what === 'picture') ctx.clearRect(0, 0, W, H);
  if (place && bg && what !== 'picture') {
    if (bg.fill === 'blur') drawBlurCover(ctx, m, mw, mh, W, H);
    else {
      ctx.fillStyle = bg.fill === 'color' ? bg.color : '#000000';
      ctx.fillRect(0, 0, W, H);
    }
  }
  if (what === 'fill') return;
  const p = clipRect(place, mw, mh, W, H);
  ctx.save();
  ctx.translate(p.cx, p.cy);
  ctx.rotate((p.r * Math.PI) / 180);
  ctx.drawImage(m, -p.w / 2, -p.h / 2, p.w, p.h);
  ctx.restore();
}

/**
 * Transitions in the preview: the part coming in (now on `pic`) is mixed with the last picture of the part
 * going out (kept in `prev` while no transition is on), by transition-mix.ts.
 */
export class TransitionView {
  private prev = document.createElement('canvas');
  private incoming = document.createElement('canvas');

  /** `clear`: the picture has see-through around it (rows under the main video). */
  draw(pic: HTMLCanvasElement, parts: readonly ReelPart[], t: number, clear = false): void {
    const W = pic.width, H = pic.height, ctx = pic.getContext('2d')!;
    for (const c of [this.prev, this.incoming]) if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const tr = transitionAt(parts, t);
    if (!tr) { this.prev.getContext('2d')!.drawImage(pic, 0, 0); return; }
    const inc = this.incoming.getContext('2d')!;
    inc.clearRect(0, 0, W, H);
    inc.drawImage(pic, 0, 0);
    mixTransition(ctx, this.prev, this.incoming, tr.kind, tr.p, W, H, clear);
  }
}

/** A layer's picture where its place says, at its opacity; its turned box, or null before it has loaded. */
function drawLayer(ctx: CanvasRenderingContext2D, l: ReelLayer, m: Media | null, W: number, H: number, draw: boolean): { cx: number; cy: number; w: number; h: number; r: number } | null {
  const size = m ? mediaSize(m) : null;
  if (!m || !size?.w || !size.h) return null;
  const place = layerPlace(l, size.w, size.h);
  if (draw) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, l.opacity / 100));
    drawPlaced(ctx, m, W, H, place, null);
    ctx.restore();
  }
  return clipRect(place, size.w, size.h, W, H);
}

/** Is (px, py) inside a box of centre cx / cy turned by r degrees? */
const inTurned = (b: { cx: number; cy: number; w: number; h: number; r: number }, px: number, py: number) => {
  const a = (-b.r * Math.PI) / 180, dx = px - b.cx, dy = py - b.cy;
  const x = dx * Math.cos(a) - dy * Math.sin(a), y = dx * Math.sin(a) + dy * Math.cos(a);
  return Math.abs(x) <= b.w / 2 && Math.abs(y) <= b.h / 2;
};

/** One row item's box (drawn on `ctx` when `draw`). */
function itemBox(ctx: CanvasRenderingContext2D, s: Stack, it: RowItem, t: number, W: number, H: number, media: (l: ReelLayer) => Media | null, draw: boolean):
  { cx: number; cy: number; w: number; h: number; r: number } | null {
  const turned = (b: Box) => ({ cx: b.x + b.w / 2, cy: b.y + b.h / 2, w: b.w, h: b.h, r: 0 });
  if (it.kind === 'layer') { const l = s.layers.find((x) => x.id === it.id); return l ? drawLayer(ctx, l, media(l), W, H, draw) : null; }
  const target = draw ? ctx : document.createElement('canvas').getContext('2d')!;
  if (it.kind === 'sticker') { const k = s.stickers.find((x) => x.id === it.id); return k ? turned(drawSticker(target, k, W, H)) : null; }
  const x = s.texts.find((y) => y.id === it.id);
  return x ? turned(drawReelText(target, x, W, H, draw ? textAnimAt(x, t) : undefined)) : null;
}

/** The rows' things (`list`, lowest row first) on a see-through canvas; the selected one gets a green box. */
export function drawRows(canvas: HTMLCanvasElement, s: Stack, list: readonly RowItem[], t: number, sel: ReelSel, media: (l: ReelLayer) => Media | null): void {
  const ctx = canvas.getContext('2d')!, W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  for (const it of list) {
    const b = itemBox(ctx, s, it, t, W, H, media, true);
    if (!b || sel?.kind !== it.kind || sel.id !== it.id || it.kind === 'layer') continue;
    ctx.strokeStyle = '#45E397'; ctx.lineWidth = 2; ctx.strokeRect(b.cx - b.w / 2, b.cy - b.h / 2, b.w, b.h);
  }
}

/** The thing of `list` (lowest row first) under the mouse, the top one first; null when none. */
export function rowItemAt(canvas: HTMLCanvasElement, s: Stack, list: readonly RowItem[], t: number, clientX: number, clientY: number, media: (l: ReelLayer) => Media | null): RowItem | null {
  const r = canvas.getBoundingClientRect(), k = canvas.width / Math.max(1, r.width);
  const px = (clientX - r.left) * k, py = (clientY - r.top) * k;
  const ctx = document.createElement('canvas').getContext('2d')!;
  return [...list].reverse().find((it) => { const b = itemBox(ctx, s, it, t, canvas.width, canvas.height, media, false); return !!b && inTurned(b, px, py); }) ?? null;
}
