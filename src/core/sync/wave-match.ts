// Auto sync by the sound waves themselves. The loudness matching (correlate.ts) can lock on a wrong place in a podcast,
// where each mic is
// loudest when its own person talks. Here the waves are compared with a phase correlation (GCC-PHAT: every frequency
// counts the same, so the voices heard faintly on the other mic line up too): first over the whole files to find the
// best few places (a sound that repeats, like music, has several), then each on short stretches at the full rate; the
// place they confirm best wins, exact to 1/4000 s, and the parts must agree. Own code (fft.ts); pure.
import { fft, pow2 } from './fft.js';

/** Where the other file's sound lines up: other(u) = ref(u + offsetSec). */
export interface WaveMatch {
  offsetSec: number;
  /** 0–1: how sure (how clear the match is, and how many checked stretches agree). */
  sure: number;
  /** Stretches checked and how many agree with the place found (within 20 ms). */
  checked: number;
  agree: number;
}

export type WaveResult = WaveMatch | { error: 'no-match' | 'mixed' | 'too-short' };

/**
 * Phase correlation of x and y: c[k] is how well y(u) matches x(u + k) (k below 0 at the end, wrapped round). Both are
 * taken in one FFT (x real, y imaginary), then split.
 */
export function gccPhat(x: ArrayLike<number>, y: ArrayLike<number>): Float64Array {
  const n = pow2(x.length + y.length), re = new Float64Array(n), im = new Float64Array(n);
  const mx = mean(x), my = mean(y);
  for (let i = 0; i < x.length; i++) re[i] = x[i] - mx;
  for (let i = 0; i < y.length; i++) im[i] = y[i] - my;
  fft(re, im);
  for (let k = 0; k <= n >> 1; k++) {
    const j = (n - k) % n, a = re[k], b = im[k], c = re[j], d = im[j];
    const xr = (a + c) / 2, xi = (b - d) / 2, yr = (b + d) / 2, yi = -(a - c) / 2;
    let gr = xr * yr + xi * yi, gi = xi * yr - xr * yi;
    const m = Math.hypot(gr, gi) + 1e-12;
    gr /= m; gi /= m;
    re[k] = gr; im[k] = gi;
    if (j !== k) { re[j] = gr; im[j] = -gi; }
  }
  fft(re, im, true);
  return re;
}

function mean(a: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i];
  return a.length ? s / a.length : 0;
}

/** Averages of `f` samples (a lower rate). */
export function decimate(a: ArrayLike<number>, f: number): Float32Array {
  const n = Math.floor(a.length / f), out = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let j = 0; j < f; j++) s += a[i * f + j]; out[i] = s / f; }
  return out;
}

/** The best lag between `lo` and `hi` (samples) in c, a fraction of a sample exact, and how clear it is. */
function peak(c: Float64Array, lo: number, hi: number): { lag: number; clear: number } {
  const n = c.length, at = (k: number) => c[((k % n) + n) % n];
  let best = lo, top = -Infinity;
  for (let k = lo; k <= hi; k++) { const v = at(k); if (v > top) { top = v; best = k; } }
  // How clear: the peak against the usual size of the rest (a median of a sample of the values).
  const span = hi - lo + 1, every = Math.max(1, Math.floor(span / 20000)), vals: number[] = [];
  for (let k = lo; k <= hi; k += every) vals.push(Math.abs(at(k)));
  vals.sort((a, b) => a - b);
  const med = vals[vals.length >> 1] || 1e-12;
  const l = at(best - 1), r = at(best + 1), den = l - 2 * top + r;
  const frac = Math.abs(den) > 1e-12 ? Math.max(-0.5, Math.min(0.5, (0.5 * (l - r)) / den)) : 0;
  return { lag: best + frac, clear: top / med };
}

/** The rate files are read at for Auto sync (samples a second): 1/4000 s exact. */
export const SYNC_RATE = 4000;
/** The first search uses the full rate when the files are short enough (about 17 minutes together), else less. */
const MAX_FIRST = 1 << 22;
const WINDOW_S = 15;
const NEAR_S = 0.3;
/** Checked stretches within this of each other agree (two devices drift a little: under a frame). */
const AGREE_S = 0.05;
/** A peak this many times the usual value is a real match (chance gives about 4–6). */
const CLEAR = 9;
/** Places tried: the best few of the first search (a sound that repeats, like music, has several). */
const CANDIDATES = 5;
/** The files must share at least this long (s) for a place to count. */
const MIN_SHARED_S = 5;

/** The best few peaks between lo and hi (samples), at least `apart` from each other, best first. */
function peaks(c: Float64Array, lo: number, hi: number, apart: number, count: number): number[] {
  const n = c.length, at = (k: number) => c[((k % n) + n) % n], out: number[] = [];
  const order: number[] = [];
  for (let k = lo + 1; k < hi; k++) { const v = at(k); if (v > at(k - 1) && v >= at(k + 1)) order.push(k); }
  order.sort((x, y) => at(y) - at(x));
  for (const k of order) {
    if (out.every((o) => Math.abs(o - k) >= apart)) out.push(k);
    if (out.length >= count) break;
  }
  return out;
}

/** Short stretches over the shared part at place L (s), each matched exactly: their places and clearness. */
function check(ref: ArrayLike<number>, other: ArrayLike<number>, rate: number, L: number): Array<{ lag: number; clear: number }> {
  const lenR = ref.length / rate, lenO = other.length / rate;
  const from = Math.max(0, L), to = Math.min(lenR, L + lenO), win = Math.min(WINDOW_S, (to - from) * 0.8);
  const count = Math.max(1, Math.min(5, Math.floor((to - from) / (win * 1.5))));
  const out: Array<{ lag: number; clear: number }> = [];
  for (let i = 0; i < count; i++) {
    const t = from + ((to - from - win) * (i + 0.5)) / count;
    const a = Math.floor(t * rate), b = Math.floor((t - L) * rate), n = Math.floor(win * rate);
    if (a < 0 || b < 0 || a + n > ref.length || b + n > other.length) continue;
    const xs = slice(ref, a, n), ys = slice(other, b, n);
    if (quiet(xs) || quiet(ys)) continue;
    const p = peak(gccPhat(xs, ys), -Math.round(NEAR_S * rate), Math.round(NEAR_S * rate));
    if (p.clear >= CLEAR) out.push({ lag: L + p.lag / rate, clear: p.clear });
  }
  return out;
}

/** Where `other` lines up with `ref` (both mono, −1 … 1, at `rate`, e.g. 4000 per second). */
export function matchWaves(ref: ArrayLike<number>, other: ArrayLike<number>, rate: number): WaveResult {
  const lenR = ref.length / rate, lenO = other.length / rate;
  const shared = Math.min(MIN_SHARED_S, 0.5 * Math.min(lenR, lenO));
  if (Math.min(lenR, lenO) < 2) return { error: 'too-short' };
  // 1. Possible places: the whole files compared (at the full rate when short enough, else at a lower rate).
  let f = 1;
  while (pow2((ref.length + other.length) / f) > MAX_FIRST) f *= 2;
  const cr = rate / f, c = f === 1 ? gccPhat(ref, other) : gccPhat(decimate(ref, f), decimate(other, f));
  const lo = -Math.floor((lenO - shared) * cr), hi = Math.floor((lenR - shared) * cr);
  const first = peak(c, lo, hi);
  if (first.clear < CLEAR) return { error: 'no-match' };
  // 2. Each place checked on short stretches at the full rate; the one the stretches confirm best wins.
  let best: { lags: Array<{ lag: number; clear: number }>; score: number } | null = null;
  for (const k of peaks(c, lo, hi, Math.round(0.5 * cr), CANDIDATES)) {
    const lags = check(ref, other, rate, k / cr), score = lags.reduce((s, x) => s + x.clear, 0);
    if (lags.length && (!best || score > best.score)) best = { lags, score };
  }
  // No stretch confirms any place: it is not trusted.
  if (!best) return { error: 'no-match' };
  const vals = best.lags.map((x) => x.lag).sort((x, y) => x - y), mid = vals[vals.length >> 1];
  const close = vals.filter((v) => Math.abs(v - mid) <= AGREE_S);
  if (vals.length >= 2 && close.length / vals.length < 0.6) return { error: 'mixed' };
  // The middle of the stretches that agree: the best fit for the whole length when the devices drift a little.
  const exact = close[close.length >> 1];
  return { offsetSec: exact, sure: clamp01((first.clear - CLEAR) / 20) * (0.4 + (0.6 * close.length) / vals.length), checked: vals.length, agree: close.length };
}

function slice(a: ArrayLike<number>, from: number, n: number): Float32Array {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = a[from + i];
  return out;
}

/** Nearly silent: no use for matching. */
function quiet(a: Float32Array): boolean {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * a[i];
  return Math.sqrt(s / Math.max(1, a.length)) < 1e-4;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
