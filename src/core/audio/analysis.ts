// Full analysis for the Audio tool (own code): for each channel, a spectrogram and fine waveform
// peaks (lowest and highest sample in each short block), so waveforms stay sharp when zoomed in.
import { SpectrogramBuilder, targetColumns, SPEC_BANDS, SPEC_FLOOR_DB } from './spectrogram.js';

export interface ChannelAnalysis {
  /** cols × bands spectrogram values (0–255), column by column. */
  spec: Uint8Array;
  /** Per block: lowest then highest sample, scaled to −32767 … 32767. */
  peaks: Int16Array;
}

export interface AudioAnalysis {
  sampleRate: number;
  duration: number;
  /** 1 (mono) or 2 (left, right). */
  channels: number;
  cols: number;
  bands: number;
  minHz: number;
  maxHz: number;
  floorDb: number;
  /** Samples per peak block. */
  block: number;
  lanes: ChannelAnalysis[];
  peakDb: number;
  rmsDb: number;
}

/** Samples per waveform block: 64 for normal lengths, more for very long files (about 2 million blocks at most). */
export function peakBlock(seconds: number, sampleRate: number): number {
  return Math.max(64, Math.ceil((seconds * sampleRate) / 2_000_000));
}

class PeaksBuilder {
  private out: number[] = [];
  private lo = 1;
  private hi = -1;
  private n = 0;
  constructor(private readonly block: number) {}
  push(s: number): void {
    if (s < this.lo) this.lo = s;
    if (s > this.hi) this.hi = s;
    if (++this.n === this.block) this.flush();
  }
  flush(): void {
    if (!this.n) return;
    this.out.push(Math.round(Math.max(-1, this.lo) * 32767), Math.round(Math.min(1, this.hi) * 32767));
    this.lo = 1; this.hi = -1; this.n = 0;
  }
  finish(): Int16Array { this.flush(); return Int16Array.from(this.out); }
}

export class AudioAnalyser {
  private readonly specs: SpectrogramBuilder[];
  private readonly peaks: PeaksBuilder[];
  private readonly block: number;
  private readonly scratch: Float32Array[];
  private frames = 0;
  private peak = 0;
  private sumSq = 0;

  constructor(readonly sampleRate: number, readonly channels: number, expectedSeconds: number) {
    const seconds = expectedSeconds > 0 ? expectedSeconds : 600;
    this.block = peakBlock(seconds, sampleRate);
    this.specs = Array.from({ length: channels }, () => new SpectrogramBuilder(sampleRate, seconds, targetColumns(seconds), SPEC_BANDS));
    this.peaks = Array.from({ length: channels }, () => new PeaksBuilder(this.block));
    this.scratch = Array.from({ length: channels }, () => new Float32Array(0));
  }

  /** Feeds interleaved samples (−1 … 1): L R L R … for stereo. */
  push(interleaved: ArrayLike<number>): void {
    const ch = this.channels;
    const frames = Math.floor(interleaved.length / ch);
    for (let c = 0; c < ch; c++) if (this.scratch[c].length < frames) this.scratch[c] = new Float32Array(frames);
    for (let f = 0; f < frames; f++) {
      for (let c = 0; c < ch; c++) {
        const s = interleaved[f * ch + c];
        this.scratch[c][f] = s;
        this.peaks[c].push(s);
        const a = s < 0 ? -s : s;
        if (a > this.peak) this.peak = a;
        this.sumSq += s * s;
      }
    }
    for (let c = 0; c < ch; c++) this.specs[c].push(this.scratch[c].subarray(0, frames));
    this.frames += frames;
  }

  finish(): AudioAnalysis {
    const parts = this.specs.map((s) => s.finish());
    const cols = Math.min(...parts.map((p) => p.cols));
    const toDb = (v: number) => (v > 0 ? Math.round(20 * Math.log10(v) * 10) / 10 : -Infinity);
    return {
      sampleRate: this.sampleRate, duration: this.frames / this.sampleRate, channels: this.channels,
      cols, bands: parts[0].bands, minHz: parts[0].minHz, maxHz: parts[0].maxHz, floorDb: SPEC_FLOOR_DB, block: this.block,
      lanes: parts.map((p, c) => ({ spec: p.data.subarray(0, cols * p.bands), peaks: this.peaks[c].finish() })),
      peakDb: toDb(this.peak),
      rmsDb: toDb(Math.sqrt(this.sumSq / Math.max(1, this.frames * this.channels))),
    };
  }
}
