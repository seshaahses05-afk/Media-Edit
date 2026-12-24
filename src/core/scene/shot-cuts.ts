// Scene detect: finds the camera cuts inside a long clip — where one shot jumps to the next — from small frames, our
// own frame-difference code (no library, no FFmpeg scene filter). Each frame is compared with the one before: the
// picture difference after lining them up a little (so a pan or a shake is not a cut) and the change in the spread of
// colours. A cut is one sharp jump standing well above what the clip does just before AND just after it, so fast
// action, which changes a lot on every frame, is not a cut, and shots a few frames long are still found. A camera
// flash (a bright frame or two, then the same picture again) is not a cut. Fades and dissolves are slow changes and
// are not found. Pure; tested.

/** A small frame: `data` is grey (one byte a pixel) or colour (three). */
export interface GrayFrame { w: number; h: number; data: Uint8Array }

export const SHOT_RULES = {
  /** Shortest shot: this many frames, and at least this long (s). Closer cuts keep the stronger. */
  minFrames: 3, minSeconds: 0.05,
  /** Lowest jump that can be a cut (0–2: picture difference + colour-spread change). */
  minScore: 0.1,
  /** …and this many times the clip's level just before or just after it (whichever is higher), plus `over`. */
  times: 2, over: 0.04,
  /** How far before and after the level is taken (s; at least `levelFrames`), and which of the sorted values it is. */
  levelSeconds: 0.5, levelFrames: 6, levelAt: 0.7,
  /** How long after a jump a flash can end (s; at least 2 frames): back to the picture before means no cut. */
  flashSeconds: 0.08, flashBack: 0.35,
  /** Line-up search, in pixels each way. */
  shift: 2,
};

const BINS = 32;
const channelsOf = (f: GrayFrame) => Math.max(1, Math.round(f.data.length / (f.w * f.h || 1)));

function histogram(f: GrayFrame): Float32Array {
  const ch = channelsOf(f), hst = new Float32Array(BINS * ch), n = f.data.length;
  for (let i = 0; i < n; i++) hst[(i % ch) * BINS + (f.data[i] >> 3)]++;
  const each = n / ch || 1;
  for (let i = 0; i < hst.length; i++) hst[i] /= each;
  return hst;
}

/** Colour-spread change, 0–1 (half the summed difference of the histograms, averaged over the colours). */
function histDiff(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) return 1;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
  return s / 2 / (a.length / BINS);
}

function diffAt(a: GrayFrame, b: GrayFrame, ch: number, dx: number, dy: number, shift: number): number {
  let sum = 0, n = 0;
  const row = a.w * ch;
  for (let y = shift; y < a.h - shift; y++) {
    const ra = y * row, rb = (y + dy) * row + dx * ch;
    for (let x = shift * ch; x < (a.w - shift) * ch; x++) { sum += Math.abs(a.data[ra + x] - b.data[rb + x]); n++; }
  }
  return n ? sum / n : Infinity;
}

/** Picture difference, 0–1: the mean of |a − b| at the best small shift (so a pan or shake is not counted). */
export function alignedDiff(a: GrayFrame, b: GrayFrame, shift = SHOT_RULES.shift): number {
  if (a.w !== b.w || a.h !== b.h || a.data.length !== b.data.length) return 1;
  const ch = channelsOf(a);
  let best = Infinity;
  for (let dy = -shift; dy <= shift; dy++) for (let dx = -shift; dx <= shift; dx++) best = Math.min(best, diffAt(a, b, ch, dx, dy, shift));
  return best === Infinity ? 1 : best / 255;
}

interface Seen { f: GrayFrame; hist: Float32Array }

/**
 * Fed one frame at a time (`fps` frames a second, from the start); `finish()` gives the seconds where each new shot
 * starts. Works for clips of any length: only a few frames are kept, and one number for each frame.
 */
export class ShotFinder {
  private prev: Seen | null = null;
  /** Jumps waiting for the frames after them (flash check). */
  private pending: Array<{ i: number; score: number; before: Seen }> = [];
  /** Each frame's jump from the one before. */
  private scores: number[] = [];
  private jumps: Array<{ i: number; score: number }> = [];
  private readonly flashLook: number;
  count = 0;

  constructor(private readonly fps: number) {
    this.flashLook = Math.max(2, Math.round(fps * SHOT_RULES.flashSeconds));
  }

  push(f: GrayFrame): void {
    const R = SHOT_RULES, seen: Seen = { f, hist: histogram(f) }, i = this.count++, prev = this.prev;
    // Jumps waiting: a frame like the one before the jump means it was a flash (and the jump back is no cut either).
    // Every jump inside the flash goes with it.
    const flash = this.pending.find((p) => alignedDiff(p.before.f, f) < p.score * R.flashBack && histDiff(p.before.hist, seen.hist) < Math.max(0.05, p.score * R.flashBack));
    const flashEnded = !!flash;
    this.pending = this.pending.filter((p) => {
      if (flash && p.i >= flash.i) { this.scores[p.i] = 0; return false; }
      if (i - p.i >= this.flashLook) { this.jumps.push({ i: p.i, score: p.score }); return false; }
      return true;
    });
    let score = 0;
    if (prev && !flashEnded && prev.f.data.length === f.data.length) {
      const hd = histDiff(prev.hist, seen.hist), still = diffAt(prev.f, f, channelsOf(f), 0, 0, R.shift) / 255;
      // The line-up search only for frames that could be a cut: it is the slow part.
      score = hd + (still + hd < R.minScore ? still : alignedDiff(prev.f, f));
      if (score >= R.minScore) this.pending.push({ i, score, before: prev });
    }
    this.scores[i] = score;
    this.prev = seen;
  }

  /** The clip's level over frames [a, b). */
  private level(a: number, b: number): number {
    const v = this.scores.slice(Math.max(0, a), Math.max(0, Math.min(this.scores.length, b)));
    if (!v.length) return 0;
    v.sort((x, y) => x - y);
    return v[Math.min(v.length - 1, Math.floor(v.length * SHOT_RULES.levelAt))];
  }

  /** Call after the last frame: jumps still waiting count too (no frames left to show a flash). */
  finish(): number[] {
    const R = SHOT_RULES;
    for (const p of this.pending) this.jumps.push({ i: p.i, score: p.score });
    this.pending = [];
    const span = Math.max(R.levelFrames, Math.round(this.fps * R.levelSeconds)), gap = Math.max(R.minFrames, Math.ceil(this.fps * R.minSeconds));
    const found: Array<{ i: number; score: number }> = [];
    for (const j of this.jumps.sort((a, b) => a.i - b.i)) {
      const usual = Math.max(this.level(j.i - span, j.i), this.level(j.i + 1, j.i + 1 + span));
      if (j.score < usual * R.times + R.over) continue;
      if (j.i < gap || this.count - j.i < gap) continue;
      const last = found[found.length - 1];
      if (last && j.i - last.i < gap) { if (j.score > last.score) found[found.length - 1] = j; continue; }
      found.push(j);
    }
    return found.map((x) => x.i / this.fps);
  }
}

/** Shots between the cuts, inside 0…duration: [{from, to}]. */
export function shotsOf(cuts: readonly number[], duration: number): Array<{ from: number; to: number }> {
  const edges = [0, ...cuts.filter((c) => c > 0 && c < duration), duration];
  const out: Array<{ from: number; to: number }> = [];
  for (let k = 0; k < edges.length - 1; k++) if (edges[k + 1] > edges[k]) out.push({ from: edges[k], to: edges[k + 1] });
  return out;
}

/** The next (dir 1) or previous (dir −1) shot start from time t; null when there is none. */
export function nextShot(cuts: readonly number[], t: number, dir: 1 | -1, eps = 0.02): number | null {
  const starts = [0, ...cuts];
  if (dir > 0) { const n = starts.find((c) => c > t + eps); return n ?? null; }
  const before = starts.filter((c) => c < t - eps);
  return before.length ? before[before.length - 1] : null;
}
