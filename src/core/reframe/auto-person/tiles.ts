// Auto Reframe: the detector sees only 224 × 224 pixels, so in a whole 4K frame a guest's face is about 5
// pixels and is missed. Each frame is also looked at in overlapping squares (full height, side by side), each
// shrunk to 224, so faces are about twice as big; the people found in all of them are joined. Pure; tested.
import { DETECT_SIZE, type PersonBox } from './detect.js';

/** A part of the frame, in pixels. */
export interface Region { x: number; y: number; w: number; h: number }

/** The whole frame, then squares (the short side's size) overlapping along the long side: 3 for 16:9. */
export function tilesFor(w: number, h: number): Region[] {
  const side = Math.min(w, h), long = Math.max(w, h), along = w >= h;
  const out: Region[] = [{ x: 0, y: 0, w, h }];
  if (long / side < 1.2) return out;
  const n = Math.ceil((long / side) * 1.6);
  for (let i = 0; i < n; i++) {
    const at = Math.round(((long - side) * i) / (n - 1));
    out.push(along ? { x: at, y: 0, w: side, h: side } : { x: 0, y: at, w: side, h: side });
  }
  return out;
}

/** The region of an RGB picture shrunk (by averaging) so its longer side is `size`: its pixels and new size. */
export function cropShrink(rgb: Uint8Array, w: number, r: Region, size = DETECT_SIZE): { rgb: Uint8Array; w: number; h: number } {
  const k = size / Math.max(r.w, r.h), ow = Math.max(1, Math.round(r.w * k)), oh = Math.max(1, Math.round(r.h * k));
  const out = new Uint8Array(ow * oh * 3);
  for (let y = 0; y < oh; y++) {
    const y0 = r.y + Math.floor((y * r.h) / oh), y1 = Math.max(y0 + 1, r.y + Math.floor(((y + 1) * r.h) / oh));
    for (let x = 0; x < ow; x++) {
      const x0 = r.x + Math.floor((x * r.w) / ow), x1 = Math.max(x0 + 1, r.x + Math.floor(((x + 1) * r.w) / ow));
      let R = 0, G = 0, B = 0, n = 0;
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { const s = (yy * w + xx) * 3; R += rgb[s]; G += rgb[s + 1]; B += rgb[s + 2]; n++; }
      const d = (y * ow + x) * 3;
      out[d] = R / n; out[d + 1] = G / n; out[d + 2] = B / n;
    }
  }
  return { rgb: out, w: ow, h: oh };
}

/** A box found in a region (parts 0–1 of the region) → parts of the whole frame. */
export function regionToFrame(b: PersonBox, r: Region, w: number, h: number): PersonBox {
  const X = (v: number) => (r.x + v * r.w) / w, Y = (v: number) => (r.y + v * r.h) / h;
  return { x: X(b.x), y: Y(b.y), w: (b.w * r.w) / w, h: (b.h * r.h) / h, fx: X(b.fx), fy: Y(b.fy), score: b.score };
}

/** A box whose face is not where a person's face would be (a pole, a logo): left out. */
export function plausible(b: PersonBox): boolean {
  const cx = b.x + b.w / 2;
  return Math.abs(b.fx - cx) <= b.w * 0.6 && b.fy >= b.y - b.h * 0.3 && b.fy <= b.y + b.h;
}

/** Everyone found in the whole frame and its squares, once each (the surer box kept where two are the same person). */
export function joinFound(found: PersonBox[]): PersonBox[] {
  const all = found.filter(plausible).sort((a, b) => b.score - a.score);
  const kept: PersonBox[] = [];
  for (const b of all) if (kept.every((k) => !samePerson(k, b))) kept.push(b);
  return kept;
}

/** Two boxes of one person: faces close (for their size), or boxes mostly over each other. */
function samePerson(p: PersonBox, q: PersonBox): boolean {
  const size = Math.min(p.w, q.w);
  if (Math.hypot(p.fx - q.fx, (p.fy - q.fy) * 0.6) < size * 0.35) return true;
  const w = Math.max(0, Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x));
  const h = Math.max(0, Math.min(p.y + p.h, q.y + q.h) - Math.max(p.y, q.y));
  return (w * h) / Math.min(p.w * p.h, q.w * q.h || 1) > 0.6;
}
