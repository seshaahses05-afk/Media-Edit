// Remove silence by speech: keep only where people speak — silence AND background
// noise (fan, AC, traffic, hum, wind, distant chatter) are cut. Own code: the sound at 16 kHz in 20 ms frames; for
// each frame, the energy in the voice band (300–3400 Hz) above the file's own background there, and how much it has
// a voice's pitch (autocorrelation peak at 80–400 Hz). A frame is speech when it stands clearly above the background
// and sounds voiced (or is far above it: an "s" or "t" next to a word). Steady noise sets the background, so it
// never counts as talking. Pure; tested.
import { FFT } from './fft.js';
import type { Span } from './silence.js';

export const SPEECH_SR = 16000;
export const SPEECH_RATE = 50;          // frames a second (20 ms hop)
const HOP = SPEECH_SR / SPEECH_RATE;    // 320
const FRAME = 512;
const N = 1024;
const LO = Math.round((300 * N) / SPEECH_SR), HI = Math.round((3400 * N) / SPEECH_SR);
const PLO = Math.round((80 * N) / SPEECH_SR);
const LAG_MIN = Math.floor(SPEECH_SR / 400), LAG_MAX = Math.ceil(SPEECH_SR / 80);
const WIN = Float64Array.from({ length: FRAME }, (_x, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FRAME));

/**
 * Per frame: voice-band level above the background (`snr`, dB), below the file's own speaking level (`rel`, dB, ≤ 0
 * mostly) and voicing 0 … 1. `rate` frames a second.
 */
export interface SpeechTrack { rate: number; snr: Float32Array; voice: Float32Array; rel: Float32Array }

/** Streams 16 kHz mono sound in; `finish()` gives its SpeechTrack. Keeps only one frame of sound in memory. */
export class SpeechFinder {
  private buf = new Float32Array(FRAME);
  private fill = 0;
  private level: number[] = [];
  private voice: number[] = [];
  private fft = new FFT(N);
  private re = new Float64Array(N);
  private im = new Float64Array(N);

  push(x: Float32Array): void {
    let i = 0;
    while (i < x.length) {
      const take = Math.min(FRAME - this.fill, x.length - i);
      this.buf.set(x.subarray(i, i + take), this.fill);
      this.fill += take; i += take;
      if (this.fill === FRAME) { this.frame(); this.buf.copyWithin(0, HOP); this.fill = FRAME - HOP; }
    }
  }

  get seconds(): number { return this.level.length / SPEECH_RATE; }

  private frame(): void {
    const re = this.re, im = this.im;
    re.fill(0); im.fill(0);
    for (let i = 0; i < FRAME; i++) re[i] = this.buf[i] * WIN[i];
    this.fft.transform(re, im);
    let band = 0;
    for (let k = LO; k <= HI; k++) band += re[k] * re[k] + im[k] * im[k];
    // Autocorrelation of the voice range only (80 Hz – 3.4 kHz): the power spectrum transformed back.
    for (let k = 0; k <= N / 2; k++) {
      const p = k >= PLO && k <= HI ? re[k] * re[k] + im[k] * im[k] : 0;
      re[k] = p; im[k] = 0;
      if (k > 0 && k < N / 2) { re[N - k] = p; im[N - k] = 0; }
    }
    this.fft.transform(re, im);
    const r0 = re[0];
    let best = 0;
    // Plain normalised peak: steady noise stays near 0.2–0.3, a voice reaches 0.6–0.9.
    if (r0 > 1e-12) for (let l = LAG_MIN; l <= LAG_MAX; l++) best = Math.max(best, re[l] / r0);
    this.level.push(10 * Math.log10(band + 1e-12));
    this.voice.push(Math.max(0, Math.min(1, best)));
  }

  finish(): SpeechTrack {
    if (this.fill > HOP) { this.buf.fill(0, this.fill); this.frame(); }
    return trackFrom(this.level, this.voice);
  }
}

/**
 * The background at each frame: the voice band's usual low level within ±5 s (its 25th percentile, smoothed over 60
 * ms — a noise that swings, like chatter, is measured by its usual level, not its dips), at most 6 dB above the
 * quietest moment there, never above the file's quiet third — so a long stretch of talk is still measured against the real background. And the file's speaking level:
 * the voice band's level reached 5 % of the time.
 */
function trackFrom(level: number[], voice: number[]): SpeechTrack {
  const n = level.length, sm = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let j = Math.max(0, i - 1); j <= Math.min(n - 1, i + 1); j++) { s += level[j]; c++; } sm[i] = s / c; }
  const sorted = Float32Array.from(sm).sort(), quiet = n ? sorted[Math.floor(n * 0.33)] : 0, speak = n ? sorted[Math.min(n - 1, Math.floor(n * 0.95))] : 0;
  // The 25th percentile in a ±5 s window, worked out every 0.2 s and held between (fast enough for hours of sound).
  const W = 5 * SPEECH_RATE, STEP = 10, floor = new Float32Array(n);
  for (let c = 0; c < n; c += STEP) {
    const w = Float32Array.from(sm.subarray(Math.max(0, c - W), Math.min(n, c + W + 1))).sort();
    // …but never more than 6 dB above the quietest moment there (talk with hardly a pause keeps its dips as background).
    floor.fill(Math.min(w[Math.floor(w.length * 0.25)], w[0] + 6, quiet), c, Math.min(n, c + STEP));
  }
  const snr = Float32Array.from(sm, (v, i) => v - floor[i]);
  return { rate: SPEECH_RATE, snr, voice: Float32Array.from(voice), rel: Float32Array.from(sm, (v) => v - speak) };
}

/** The slider (Gentle 0 … Strong 1): how far above the background speech must be, the voicing, pauses and padding. */
export function speechParams(strength: number): { margin: number; voiced: number; minLen: number; pad: number; below: number } {
  const s = Math.max(0, Math.min(1, strength)), mix = (a: number, b: number) => a + (b - a) * s;
  return { margin: mix(3, 8), voiced: mix(0.38, 0.48), minLen: mix(1.2, 0.3), pad: mix(0.25, 0.08), below: mix(32, 20) };
}

/** A speech run shorter than this is a click or a knock, not a word (s). */
const BLIP = 0.16;

/** Is each frame speech, for this strength. */
export function speechMask(t: SpeechTrack, strength: number): Uint8Array {
  const { margin, voiced, below } = speechParams(strength), n = t.snr.length, m = new Uint8Array(n);
  // Speech: clearly above the background, voiced (or far above it), and near the file's own speaking level.
  for (let i = 0; i < n; i++) m[i] = t.snr[i] > margin && t.rel[i] > -below && (t.voice[i] >= voiced || t.snr[i] > margin + 15) ? 1 : 0;
  // Clicks and knocks: very short "speech" runs are not words.
  const blip = Math.round(BLIP * t.rate);
  for (let i = 0; i < n;) {
    if (!m[i]) { i++; continue; }
    let j = i; while (j < n && m[j]) j++;
    if (j - i < blip) m.fill(0, i, j);
    i = j;
  }
  return m;
}

/**
 * The stretches without speech between `from` and `to` (s; frame 0 = `zero` s), at least the slider's shortest pause
 * long, each end moved in by the sound kept next to words — except at `from` / `to`.
 */
export function findSpeechGaps(t: SpeechTrack, strength: number, from: number, to: number, zero = 0): Span[] {
  const { minLen, pad } = speechParams(strength), m = speechMask(t, strength), rate = t.rate;
  const a = Math.max(0, Math.floor((from - zero) * rate)), b = Math.min(m.length, Math.ceil((to - zero) * rate));
  const out: Span[] = [];
  if (b - a < 2) return out;
  for (let i = a; i < b;) {
    if (m[i]) { i++; continue; }
    let j = i; while (j < b && !m[j]) j++;
    const s = i === a ? from : zero + i / rate + pad, e = j === b ? to : zero + j / rate - pad;
    if ((j - i) / rate >= minLen && e - s >= 0.1) out.push({ start: Math.max(from, s), end: Math.min(to, e) });
    i = j;
  }
  return out;
}

/**
 * Several sounds heard together on one clock (frame 0 = `from`): each placed at its `offset` (where its file's start
 * is), only inside its `span`, its `speed`; muted ones (gain ≈ 0) left out. At each moment the one most clearly
 * speaking counts. Where none plays, there is no speech.
 */
export function combineSpeech(list: ReadonlyArray<{ track: SpeechTrack; offset: number; span?: Span; gain?: number; speed?: number }>, from: number, to: number): SpeechTrack {
  const rate = SPEECH_RATE, n = Math.max(0, Math.round((to - from) * rate));
  const snr = new Float32Array(n).fill(-99), voice = new Float32Array(n), rel = new Float32Array(n).fill(-99);
  for (const { track, offset, span, gain = 1, speed = 1 } of list) {
    if (!(gain > 0.01)) continue;
    const a = span ? Math.max(0, Math.ceil((span.start - from) * rate)) : 0, b = span ? Math.min(n, Math.ceil((span.end - from) * rate)) : n;
    for (let i = a; i < b; i++) {
      const k = Math.floor((from + i / rate - offset) * speed * track.rate);
      if (k < 0 || k >= track.snr.length) continue;
      const s = track.snr[k];
      if (s > snr[i] || (s > snr[i] - 3 && track.voice[k] > voice[i])) { snr[i] = Math.max(snr[i], s); voice[i] = Math.max(voice[i], track.voice[k]); }
      rel[i] = Math.max(rel[i], track.rel[k] + 20 * Math.log10(gain));
    }
  }
  return { rate, snr, voice, rel };
}
