// Reframe maths (VIDEO_TAB_SPEC §6), shared by the preview in the window and the FFmpeg
// filter that makes the file, so both move the frame in exactly the same way. Pure functions.

/**
 * A ◆ keyframe: time in the source (seconds), position left → right `x` and top → bottom `y` (0–100), and zoom
 * `z` (100 = the picture just fills the frame for Crop, or just fits for Fit; 20–400). Older keyframes have
 * only `x`; for them `y` is the same as `x` (the old single position moved along whichever side was cropped) and
 * the zoom is 100.
 */
import { pieceTree } from './expr-tree.js';

export interface ReframeKey { t: number; x: number; y?: number; z?: number }

/** Where the picture is placed in the output frame: position (0–100), zoom (%) and rotation (degrees). */
export interface FramePose { x: number; y: number; z: number; r: number }

/** 20 %: smaller than the frame, leaving a gap the Fill choice fills. */
export const ZOOM_MIN = 20;
export const ZOOM_MAX = 400;

export function keyPose(k: ReframeKey): FramePose {
  return { x: k.x, y: k.y ?? k.x, z: k.z ?? 100, r: 0 };
}

export function clampPose(p: FramePose): FramePose {
  const c = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));
  return { x: c(p.x, 0, 100), y: c(p.y, 0, 100), z: c(p.z, ZOOM_MIN, ZOOM_MAX), r: c(p.r ?? 0, -180, 180) };
}

/**
 * The picture in an output frame W × H: its scale from source pixels, size and top-left corner. Crop covers
 * the frame, Fit fits inside it; the zoom enlarges that; x / y slide the picture from one side to the other.
 */
export function placePicture(vw: number, vh: number, W: number, H: number, fit: boolean, p: Pick<FramePose, 'x' | 'y' | 'z'>): { s: number; w: number; h: number; left: number; top: number } {
  const base = fit ? Math.min(W / vw, H / vh) : Math.max(W / vw, H / vh);
  const s = base * (p.z / 100);
  const w = vw * s, h = vh * s;
  return { s, w, h, left: (W - w) * (p.x / 100), top: (H - h) * (p.y / 100) };
}

/** The x / y (0–100) that put the picture's top-left at `left` / `top`; unchanged where it cannot move that way. */
export function poseForPlace(vw: number, vh: number, W: number, H: number, fit: boolean, z: number, left: number, top: number, prev: FramePose): FramePose {
  const { w, h } = placePicture(vw, vh, W, H, fit, { x: 0, y: 0, z });
  const x = Math.abs(W - w) > 0.5 ? (left / (W - w)) * 100 : prev.x;
  const y = Math.abs(H - h) > 0.5 ? (top / (H - h)) * 100 : prev.y;
  return clampPose({ x, y, z, r: prev.r });
}

/** Size of the crop window, in source pixels, for an output shape. Even numbers, as encoders need. */
export function cropSize(srcW: number, srcH: number, outW: number, outH: number): { w: number; h: number; axis: 'x' | 'y' } {
  const even = (n: number) => Math.max(2, Math.floor(n / 2) * 2);
  const want = outW / outH;
  if (srcW / srcH > want) return { w: even(srcH * want), h: even(srcH), axis: 'x' };
  return { w: even(srcW), h: even(srcW / want), axis: 'y' };
}

/**
 * Easing between two keyframes. `smooth` 0 = straight line (Quick), 100 = eases in and out
 * fully (Very smooth); in between is a blend of the two.
 */
export function ease(u: number, smooth: number): number {
  const v = Math.min(1, Math.max(0, u));
  const s = Math.min(1, Math.max(0, smooth / 100));
  const soft = v * v * v * (v * (v * 6 - 15) + 10);
  return v + (soft - v) * s;
}

/** Position, up/down and zoom at source time `t` (each eased between keyframes like the position). */
export function poseAt(t: number, keys: ReframeKey[], smooth: number, fallback: FramePose): FramePose {
  const k = sortedKeys(keys);
  if (!k.length) return fallback;
  const field = (f: keyof FramePose) => positionAt(t, k.map((key) => ({ t: key.t, x: keyPose(key)[f] })), smooth, fallback[f]);
  return { x: field('x'), y: field('y'), z: field('z'), r: fallback.r };
}

export function sortedKeys(keys: ReframeKey[]): ReframeKey[] {
  return keys.filter((k) => Number.isFinite(k.t) && Number.isFinite(k.x)).slice().sort((a, b) => a.t - b.t);
}

/** Frame position (0–100) at source time `t`. Without keyframes the frame stays at `fallback`. */
export function positionAt(t: number, keys: ReframeKey[], smooth: number, fallback: number): number {
  const k = sortedKeys(keys);
  if (!k.length) return fallback;
  if (t <= k[0].t) return k[0].x;
  for (let i = 0; i < k.length - 1; i++) {
    const a = k[i], b = k[i + 1];
    if (t < b.t) return b.t > a.t ? a.x + (b.x - a.x) * ease((t - a.t) / (b.t - a.t), smooth) : b.x;
  }
  return k[k.length - 1].x;
}

const num = (n: number) => String(Math.round(n * 1e6) / 1e6);

/**
 * The same movement as an FFmpeg expression of `t` (output time, which starts at 0 at `offset`
 * seconds into the source), returning 0–1. Used as the crop filter's x / y position.
 */
export function positionExpr(keys: ReframeKey[], smooth: number, offset: number, fallback: number, field: keyof FramePose = 'x'): string {
  return valueExpr(sortedKeys(keys).map((x) => ({ t: x.t, v: keyPose(x)[field] })), smooth, offset, fallback, 100);
}

/**
 * Any keyframed value as an FFmpeg expression of output time `t` (0 at `offset` seconds into the source),
 * divided by `divisor` (100 for positions and zoom in %, 1 for degrees).
 */
export function valueExpr(points: Array<{ t: number; v: number }>, smooth: number, offset: number, fallback: number, divisor: number): string {
  const all = points.slice().sort((a, b) => a.t - b.t).map((p) => ({ t: p.t - offset, x: p.v / divisor }));
  if (!all.length) return num(fallback / divisor);
  // Keys that end before this part starts (t < 0) are never reached: keep only the last of them.
  let from = 0;
  while (from < all.length - 1 && all[from + 1].t <= 0) from++;
  const k = all.slice(from);
  if (k.length === 1) return num(k[0].x);
  const s = Math.min(1, Math.max(0, smooth / 100));
  const seg = (a: { t: number; x: number }, b: { t: number; x: number }) => {
    if (b.t <= a.t || a.x === b.x) return num(b.x);
    const u = `clip((t-${num(a.t)})/${num(b.t - a.t)},0,1)`;
    const e = s === 0 ? u : `(${u}+(${u}*${u}*${u}*(${u}*(${u}*6-15)+10)-${u})*${num(s)})`;
    return `(${num(a.x)}+${num(b.x - a.x)}*${e})`;
  };
  // Before the first key: its position; between keys: the eased move; after the last: its position. As a balanced
  // tree, not one if() per key (FFmpeg rejects nesting deeper than about 100).
  const bounds = k.map((p) => num(p.t));
  const pieces = [num(k[0].x), ...k.slice(0, -1).map((a, i) => seg(a, k[i + 1])), num(k[k.length - 1].x)];
  return pieceTree('t', bounds, pieces);
}
