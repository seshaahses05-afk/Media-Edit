// DeNoise for the Audio tool: Capture Noise Print learns
// how loud a stretch of noise is at each frequency — and how much it swings (crowd talk rises and falls) — and more
// stretches can be added to it. DeNoise then takes the noise off every frequency of the sound. Own code: short-time
// FFT with overlap-add, streamed (a window of 2048 samples per channel in memory), so it works the same on a few
// seconds in the window and on a file of any length when saving. Pure; tested.
//
// A26 (v2 ops: `reduceDb` set): each frame judges each frequency by how far above the noise it is, carried over from
// the frame before (-directed Wiener gain) — far less "watery" sound than plain subtraction — with Reduce by
// down to Full (the noise to zero) and a reduction curve over the frequencies. Ops from before (no `reduceDb`) are
// done exactly as they were.
import { FFT } from './fft.js';

export const NOISE_FFT = 2048;
const HOP = NOISE_FFT / 4;
/** Periodic Hann; with a quarter-window hop the squared windows add up to exactly 1.5. */
const WIN = Float64Array.from({ length: NOISE_FFT }, (_x, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / NOISE_FFT));
const OLA = 1.5;
/** DeNoise fades in and out over this at the ends of the stretch it cleans (s). */
const RAMP = 0.03;
/** How much of a frequency's level carries over from the frame before (noise swings at random, a voice does not). */
const SMOOTH = 0.6;

/**
 * A noise print: the noise's level at each frequency (bin k = k × sampleRate / NOISE_FFT Hz) as the root of its mean
 * power (`mags`); A26 adds its mean magnitude (`mean`, so how much it swings is known), how many frames and seconds
 * it was learnt from.
 */
export interface NoisePrint { sampleRate: number; mags: number[]; mean?: number[]; frames?: number; seconds?: number }

/** The reduction curve's points (Hz): how much is taken off around each, 0 … 1. */
export const CURVE_HZ = [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];

/**
 * DeNoise over [t0, t1] (file seconds). Amount 0 … 1; `noiseOnly`: what would be removed (for listening).
 * A26: `reduceDb` — the most a frequency is turned down (null = Full, the noise to zero); `curve` — one value per
 * CURVE_HZ point, 0 … 1 (absent: 1 everywhere).
 */
export interface DenoiseOp { t0: number; t1: number; print: NoisePrint; amount: number; noiseOnly?: boolean; reduceDb?: number | null; curve?: number[] }

/** A26: is this op done the new way? */
const isV2 = (op: DenoiseOp) => op.reduceDb !== undefined;

/** The reduction curve at bin k (straight lines between its points, on a log-frequency scale). */
export function curveAt(curve: readonly number[] | undefined, hz: number): number {
  if (!curve || curve.length !== CURVE_HZ.length) return 1;
  if (hz <= CURVE_HZ[0]) return curve[0];
  for (let i = 1; i < CURVE_HZ.length; i++) {
    if (hz <= CURVE_HZ[i]) {
      const f = Math.log(hz / CURVE_HZ[i - 1]) / Math.log(CURVE_HZ[i] / CURVE_HZ[i - 1]);
      return curve[i - 1] * (1 - f) + curve[i] * f;
    }
  }
  return curve[curve.length - 1];
}

/** Two prints made one (Add to Noise Print): weighted by how much each was learnt from. */
export function mergePrints(a: NoisePrint, b: NoisePrint): NoisePrint {
  const fa = a.frames ?? 1, fb = b.frames ?? 1, bins = a.mags.length;
  const sr = a.sampleRate, at = (p: NoisePrint, arr: number[], k: number) => (p.sampleRate === sr ? arr[k] ?? 0 : printAtArr(p, arr, k, sr));
  const mags = Array.from({ length: bins }, (_x, k) => Math.sqrt((fa * a.mags[k] ** 2 + fb * at(b, b.mags, k) ** 2) / (fa + fb)));
  const mean = Array.from({ length: bins }, (_x, k) => (fa * (a.mean?.[k] ?? a.mags[k]) + fb * at(b, b.mean ?? b.mags, k)) / (fa + fb));
  return { sampleRate: sr, mags, mean, frames: fa + fb, seconds: (a.seconds ?? 0) + (b.seconds ?? 0) };
}

/** The average level at each frequency of some sound (one array per channel, mixed). */
export function noisePrint(channels: readonly Float32Array[], sampleRate: number): NoisePrint | null {
  const N = NOISE_FFT, bins = N / 2 + 1, fft = new FFT(N), re = new Float64Array(N), im = new Float64Array(N);
  const pow = new Float64Array(bins), mag = new Float64Array(bins);
  let frames = 0;
  for (const ch of channels) {
    for (let s = 0; s + N <= ch.length; s += HOP) {
      for (let i = 0; i < N; i++) { re[i] = ch[s + i] * WIN[i]; im[i] = 0; }
      fft.transform(re, im);
      for (let k = 0; k < bins; k++) { const p = re[k] * re[k] + im[k] * im[k]; pow[k] += p; mag[k] += Math.sqrt(p); }
      frames++;
    }
  }
  if (!frames) return null;
  const seconds = (channels[0]?.length ?? 0) / sampleRate;
  return { sampleRate, mags: Array.from(pow, (p) => Math.sqrt(p / frames)), mean: Array.from(mag, (m) => m / frames), frames, seconds };
}

/** The print's level at bin k of sound at `sampleRate` (a print taken at another rate is read by frequency). */
function printAt(p: NoisePrint, k: number, sampleRate: number): number {
  return p.sampleRate === sampleRate ? p.mags[k] ?? 0 : printAtArr(p, p.mags, k, sampleRate);
}

function printAtArr(p: NoisePrint, arr: readonly number[], k: number, sampleRate: number): number {
  const j = (k * sampleRate) / p.sampleRate, i = Math.floor(j), f = j - i;
  return (arr[i] ?? 0) * (1 - f) + (arr[i + 1] ?? arr[i] ?? 0) * f;
}

/** A26: the noise level DeNoise works against at bin k — its usual level plus how far it swings, by the Amount. */
function noiseLevel(p: NoisePrint, k: number, sampleRate: number, amount: number): number {
  const m = printAt(p, k, sampleRate);
  if (!p.mean) return m;
  const mu = p.sampleRate === sampleRate ? p.mean[k] ?? 0 : printAtArr(p, p.mean, k, sampleRate);
  return mu + (0.5 + amount) * Math.sqrt(Math.max(0, m * m - mu * mu)) + 0.25 * m;
}

/** How much the Amount takes off: more over-subtraction and a lower floor as it rises (40 % is the default). */
export function amountParams(amount: number): { over: number; floor: number } {
  const a = Math.max(0, Math.min(1, amount));
  return { over: 1 + 2 * a, floor: 10 ** (-(40 * a) / 20) };
}

/** How much of an op is heard at time t: 1 inside, 0 outside, faded over RAMP at its ends. */
const weight = (op: DenoiseOp, t: number) => Math.max(0, Math.min(1, Math.min(t - op.t0, op.t1 - t) / RAMP + 0.5));

/**
 * DeNoise on a stream of interleaved samples (any length, `startSample` = file sample number of the first one).
 * Away from every op the sound is passed through unchanged; the output is exactly as long as the input.
 */
export class DenoiseStream {
  private readonly fft = new FFT(NOISE_FFT);
  private readonly re = new Float64Array(NOISE_FFT);
  private readonly im = new Float64Array(NOISE_FFT);
  private readonly buf: Float64Array[];
  private readonly ola: Float64Array[];
  private readonly prev: Float64Array[];
  /** Each frequency's level, smoothed over neighbouring frequencies and frames (-1: not started). */
  private readonly level: Float64Array[];
  private readonly noise: Array<Float64Array>;
  /** A26: each op's reduction curve per bin, and the clean power each frequency had the frame before (per channel). */
  private readonly curves: Array<Float64Array | null>;
  private readonly clean: Float64Array[][];
  private pending: number[][];
  /** How far into `pending` has been read (it is compacted now and then). */
  private pos = 0;
  /** File sample number where the window now starts (the next frame's first sample, minus a hop). */
  private at: number;
  private outAt: number;
  private total = 0;
  private readonly ops: DenoiseOp[];

  constructor(private readonly sampleRate: number, private readonly channels: number, ops: readonly DenoiseOp[], startSample = 0) {
    this.ops = ops.filter((o) => o.t1 > o.t0 && o.amount > 0);
    const bins = NOISE_FFT / 2 + 1;
    this.buf = Array.from({ length: channels }, () => new Float64Array(NOISE_FFT));
    this.ola = Array.from({ length: channels }, () => new Float64Array(NOISE_FFT));
    this.prev = Array.from({ length: channels }, () => new Float64Array(bins).fill(1));
    this.level = Array.from({ length: channels }, () => new Float64Array(bins).fill(-1));
    this.noise = this.ops.map((o) => Float64Array.from({ length: bins }, (_x, k) => (isV2(o) ? noiseLevel(o.print, k, sampleRate, o.amount) : printAt(o.print, k, sampleRate))));
    this.curves = this.ops.map((o) => (isV2(o) ? Float64Array.from({ length: bins }, (_x, k) => curveAt(o.curve, (k * sampleRate) / NOISE_FFT)) : null));
    this.clean = this.ops.map(() => Array.from({ length: channels }, () => new Float64Array(bins).fill(-1)));
    this.pending = Array.from({ length: channels }, () => []);
    this.at = startSample - NOISE_FFT;
    this.outAt = startSample;
  }

  get active(): boolean { return this.ops.length > 0; }

  push(chunk: Float32Array): Float32Array {
    if (!this.active) return chunk;
    const C = this.channels, n = chunk.length / C;
    for (let i = 0; i < n; i++) for (let c = 0; c < C; c++) this.pending[c].push(chunk[i * C + c]);
    this.total += n;
    return this.run(false);
  }

  finish(): Float32Array {
    if (!this.active) return new Float32Array(0);
    return this.run(true);
  }

  private run(end: boolean): Float32Array {
    const C = this.channels, out: number[][] = Array.from({ length: C }, () => []);
    const last = this.outAt + this.total;
    for (;;) {
      if (this.pending[0].length - this.pos < HOP) {
        if (!end || this.outAt + out[0].length >= last) break;
        for (const p of this.pending) while (p.length - this.pos < HOP) p.push(0);
      }
      this.at += HOP;
      const centre = (this.at + NOISE_FFT / 2) / this.sampleRate;
      for (let c = 0; c < C; c++) {
        const b = this.buf[c], o = this.ola[c], p = this.pending[c].slice(this.pos, this.pos + HOP);
        b.copyWithin(0, HOP); b.set(p, NOISE_FFT - HOP);
        o.copyWithin(0, HOP); o.fill(0, NOISE_FFT - HOP);
        this.frame(c, centre);
        const first = this.at, take = out[c];
        for (let i = 0; i < HOP; i++) { const s = first + i; if (s >= this.outAt && s < last) take.push(o[i] / OLA); }
      }
      this.pos += HOP;
      if (this.pos > 1 << 16) { this.pending = this.pending.map((p) => p.slice(this.pos)); this.pos = 0; }
    }
    this.outAt += out[0].length;
    this.total -= out[0].length;
    const n = out[0].length, res = new Float32Array(n * C);
    for (let i = 0; i < n; i++) for (let c = 0; c < C; c++) res[i * C + c] = out[c][i];
    return res;
  }

  /** One frame of channel c (its window now in buf), added into ola. */
  private frame(c: number, t: number): void {
    const N = NOISE_FFT, half = N / 2, b = this.buf[c], o = this.ola[c], re = this.re, im = this.im;
    const w = this.ops.map((op) => weight(op, t));
    if (!w.some((x) => x > 0)) {
      for (let i = 0; i < N; i++) o[i] += b[i] * WIN[i] * WIN[i];
      this.prev[c].fill(1);
      this.level[c].fill(-1);
      return;
    }
    for (let i = 0; i < N; i++) { re[i] = b[i] * WIN[i]; im[i] = 0; }
    this.fft.transform(re, im);
    const g = this.gains(re, im, c, w);
    for (let k = 0; k <= half; k++) { re[k] *= g[k]; im[k] = -im[k] * g[k]; }
    for (let k = 1; k < half; k++) { re[N - k] = re[k]; im[N - k] = -im[k]; }
    // Inverse transform via the forward one on the conjugate.
    this.fft.transform(re, im);
    for (let i = 0; i < N; i++) o[i] += (re[i] / N) * WIN[i];
  }

  /**
   * The gain of every frequency this frame: the noise taken off. Each frequency is judged by its level smoothed over
   * its neighbours and the frames before (noise swings at random from frame to frame, a voice does not), so noise
   * alone stays down instead of flickering through.
   */
  private gains(re: Float64Array, im: Float64Array, c: number, w: number[]): Float64Array {
    const bins = NOISE_FFT / 2 + 1, raw = new Float64Array(bins).fill(1), lv = this.level[c], p = new Float64Array(bins);
    for (let k = 0; k < bins; k++) p[k] = re[k] * re[k] + im[k] * im[k];
    for (let k = 0; k < bins; k++) {
      const f = (p[Math.max(0, k - 1)] + 2 * p[k] + p[Math.min(bins - 1, k + 1)]) / 4;
      lv[k] = lv[k] < 0 ? f : SMOOTH * lv[k] + (1 - SMOOTH) * f;
    }
    let noiseOnly = false;
    this.ops.forEach((op, j) => {
      if (w[j] <= 0) { if (isV2(op)) this.clean[j][c].fill(-1); return; }
      noiseOnly ||= !!op.noiseOnly;
      if (isV2(op)) { wienerInto(op, this.noise[j], this.curves[j], this.clean[j][c], p, raw, w[j]); return; }
      const { over, floor } = amountParams(op.amount), nz = this.noise[j];
      for (let k = 0; k < bins; k++) {
        const n = nz[k] * nz[k];
        const gk = lv[k] > 0 ? Math.max(floor, Math.sqrt(Math.max(0, 1 - (over * n) / lv[k]))) : floor;
        raw[k] *= 1 - w[j] * (1 - gk);
      }
    });
    const prev = this.prev[c], g = new Float64Array(bins);
    // The gains change smoothly from frame to frame, so the noise left does not twitter (Clean voice's gains are smooth already).
    const keep = this.ops.some((op, j) => w[j] > 0 && isV2(op)) ? 0.15 : 0.4;
    for (let k = 0; k < bins; k++) g[k] = keep * prev[k] + (1 - keep) * raw[k];
    prev.set(g);
    if (noiseOnly) for (let k = 0; k < bins; k++) g[k] = 1 - g[k];
    return g;
  }
}

/**
 * Gains continued: how far each frequency is above the noise, judged with the frame before (-directed Wiener), at least
 * the Reduce by floor (Full: none), shaped by the curve and the Amount; `raw` is multiplied in place.
 */
function wienerInto(op: DenoiseOp, nz: Float64Array, cv: Float64Array | null, last: Float64Array, p: Float64Array, raw: Float64Array, w: number): void {
  const bins = p.length, a = Math.max(0, Math.min(1, op.amount));
  const floor = op.reduceDb === null || op.reduceDb === undefined ? 0 : 10 ** (-Math.max(0, op.reduceDb) / 20);
  const over = 1 + 1.5 * a, ALPHA = 0.96;
  for (let k = 0; k < bins; k++) {
    const n = Math.max(1e-20, nz[k] * nz[k] * over), gamma = p[k] / n;
    const prior = last[k] < 0 ? Math.max(gamma - 1, 0) : ALPHA * (last[k] / n) + (1 - ALPHA) * Math.max(gamma - 1, 0);
    let gk = prior / (1 + prior);
    last[k] = gk * gk * p[k];
    gk = Math.max(floor, gk);
    const keepK = 1 - a * (cv ? cv[k] : 1) * (1 - gk);
    raw[k] *= 1 - w * (1 - keepK);
  }
}

/** DeNoise on separate channel arrays (the part on screen); `startSample` = file sample of their first sample. */
export function applyDenoise(channels: Float32Array[], startSample: number, sampleRate: number, ops: readonly DenoiseOp[]): void {
  const C = channels.length, n = channels[0]?.length ?? 0, s = new DenoiseStream(sampleRate, C, ops, startSample);
  if (!s.active || !n) return;
  const inter = new Float32Array(n * C);
  for (let i = 0; i < n; i++) for (let c = 0; c < C; c++) inter[i * C + c] = channels[c][i];
  const a = s.push(inter), b = s.finish(), all = new Float32Array(a.length + b.length);
  all.set(a); all.set(b, a.length);
  for (let i = 0; i < n; i++) for (let c = 0; c < C; c++) channels[c][i] = all[i * C + c];
}

/** Keeps only well-formed DeNoise ops (anything sent from a window to the app process). */
export function cleanDenoise(raw: unknown): DenoiseOp[] {
  const fin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
  return (Array.isArray(raw) ? raw.slice(0, 200) : []).flatMap((x): DenoiseOp[] => {
    const r = (x ?? {}) as Partial<DenoiseOp>, p = r.print as Partial<NoisePrint> | undefined;
    if (!fin(r.t0) || !fin(r.t1) || r.t1 <= r.t0 || !fin(r.amount) || !p || !fin(p.sampleRate) || !Array.isArray(p.mags)) return [];
    const mags = p.mags.slice(0, NOISE_FFT / 2 + 1).map((m) => (fin(m) && m >= 0 ? m : 0));
    if (mags.length !== NOISE_FFT / 2 + 1) return [];
    const mean = Array.isArray(p.mean) && p.mean.length === mags.length ? p.mean.map((m, k) => (fin(m) && m >= 0 ? Math.min(m, mags[k]) : 0)) : undefined;
    const print: NoisePrint = { sampleRate: p.sampleRate, mags, ...(mean ? { mean } : {}) };
    // A26: Reduce by (null = Full) and the curve.
    const v2 = r.reduceDb === null || fin(r.reduceDb) ? { reduceDb: r.reduceDb === null ? null : Math.max(0, Math.min(120, r.reduceDb as number)) } : {};
    const curve = Array.isArray(r.curve) && r.curve.length === CURVE_HZ.length && r.curve.every(fin) ? { curve: r.curve.map((v) => Math.max(0, Math.min(1, v))) } : {};
    return [{ t0: r.t0, t1: r.t1, amount: Math.max(0, Math.min(1, r.amount)), print, ...v2, ...(v2.reduceDb !== undefined ? curve : {}) }];
  });
}
