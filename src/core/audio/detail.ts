// Sharp frequency view for the part of the file on screen: when zoomed in, the
// visible seconds are analysed again with a large FFT (fine frequency steps) and one column per screen
// pixel, so a tone shows as a thin exact line instead of blocks. Own code.
import { FFT } from './fft.js';
import { SPEC_FLOOR_DB } from './spectrogram.js';

/** FFT size: about 11 Hz per step at 44.1 kHz. */
export const DETAIL_FFT = 4096;
/** Only views this short (seconds) are read again in detail; longer views use the whole-file picture. */
export const DETAIL_MAX_SECONDS = 60;
export const DETAIL_MAX_COLS = 4096;

export interface DetailJob {
  /** Sound for each channel (−1 … 1). */
  channels: Float32Array[];
  sampleRate: number;
  /** Time (s) of the first sample. */
  first: number;
  /** The view: start time, length and number of columns. */
  start: number;
  len: number;
  cols: number;
  /** Optional file time (s) of each column's middle, when screen time and file time differ (cut-out time). */
  times?: Float64Array;
}

export interface SpecDetail {
  start: number;
  len: number;
  cols: number;
  sampleRate: number;
  fft: number;
  /** Values per column: fft / 2 + 1 frequency steps (0 Hz upwards), 0–255 like the whole-file picture. */
  bins: number;
  lanes: Uint8Array[];
}

/** Seconds of sound needed before and after the view, so the first and last columns have a full window. */
export function detailPad(sampleRate: number): number {
  return DETAIL_FFT / 2 / sampleRate;
}

export function buildDetail(job: DetailJob): SpecDetail {
  const N = DETAIL_FFT, half = N / 2, bins = half + 1;
  const cols = Math.max(1, Math.min(DETAIL_MAX_COLS, Math.round(job.cols)));
  const fft = new FFT(N);
  const w = fft.window;
  const re = new Float64Array(N), im = new Float64Array(N);
  // A full-scale sine through a Hann window peaks at N / 4 (same scale as the whole-file picture).
  const ref = (N / 4) ** 2;
  const lanes = job.channels.map((ch) => {
    const out = new Uint8Array(cols * bins);
    for (let c = 0; c < cols; c++) {
      const at = job.times && job.times.length === cols ? job.times[c] : job.start + ((c + 0.5) / cols) * job.len;
      const centre = Math.round((at - job.first) * job.sampleRate);
      for (let i = 0; i < N; i++) {
        const s = centre - half + i;
        re[i] = s >= 0 && s < ch.length ? ch[s] * w[i] : 0;
        im[i] = 0;
      }
      fft.transform(re, im);
      const row = c * bins;
      for (let k = 0; k < bins; k++) {
        const db = 10 * Math.log10((re[k] * re[k] + im[k] * im[k]) / ref + 1e-20);
        out[row + k] = Math.max(0, Math.min(255, Math.round(((db - SPEC_FLOOR_DB) / -SPEC_FLOOR_DB) * 255)));
      }
    }
    return out;
  });
  return { start: job.start, len: job.len, cols, sampleRate: job.sampleRate, fft: N, bins, lanes };
}
