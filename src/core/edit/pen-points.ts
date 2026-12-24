// Pen points: a clip's volume (sound clips) or opacity (video and photo clips) set
// at points, with straight changes between them — fades up and down anywhere. A point is at a place in the clip's
// file (so it stays with the picture or sound when the clip is trimmed or slipped) and holds the value in % (volume
// 0–200, opacity 0–100); with points the clip's own value is not used. Pure; tested.

import { pieceTree } from './expr-tree.js';

export interface PenPt { t: number; v: number }

/** The value at file time `t`: the points' line (flat before the first and after the last), or `base` with none. */
export function valueAt(pts: readonly PenPt[] | undefined, t: number, base: number): number {
  if (!pts?.length) return base;
  if (t <= pts[0].t) return pts[0].v;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if (t < b.t) return b.t - a.t > 1e-9 ? a.v + ((b.v - a.v) * (t - a.t)) / (b.t - a.t) : b.v;
  }
  return pts[pts.length - 1].v;
}

const sorted = (pts: PenPt[]) => pts.sort((a, b) => a.t - b.t);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** A point added at file time `t` with value `v` (kept within 0 … `max`); returns the list and the new point's index. */
export function addPt(pts: readonly PenPt[] | undefined, t: number, v: number, max: number): { pts: PenPt[]; index: number } {
  const p = { t, v: clamp(v, 0, max) };
  const list = sorted([...(pts ?? []), p]);
  return { pts: list, index: list.indexOf(p) };
}

/** Point `i` moved to file time `t` and value `v`: it stays between its neighbours. */
export function movePt(pts: readonly PenPt[], i: number, t: number, v: number, max: number): PenPt[] {
  const lo = i > 0 ? pts[i - 1].t + 0.01 : -Infinity, hi = i < pts.length - 1 ? pts[i + 1].t - 0.01 : Infinity;
  return pts.map((p, k) => (k === i ? { t: clamp(t, lo, hi), v: clamp(v, 0, max) } : p));
}

export const removePt = (pts: readonly PenPt[], i: number): PenPt[] => pts.filter((_p, k) => k !== i);

const n = (x: number) => String(Math.round(x * 1e6) / 1e6);

/**
 * An FFmpeg expression for the line, of the time expression `x` (file time), scaled by `k` (e.g. % → a factor):
 * nested if()s, one straight piece per pair of points.
 */
export function rampExpr(pts: readonly PenPt[], x: string, k = 1): string {
  if (!pts.length) return '1';
  // Flat before the first point, a straight piece between each pair, flat after the last — as a balanced tree, not one
  // if() per point (FFmpeg rejects nesting deeper than about 100; audit fix, 16 Nov 2026).
  const between = pts.slice(0, -1).map((a, i) => {
    const b = pts[i + 1], dt = Math.max(1e-6, b.t - a.t);
    return `${n(a.v * k)}+${n((b.v - a.v) * k)}*(${x}-${n(a.t)})/${n(dt)}`;
  });
  return pieceTree(x, pts.map((p) => n(p.t)), [n(pts[0].v * k), ...between, n(pts[pts.length - 1].v * k)]);
}

/** Saved points read back (at most 200, in order, values within 0 … `max`); undefined when none. */
export function ptsFromSaved(raw: unknown, max: number): PenPt[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const fin = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
  const list = raw.slice(0, 200).filter((p) => p && fin(p.t) && fin(p.v)).map((p) => ({ t: Math.max(0, p.t as number), v: clamp(p.v as number, 0, max) }));
  return list.length ? sorted(list) : undefined;
}
