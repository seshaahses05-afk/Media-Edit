// Spectrogram (own code): how loud each frequency is over time, for the Audio tool's frequency view.
// Sound is fed in chunks (so files of any length work); the result is a small picture-like grid:
// `cols` time steps × `bands` frequency bands (log-spaced, 20 Hz → half the sample rate), each 0–255.
import { FFT } from './fft.js';

export interface SpectrogramData {
  sampleRate: number;
  /** Seconds of sound read. */
  duration: number;
  cols: number;
  bands: number;
  /** Lowest and highest frequency shown (Hz). */
  minHz: number;
  maxHz: number;
  /** dB range mapped to 0–255. */
  floorDb: number;
  /** cols × bands values, column by column (band 0 = lowest frequency). */
  data: Uint8Array;
  /** Loudest sample and average level, dB relative to full scale. */
  peakDb: number;
  rmsDb: number;
}

export const SPEC_BANDS = 256;
export const SPEC_FFT = 2048;
export const SPEC_FLOOR_DB = -110;

/** Band edges in FFT bins for log-spaced bands. */
function bandBins(sampleRate: number, fftSize: number, bands: number, minHz: number, maxHz: number): Array<[number, number]> {
  const binHz = sampleRate / fftSize;
  const out: Array<[number, number]> = [];
  for (let b = 0; b < bands; b++) {
    const f0 = minHz * Math.pow(maxHz / minHz, b / bands);
    const f1 = minHz * Math.pow(maxHz / minHz, (b + 1) / bands);
    let lo = Math.floor(f0 / binHz), hi = Math.ceil(f1 / binHz);
    lo = Math.max(1, Math.min(fftSize / 2 - 1, lo));
    hi = Math.max(lo + 1, Math.min(fftSize / 2, hi));
    out.push([lo, hi]);
  }
  return out;
}

/** Frequency (Hz) at band position `b` (0 … bands, may be fractional). */
export function bandHz(b: number, bands: number, minHz: number, maxHz: number): number {
  return minHz * Math.pow(maxHz / minHz, b / bands);
}

export class SpectrogramBuilder {
  private readonly fft: FFT;
  private readonly hop: number;
  private readonly bins: Array<[number, number]>;
  private readonly windowsPerCol: number;
  private readonly frame: Float64Array;
  private filled = 0;
  private readonly re: Float64Array;
  private readonly im: Float64Array;
  private readonly colPower: Float64Array;
  private colWindows = 0;
  private readonly cols: number[][] = [];
  private samples = 0;
  private peak = 0;
  private sumSq = 0;
  private readonly ref: number;
  readonly minHz = 20;
  readonly maxHz: number;

  /**
   * @param expectedSeconds rough length, to choose how many sound windows make one column
   * @param targetCols wanted number of time steps (more = finer detail when zoomed in)
   */
  constructor(readonly sampleRate: number, expectedSeconds: number, targetCols: number, readonly bands = SPEC_BANDS, fftSize = SPEC_FFT) {
    this.fft = new FFT(fftSize);
    // Windows overlap by half; short files overlap more (down to 256 samples) so they still get fine detail.
    this.hop = Math.max(256, Math.min(fftSize / 2, Math.floor((expectedSeconds * sampleRate) / Math.max(1, targetCols))));
    this.maxHz = Math.min(20000, sampleRate / 2);
    this.bins = bandBins(sampleRate, fftSize, bands, this.minHz, this.maxHz);
    const windows = Math.max(1, (expectedSeconds * sampleRate) / this.hop);
    this.windowsPerCol = Math.max(1, Math.round(windows / Math.max(1, targetCols)));
    this.frame = new Float64Array(fftSize);
    this.re = new Float64Array(fftSize);
    this.im = new Float64Array(fftSize);
    this.colPower = new Float64Array(bands);
    // A full-scale sine through a Hann window peaks at size / 4.
    this.ref = (fftSize / 4) ** 2;
  }

  /** Feeds mono samples in the range −1 … 1. */
  push(samples: ArrayLike<number>): void {
    const n = this.fft.size;
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      const a = s < 0 ? -s : s;
      if (a > this.peak) this.peak = a;
      this.sumSq += s * s;
      this.frame[this.filled++] = s;
      if (this.filled === n) {
        this.analyse();
        // Keep the overlap for the next window.
        this.frame.copyWithin(0, this.hop, n);
        this.filled = n - this.hop;
      }
    }
    this.samples += samples.length;
  }

  private analyse(): void {
    const { re, im } = this;
    const w = this.fft.window;
    for (let i = 0; i < re.length; i++) { re[i] = this.frame[i] * w[i]; im[i] = 0; }
    this.fft.transform(re, im);
    for (let b = 0; b < this.bands; b++) {
      const [lo, hi] = this.bins[b];
      let p = 0;
      for (let k = lo; k < hi; k++) p += re[k] * re[k] + im[k] * im[k];
      this.colPower[b] += p / (hi - lo);
    }
    if (++this.colWindows >= this.windowsPerCol) this.flushCol();
  }

  private flushCol(): void {
    if (!this.colWindows) return;
    const col: number[] = new Array(this.bands);
    for (let b = 0; b < this.bands; b++) {
      const db = 10 * Math.log10(this.colPower[b] / this.colWindows / this.ref + 1e-20);
      col[b] = Math.max(0, Math.min(255, Math.round(((db - SPEC_FLOOR_DB) / -SPEC_FLOOR_DB) * 255)));
      this.colPower[b] = 0;
    }
    this.cols.push(col);
    this.colWindows = 0;
  }

  finish(): SpectrogramData {
    // The last, partly filled window counts too.
    if (this.filled > this.hop / 2) {
      this.frame.fill(0, this.filled);
      this.analyse();
    }
    this.flushCol();
    const data = new Uint8Array(this.cols.length * this.bands);
    this.cols.forEach((c, i) => data.set(c, i * this.bands));
    const toDb = (v: number) => (v > 0 ? 20 * Math.log10(v) : -Infinity);
    return {
      sampleRate: this.sampleRate, duration: this.samples / this.sampleRate, cols: this.cols.length, bands: this.bands,
      minHz: this.minHz, maxHz: this.maxHz, floorDb: SPEC_FLOOR_DB, data,
      peakDb: Math.round(toDb(this.peak) * 10) / 10,
      rmsDb: Math.round(toDb(Math.sqrt(this.sumSq / Math.max(1, this.samples))) * 10) / 10,
    };
  }
}

/** Columns to aim for: about 40 per second, at least 1500, at most 24 000. */
export function targetColumns(seconds: number): number {
  return Math.max(1500, Math.min(24000, Math.round(seconds * 40)));
}
