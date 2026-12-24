// Accurate shake: FFmpeg's own stabilisation analyser (vidstabdetect) follows dozens of
// small patches in every frame. Each frame's camera move is the move most patches agree on (weighted by how sure each
// is) — the background, not a guest walking past. Shake is what is left after the smooth camera path (a one-second
// average), and only when it goes back and forth: a pan, a gimbal walk or someone crossing the picture one way is not
// shake. Scores are per frame, as a share of the picture's width at 25 frames a second. Pure; tested.
import { runs } from './analyser.js';

/** The width FFmpeg scales the picture to before following the patches. */
export const VS_WIDTH = 640;
/** Shaky at Normal: the shake score above this; Strict and Relaxed in smooth.ts. */
export const VS_SHAKE = 0.006;
/** Direction changes per second that make it a shake (fewer: a move one way). */
const TURNS = 4;
/** Fewer patches than this: the frame cannot be judged (dark, flat, a cut to black). */
const MIN_PATCHES = 3;

export interface Patch { dx: number; dy: number; contrast: number }

/** The patches of each frame from vidstabdetect's text file (`fileformat=ascii`). */
export function parseTrf(text: string): Patch[][] {
  const frames: Patch[][] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith('Frame ')) continue;
    const list: Patch[] = [];
    for (const m of line.matchAll(/\(LM (-?\d+) (-?\d+) -?\d+ -?\d+ \d+ ([\d.]+) [\d.]+\)/g)) list.push({ dx: +m[1], dy: +m[2], contrast: +m[3] });
    frames.push(list);
  }
  return frames;
}

/** Each frame's camera move (share of the width), or null when too few patches were found. */
export function cameraMoves(frames: Patch[][], width = VS_WIDTH): Array<{ dx: number; dy: number } | null> {
  return frames.map((ps) => {
    if (ps.length < MIN_PATCHES) return null;
    let best = { w: -1, dx: 0, dy: 0 };
    for (const c of ps) {
      let w = 0, sx = 0, sy = 0;
      for (const p of ps) if (Math.abs(p.dx - c.dx) <= 1 && Math.abs(p.dy - c.dy) <= 1) { w += p.contrast; sx += p.dx * p.contrast; sy += p.dy * p.contrast; }
      if (w > best.w) best = { w, dx: w ? sx / w : c.dx, dy: w ? sy / w : c.dy };
    }
    return { dx: best.dx / width, dy: best.dy / width };
  });
}

/** Each frame's shake score (see the top), −1 where it cannot be judged. `fps`: the video's frames per second. */
export function shakeScores(moves: Array<{ dx: number; dy: number } | null>, fps: number, width = VS_WIDTH): number[] {
  const n = moves.length, half = Math.max(2, Math.round((fps || 25) / 2)), per = (fps || 25) / 25;
  const avg = (k: 'dx' | 'dy', i: number) => {
    let s = 0, c = 0;
    for (let j = Math.max(0, i - half); j <= Math.min(n - 1, i + half); j++) { const m = moves[j]; if (m) { s += m[k]; c++; } }
    return c ? s / c : 0;
  };
  const rx = moves.map((m, i) => (m ? m.dx - avg('dx', i) : 0)), ry = moves.map((m, i) => (m ? m.dy - avg('dy', i) : 0));
  const jit = moves.map((m, i) => (m ? Math.hypot(rx[i], ry[i]) * per : -1));
  const still = 0.5 / width;
  const turns = (arr: number[], i: number) => {
    let t = 0, last = 0;
    for (let j = Math.max(0, i - half); j <= Math.min(n - 1, i + half); j++) {
      const v = Math.abs(arr[j]) < still ? 0 : Math.sign(arr[j]);
      if (v && last && v !== last) t++;
      if (v) last = v;
    }
    return t;
  };
  const score = jit.map((_v, i) => {
    let s = 0, c = 0;
    for (let j = Math.max(0, i - half); j <= Math.min(n - 1, i + half); j++) if (jit[j] >= 0) { s += jit[j]; c++; }
    if (c < half) return -1;
    return (s / c) * Math.min(1, Math.max(turns(rx, i), turns(ry, i)) / TURNS);
  });
  return fillGaps(score, 2 * half);
}

/**
 * A moment no patch could be followed in (a swing so hard the picture smears) takes the highest score within `reach`
 * frames (a second) before and after it: between shaky moments it is shaky; a fast smooth pan, smooth on both sides, stays
 * smooth; a long stretch with nothing to follow (dark, flat) stays not judged.
 */
export function fillGaps(score: number[], reach: number): number[] {
  return score.map((v, i) => {
    if (v >= 0) return v;
    let before = -1, after = -1;
    for (let j = i - 1; j >= Math.max(0, i - reach); j--) if (score[j] >= 0) { before = Math.max(before, score[j]); }
    for (let j = i + 1; j <= Math.min(score.length - 1, i + reach); j++) if (score[j] >= 0) { after = Math.max(after, score[j]); }
    return before >= 0 && after >= 0 ? Math.max(before, after) : -1;
  });
}

/** The kept curve (CullScan.shake): the highest of each half second, ×10 000, rounded; −1 when none judged. */
export function curveOf(scores: number[], fps: number, step = 0.5): number[] {
  // Each slot by the clock (25 fps: half a second is 12.5 frames — rounding it would drift over a long clip).
  const per = (fps || 25) * step, out: number[] = [];
  for (let k = 0; Math.round(k * per) < scores.length; k++) {
    const part = scores.slice(Math.round(k * per), Math.max(Math.round(k * per) + 1, Math.round((k + 1) * per)));
    const v = Math.max(-1, ...part);
    out.push(v < 0 ? -1 : Math.round(v * 10000));
  }
  return out;
}

/** The Shaky parts at Normal, from the per-frame scores (joined and shortest as the check's other problems). */
export function shakyParts(scores: number[], fps: number, limit = VS_SHAKE): Array<{ from: number; to: number }> {
  return runs(scores.map((v) => v > limit), 0.5, 1.5, 1 / (fps || 25));
}
