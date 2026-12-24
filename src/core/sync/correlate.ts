// Audio auto-sync: finds how far one camera's sound is shifted against another's.
// Own code, no FFT library: a cross-correlation of the loudness "onsets",
// first on a coarse copy (fast search over the whole range), then at full detail
// around the best coarse match.

export interface SyncResult {
  /**
   * Seconds to add to the other camera's start position so its sound lines up
   * with the reference (shared time = start position + local time).
   */
  offsetSec: number;
  /** 0 … 1: how sure we are (shown as "98% sure"). */
  confidence: number;
}

export interface SyncOptions {
  /** Largest shift to try, in seconds. */
  maxLagSec?: number;
  /** How much of the recordings to compare, in seconds. */
  windowSec?: number;
}

const COARSE_RATE = 20;
const CANDIDATES = 8;

/** Rises in loudness: makes claps and word starts stand out, ignores steady hum. */
export function onsets(env: Float32Array): Float32Array {
  const out = new Float32Array(env.length);
  for (let i = 1; i < env.length; i++) out[i] = Math.max(0, env[i] - env[i - 1]);
  // Zero-mean so silence does not count as a match.
  let mean = 0;
  for (let i = 0; i < out.length; i++) mean += out[i];
  mean /= Math.max(1, out.length);
  for (let i = 0; i < out.length; i++) out[i] -= mean;
  return out;
}

/** Keeps the loudest value of each block of `factor` samples. */
export function decimate(env: Float32Array, factor: number): Float32Array {
  const n = Math.floor(env.length / factor);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let m = 0;
    for (let j = i * factor; j < (i + 1) * factor; j++) if (env[j] > m) m = env[j];
    out[i] = m;
  }
  return out;
}

/** score[k - kFrom] compares a[i] with b[i + k]. */
function correlate(a: Float32Array, b: Float32Array, kFrom: number, kTo: number): Float64Array {
  const score = new Float64Array(kTo - kFrom + 1);
  for (let k = kFrom; k <= kTo; k++) {
    const aFrom = Math.max(0, -k);
    const len = Math.min(a.length - aFrom, b.length - (aFrom + k));
    let s = 0;
    for (let i = 0; i < len; i++) s += a[aFrom + i] * b[aFrom + k + i];
    score[k - kFrom] = s;
  }
  return score;
}

/** Indexes of the `n` highest local peaks, at least `gap` apart. */
function topPeaks(x: Float64Array, n: number, gap: number): number[] {
  const order = [...x.keys()].sort((i, j) => x[j] - x[i]);
  const out: number[] = [];
  for (const i of order) {
    if (out.length >= n) break;
    if (out.every((o) => Math.abs(o - i) > gap)) out.push(i);
  }
  return out;
}

function argmax(x: Float64Array): number {
  let best = 0;
  for (let i = 1; i < x.length; i++) if (x[i] > x[best]) best = i;
  return best;
}

function energy(x: Float32Array): number {
  let s = 0;
  for (let i = 0; i < x.length; i++) s += x[i] * x[i];
  return s;
}

export function findOffset(ref: Float32Array, other: Float32Array, rate: number, opts: SyncOptions = {}): SyncResult {
  const maxLagSec = opts.maxLagSec ?? 120;
  const windowSec = opts.windowSec ?? 600;
  const span = Math.round((windowSec + maxLagSec) * rate);
  const refPart = ref.subarray(0, Math.min(ref.length, span));
  const otherPart = other.subarray(0, Math.min(other.length, span));

  // 1. Coarse search over the whole range. Rhythmic sound (music, steady speech) can make a
  //    wrong shift look good at coarse detail, so keep several candidates.
  const factor = Math.max(1, Math.round(rate / COARSE_RATE));
  const crate = rate / factor;
  const ca = onsets(decimate(refPart, factor));
  const cb = onsets(decimate(otherPart, factor));
  const cLag = Math.round(maxLagSec * crate);
  const cScore = correlate(ca, cb, -cLag, cLag);
  const candidates = topPeaks(cScore, CANDIDATES, Math.round(crate * 0.25));

  // 2. Check every candidate at full detail; the best fine match wins.
  const a = onsets(refPart);
  const b = onsets(otherPart);
  const norm = Math.sqrt(energy(a) * energy(b)) || 1;
  const fine = candidates.map((ci) => {
    const centre = (ci - cLag) * factor;
    const from = centre - 2 * factor;
    const score = correlate(a, b, from, centre + 2 * factor);
    const best = argmax(score);
    return { from, score, best, value: score[best] };
  }).sort((x, y) => y.value - x.value);
  const win = fine[0];
  const runnerUp = fine.find((f) => Math.abs(f.from + f.best - (win.from + win.best)) > rate * 0.25)?.value ?? 0;
  const distinct = win.value > 0 ? 1 - Math.max(0, runnerUp) / win.value : 0;
  const peak = win.value / norm;

  // Sub-sample refinement (parabola through the peak and its neighbours).
  let frac = 0;
  const fScore = win.score, fBest = win.best;
  if (fBest > 0 && fBest < fScore.length - 1) {
    const l = fScore[fBest - 1], c = fScore[fBest], r = fScore[fBest + 1];
    const d = l - 2 * c + r;
    if (d < 0) frac = (0.5 * (l - r)) / d;
  }
  const k = win.from + fBest + frac;
  const confidence = Math.max(0, Math.min(1, 0.5 * Math.min(1, peak * 3) + 0.5 * distinct));
  // a[i] matches b[i + k]: the other camera hears the moment k samples later in its own file.
  return { offsetSec: -k / rate, confidence };
}
