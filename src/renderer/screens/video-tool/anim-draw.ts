// Reel edit animations on screen: a part's picture moved, scaled and turned over
// black as core/reel/anim.ts says (the export does the same with FFmpeg), and the small pictures on the Animation
// tiles.
import { stateOf, type AnimKind, type AnimState } from '../../../core/reel/anim.js';
import { textStateOf, type TextAnimKind } from '../../../core/reel/text-anim.js';
import { drawReelText } from './text-draw.js';

const isStill = (s: AnimState) => !s.dx && !s.dy && s.sx === 1 && s.sy === 1 && !s.rot && s.alpha === 1;
const spare = document.createElement('canvas');

/** Redraws `pic` (already holding the part's frame) with the animation state `s`; `clear`: see-through, not black, around. */
export function animatePicture(pic: HTMLCanvasElement, s: AnimState, clear = false): void {
  if (isStill(s)) return;
  const W = pic.width, H = pic.height, ctx = pic.getContext('2d')!;
  if (spare.width !== W || spare.height !== H) { spare.width = W; spare.height = H; }
  const sc = spare.getContext('2d')!;
  sc.clearRect(0, 0, W, H);
  sc.drawImage(pic, 0, 0);
  ctx.save();
  ctx.fillStyle = '#000';
  if (clear) ctx.clearRect(0, 0, W, H); else ctx.fillRect(0, 0, W, H);
  ctx.globalAlpha = Math.max(0, Math.min(1, s.alpha));
  ctx.translate(W / 2 + s.dx * W, H / 2 + s.dy * H);
  ctx.rotate(s.rot);
  ctx.scale(s.sx, s.sy);
  ctx.drawImage(spare, -W / 2, -H / 2);
  ctx.restore();
}

/** A sample picture: a soft two-colour card with a letter. */
function card(W: number, H: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d')!, g = x.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#3A7BD5'); g.addColorStop(1, '#45E397');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  x.fillStyle = '#FFFFFFDD'; x.font = `700 ${H * 0.45}px "Segoe UI", sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('A', W / 2, H / 2);
  return c;
}

/** The tile for a part animation: the sample card part of the way in. */
export function animTile(kind: AnimKind, W = 88, H = 56): HTMLCanvasElement {
  const c = card(W, H);
  animatePicture(c, stateOf(kind, false, 1, kind === 'fade' ? 0.45 : kind === 'shake' ? 0.08 : 0.35));
  return c;
}

/** The tile for a text animation: "Aa" part of the way in. */
export function textAnimTile(kind: TextAnimKind, W = 88, H = 56): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#2C3A47';
  ctx.fillRect(0, 0, W, H);
  const p = kind === 'typewriter' ? 0.5 : kind === 'fade' ? 0.45 : 0.6;
  drawReelText(ctx, { id: 0, text: 'Aa', font: 'Segoe UI', bold: true, size: 30, color: '#FFFFFF', style: 'plain', x: 50, y: 52, start: 0, length: 1 }, W, H, textStateOf(kind, false, p));
  return c;
}
