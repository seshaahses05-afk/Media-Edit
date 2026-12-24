// Audio tile waveforms: about 200 loudness peaks for a sound file, made from its sound read as low
// quality mono, and the small record kept for it in the app's data folder. Pure (no files, no FFmpeg).

export const PEAK_BINS = 200;
/** Short blocks first (100 a second: even a 2-second sound gets 200 bars; an hour is 360,000 small numbers). */
const BLOCKS_PER_SECOND = 100;

/** Streaming: push 16-bit samples as they arrive, then finish() gives the peaks. */
export class PeakBuilder {
  private readonly step: number;
  private blocks: number[] = [];
  private max = 0;
  private count = 0;

  constructor(sampleRate: number) {
    this.step = Math.max(1, Math.round(sampleRate / BLOCKS_PER_SECOND));
  }

  push(samples: ArrayLike<number>): void {
    for (let i = 0; i < samples.length; i++) {
      const v = Math.abs(samples[i]);
      if (v > this.max) this.max = v;
      if (++this.count >= this.step) { this.blocks.push(this.max); this.max = 0; this.count = 0; }
    }
  }

  /** Peaks 0–1, scaled so the loudest is 1; empty when there was no sound at all. */
  finish(bins = PEAK_BINS): number[] {
    if (this.count) { this.blocks.push(this.max); this.max = 0; this.count = 0; }
    return reducePeaks(this.blocks, bins);
  }
}

/** Cuts any number of block peaks down to `bins` (the loudest of each part), scaled so the loudest is 1. */
export function reducePeaks(blocks: ArrayLike<number>, bins = PEAK_BINS): number[] {
  const n = blocks.length;
  if (!n) return [];
  const count = Math.min(bins, n);
  const out = new Array<number>(count).fill(0);
  for (let b = 0; b < count; b++) {
    const from = Math.floor((b * n) / count), to = Math.max(from + 1, Math.floor(((b + 1) * n) / count));
    for (let i = from; i < to; i++) if (blocks[i] > out[b]) out[b] = blocks[i];
  }
  const top = Math.max(...out);
  return out.map((v) => (top > 0 ? Math.round((v / top) * 100) / 100 : 0));
}

/** What is kept per audio file: whole percent values keep it under 1 KB. */
export interface PeakRecord { path: string; size: number; modified: number; peaks: number[] }

export function toRecord(path: string, size: number, modified: number, peaks: readonly number[]): PeakRecord {
  return { path, size, modified: Math.round(modified), peaks: peaks.map((p) => Math.round(Math.min(1, Math.max(0, p)) * 100)) };
}

/** The peaks of a kept record (0–1), or null when it is damaged or the file changed since (size or modified time). */
export function peaksFromRecord(raw: unknown, size: number, modified: number): number[] | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<PeakRecord>;
  if (r.size !== size || r.modified !== Math.round(modified)) return null;
  if (!Array.isArray(r.peaks) || !r.peaks.length || r.peaks.length > PEAK_BINS) return null;
  if (!r.peaks.every((p) => Number.isInteger(p) && p >= 0 && p <= 100)) return null;
  return r.peaks.map((p) => p / 100);
}
