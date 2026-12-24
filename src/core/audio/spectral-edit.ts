// Spectral editing for the Audio tool: remove the sound inside a
// time × frequency selection (marquee, lasso or brush), or heal it from the sound around it.
// Own code: short-time FFT, change the selected cells, then rebuild the sound by overlap-add. Sound outside
// an edit's time range is passed through untouched, so only the selected area changes.
import { FFT } from './fft.js';

/** Frequency position in a shape's own scale: 0 = lowest shown frequency, 1 = highest. */
export interface FreqScaleRef { scale: 'log' | 'linear'; minHz: number; maxHz: number }

export type SpecShape =
  | { kind: 'rect'; t0: number; t1: number; f0: number; f1: number }
  /** Lasso: points are [time s, y]. */
  | ({ kind: 'poly'; pts: Array<[number, number]> } & FreqScaleRef)
  /** Brush stroke: circles at the points, `rt` seconds wide and `ry` (in y) tall. */
  | ({ kind: 'brush'; pts: Array<[number, number]>; rt: number; ry: number } & FreqScaleRef);

export interface SpecEdit { op: 'delete' | 'heal'; shapes: SpecShape[] }

export const EDIT_FFT = 2048;
const HOP = EDIT_FFT / 4;

export function yOfHz(hz: number, r: FreqScaleRef): number {
  if (r.scale === 'log') return Math.log(Math.max(1e-6, hz) / r.minHz) / Math.log(r.maxHz / r.minHz);
  return hz / r.maxHz;
}

export function hzOfY(y: number, r: FreqScaleRef): number {
  return r.scale === 'log' ? r.minHz * Math.pow(r.maxHz / r.minHz, y) : y * r.maxHz;
}

/** Time range a shape covers. */
export function shapeTimes(s: SpecShape): [number, number] {
  if (s.kind === 'rect') return [Math.min(s.t0, s.t1), Math.max(s.t0, s.t1)];
  let a = Infinity, b = -Infinity;
  for (const [t] of s.pts) { if (t < a) a = t; if (t > b) b = t; }
  const pad = s.kind === 'brush' ? s.rt : 0;
  return a === Infinity ? [0, 0] : [a - pad, b + pad];
}

export function editTimes(e: SpecEdit): [number, number] {
  let a = Infinity, b = -Infinity;
  for (const s of e.shapes) { const [x, y] = shapeTimes(s); if (x < a) a = x; if (y > b) b = y; }
  return a === Infinity ? [0, 0] : [a, b];
}

/**
 * Frequency ranges (Hz) a shape covers at time `t`, as [low, high] pairs. Rectangles directly; lasso shapes by
 * where a vertical line at `t` crosses the outline; brush strokes as the union of their circles at `t`.
 */
export function shapeHzAt(s: SpecShape, t: number): Array<[number, number]> {
  if (s.kind === 'rect') {
    return t >= Math.min(s.t0, s.t1) && t <= Math.max(s.t0, s.t1) ? [[Math.min(s.f0, s.f1), Math.max(s.f0, s.f1)]] : [];
  }
  const ys: Array<[number, number]> = [];
  if (s.kind === 'poly') {
    const cross: number[] = [];
    const n = s.pts.length;
    for (let i = 0; i < n; i++) {
      const [t1, y1] = s.pts[i], [t2, y2] = s.pts[(i + 1) % n];
      if ((t1 <= t && t2 > t) || (t2 <= t && t1 > t)) cross.push(y1 + ((t - t1) / (t2 - t1)) * (y2 - y1));
    }
    cross.sort((a, b) => a - b);
    for (let i = 0; i + 1 < cross.length; i += 2) ys.push([cross[i], cross[i + 1]]);
  } else {
    for (const [pt, py] of s.pts) {
      const d = (t - pt) / s.rt;
      if (d * d > 1) continue;
      const dy = s.ry * Math.sqrt(1 - d * d);
      ys.push([py - dy, py + dy]);
    }
  }
  return ys.map(([a, b]) => [hzOfY(Math.max(0, a), s), hzOfY(Math.min(1, b), s)]);
}

/** Frequency ranges (Hz) the whole edit covers at time `t`. */
export function editHzAt(e: SpecEdit, t: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const s of e.shapes) out.push(...shapeHzAt(s, t));
  return out;
}

/** Periodic Hann: with a hop of a quarter window, the squared windows add up to exactly 1.5 everywhere. */
const WIN = Float64Array.from({ length: EDIT_FFT }, (_x, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / EDIT_FFT));
const OLA_NORM = 1.5;

/**
 * Applies the edits, in order, to the sound in `channels` (one array per channel), whose first sample is sample
 * number `startSample` of the file. Changed in place. For a seamless result the arrays should reach one window
 * (2048 samples) beyond each edit on both sides; whatever lies outside them counts as silence.
 */
export function applyEdits(channels: Float32Array[], startSample: number, sampleRate: number, edits: SpecEdit[]): void {
  const N = EDIT_FFT, half = N / 2, bins = half + 1, R = N / HOP;
  const fft = new FFT(N);
  const re = new Float64Array(N), im = new Float64Array(N);
  const len = channels[0]?.length ?? 0;
  for (const e of edits) {
    const [ta, tb] = editTimes(e);
    const a = Math.floor(ta * sampleRate), b = Math.ceil(tb * sampleRate);
    // Frames whose window touches the edit are changed; every frame over the samples they cover is rebuilt.
    const fMin = Math.floor((a - N) / HOP) + 1, fMax = Math.floor((b - 1) / HOP);
    if (fMax < fMin) continue;
    const A = fMin * HOP, B = fMax * HOP + N;
    if (B <= startSample || A >= startSample + len) continue;
    const f0 = fMin - (R - 1), f1 = fMax + (R - 1), M = f1 - f0 + 1;
    // Which cells each changed frame covers (same for every channel).
    const hit: Uint8Array[] = [];
    for (let f = fMin; f <= fMax; f++) {
      const row = new Uint8Array(bins);
      // A frame counts if the area covers its middle or a hop either side (the bulk of its window), so a short
      // click painted over is caught by every frame that hears it.
      const mid = (f * HOP + half) / sampleRate, d = HOP / sampleRate;
      const ranges = [...editHzAt(e, mid - d), ...editHzAt(e, mid), ...editHzAt(e, mid + d)];
      for (const [lo, hi] of ranges) {
        const k0 = Math.max(0, Math.ceil((lo * N) / sampleRate)), k1 = Math.min(half, Math.floor((hi * N) / sampleRate));
        for (let k = k0; k <= k1; k++) row[k] = 1;
      }
      hit.push(row);
    }
    for (const ch of channels) {
      const specRe = new Float32Array(M * bins), specIm = new Float32Array(M * bins);
      for (let m = 0; m < M; m++) {
        const s0 = (f0 + m) * HOP - startSample;
        for (let i = 0; i < N; i++) { const s = s0 + i; re[i] = s >= 0 && s < len ? ch[s] * WIN[i] : 0; im[i] = 0; }
        fft.transform(re, im);
        specRe.set(re.subarray(0, bins), m * bins);
        specIm.set(im.subarray(0, bins), m * bins);
      }
      const at = (f: number) => (f - f0) * bins;
      if (e.op === 'delete') {
        for (let f = fMin; f <= fMax; f++) {
          const row = hit[f - fMin], o = at(f);
          for (let k = 0; k < bins; k++) if (row[k]) { specRe[o + k] = 0; specIm[o + k] = 0; }
        }
      } else {
        // Heal: inside the area, each frequency takes the level of the sound just before and after it
        // (blended across), keeping its own phase.
        for (let k = 0; k < bins; k++) {
          let f = fMin;
          while (f <= fMax) {
            if (!hit[f - fMin][k]) { f++; continue; }
            const runStart = f;
            while (f <= fMax && hit[f - fMin][k]) f++;
            // Reference levels from frames clear of the area (their windows no longer reach into it).
            const before = Math.max(f0, runStart - 2), after = Math.min(f1, f + 1);
            const mag = (g: number) => Math.hypot(specRe[at(g) + k], specIm[at(g) + k]);
            const m0 = mag(before), m1 = mag(after);
            for (let g = runStart; g < f; g++) {
              const x = (g - before) / Math.max(1, after - before);
              const target = Math.exp(Math.log(m0 + 1e-12) * (1 - x) + Math.log(m1 + 1e-12) * x);
              const cur = mag(g);
              const scale = cur > 1e-12 ? target / cur : 0;
              specRe[at(g) + k] *= scale;
              specIm[at(g) + k] *= scale;
            }
          }
        }
      }
      // Rebuild by overlap-add over [A, B); outside it the sound is left as it was.
      const out = new Float64Array(B - A);
      for (let m = 0; m < M; m++) {
        const o = m * bins;
        for (let k = 0; k < bins; k++) { re[k] = specRe[o + k]; im[k] = -specIm[o + k]; }
        for (let k = 1; k < half; k++) { re[N - k] = specRe[o + k]; im[N - k] = specIm[o + k]; }
        // Inverse transform via the forward one on the conjugate.
        fft.transform(re, im);
        const s0 = (f0 + m) * HOP;
        for (let i = 0; i < N; i++) {
          const s = s0 + i;
          if (s >= A && s < B) out[s - A] += (re[i] / N) * WIN[i];
        }
      }
      for (let s = Math.max(A, startSample); s < Math.min(B, startSample + len); s++) ch[s - startSample] = out[s - A] / OLA_NORM;
    }
  }
}

/** Samples (start, end) an edit needs around it, merged where they overlap. */
export function editSpans(edits: SpecEdit[], sampleRate: number): Array<{ start: number; end: number; edits: SpecEdit[] }> {
  const N = EDIT_FFT;
  const spans = edits.map((e) => {
    const [ta, tb] = editTimes(e);
    return { start: Math.max(0, Math.floor(ta * sampleRate) - 2 * N), end: Math.ceil(tb * sampleRate) + 2 * N, edits: [e] };
  }).sort((x, y) => x.start - y.start);
  const out: typeof spans = [];
  for (const s of spans) {
    const last = out[out.length - 1];
    if (last && s.start <= last.end) { last.end = Math.max(last.end, s.end); last.edits.push(...s.edits); }
    else out.push({ ...s, edits: [...s.edits] });
  }
  // Within a span, edits keep the order they were made in.
  for (const s of out) s.edits.sort((x, y) => edits.indexOf(x) - edits.indexOf(y));
  return out;
}

/**
 * Applies edits to a stream of interleaved samples (any length): parts away from the edits pass straight
 * through; around each edit the sound is held until the whole span has arrived, then edited and passed on.
 */
export class EditStream {
  private spans: Array<{ start: number; end: number; edits: SpecEdit[] }>;
  private held: Float32Array[] = [];
  private heldLen = 0;
  /** File sample number of the first held sample. */
  private heldStart = 0;

  constructor(private readonly sampleRate: number, private readonly channels: number, edits: SpecEdit[]) {
    this.spans = editSpans(edits, sampleRate);
  }

  /** Feeds interleaved samples; returns the ones ready to write. */
  push(chunk: Float32Array): Float32Array[] {
    if (chunk.length) { this.held.push(chunk); this.heldLen += chunk.length / this.channels; }
    return this.drain(false);
  }

  /** End of the sound: returns the rest. */
  finish(): Float32Array[] {
    return this.drain(true);
  }

  private take(frames: number): Float32Array {
    const C = this.channels, out = new Float32Array(frames * C);
    let filled = 0;
    while (filled < out.length) {
      const c = this.held[0];
      const n = Math.min(c.length, out.length - filled);
      out.set(c.subarray(0, n), filled);
      filled += n;
      if (n === c.length) this.held.shift(); else this.held[0] = c.subarray(n);
    }
    this.heldLen -= frames;
    this.heldStart += frames;
    return out;
  }

  private drain(end: boolean): Float32Array[] {
    const out: Float32Array[] = [];
    const C = this.channels;
    for (;;) {
      const span = this.spans[0];
      const heldEnd = this.heldStart + this.heldLen;
      if (!span) { if (this.heldLen) out.push(this.take(this.heldLen)); return out; }
      if (this.heldStart < span.start) {
        const n = Math.min(this.heldLen, span.start - this.heldStart);
        if (n > 0) out.push(this.take(n));
        if (this.heldStart < span.start) return out;
        continue;
      }
      if (heldEnd < span.end && !end) return out;
      // The whole span is here (or the sound ended): edit it and pass it on.
      const frames = Math.min(this.heldLen, Math.max(0, span.end - this.heldStart));
      const block = this.take(frames);
      const chans = Array.from({ length: C }, (_x, c) => {
        const a = new Float32Array(frames);
        for (let i = 0; i < frames; i++) a[i] = block[i * C + c];
        return a;
      });
      applyEdits(chans, this.heldStart - frames, this.sampleRate, span.edits);
      for (let i = 0; i < frames; i++) for (let c = 0; c < C; c++) block[i * C + c] = chans[c][i];
      out.push(block);
      this.spans.shift();
      if (end && !this.heldLen && !this.spans.length) return out;
    }
  }
}

/** Keeps only well-formed edits (anything sent from a window to the app process). */
export function cleanEdits(raw: unknown): SpecEdit[] {
  const fin = (n: unknown) => typeof n === 'number' && Number.isFinite(n);
  const ref = (s: Record<string, unknown>): FreqScaleRef | null =>
    (s.scale === 'log' || s.scale === 'linear') && fin(s.minHz) && fin(s.maxHz) && (s.minHz as number) > 0 && (s.maxHz as number) > (s.minHz as number)
      ? { scale: s.scale, minHz: s.minHz as number, maxHz: s.maxHz as number } : null;
  const pts = (p: unknown) => (Array.isArray(p) ? p.slice(0, 20000).filter((x) => Array.isArray(x) && fin(x[0]) && fin(x[1])).map((x) => [x[0], x[1]] as [number, number]) : []);
  const out: SpecEdit[] = [];
  for (const e of Array.isArray(raw) ? raw.slice(0, 1000) : []) {
    const r = (e ?? {}) as { op?: unknown; shapes?: unknown };
    if (r.op !== 'delete' && r.op !== 'heal') continue;
    const shapes: SpecShape[] = [];
    for (const sh of Array.isArray(r.shapes) ? r.shapes.slice(0, 200) : []) {
      const s = (sh ?? {}) as Record<string, unknown>;
      if (s.kind === 'rect' && [s.t0, s.t1, s.f0, s.f1].every(fin)) shapes.push({ kind: 'rect', t0: s.t0 as number, t1: s.t1 as number, f0: s.f0 as number, f1: s.f1 as number });
      const rf = ref(s);
      if (!rf) continue;
      if (s.kind === 'poly') { const p = pts(s.pts); if (p.length >= 3) shapes.push({ kind: 'poly', pts: p, ...rf }); }
      if (s.kind === 'brush' && fin(s.rt) && fin(s.ry) && (s.rt as number) > 0 && (s.ry as number) > 0) {
        const p = pts(s.pts);
        if (p.length) shapes.push({ kind: 'brush', pts: p, rt: s.rt as number, ry: s.ry as number, ...rf });
      }
    }
    if (shapes.length) out.push({ op: r.op, shapes });
  }
  return out;
}
