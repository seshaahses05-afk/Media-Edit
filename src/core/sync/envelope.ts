// Loudness envelope: the average loudness of the sound, a fixed number of times per second.
// Used for the waveform view, spike finding and audio auto-sync.

export const ENVELOPE_RATE = 200;

/** Builds an envelope from mono samples (any numeric range). */
export function envelopeFromSamples(samples: ArrayLike<number>, sampleRate: number, rate = ENVELOPE_RATE): Float32Array {
  const step = sampleRate / rate;
  const n = Math.floor(samples.length / step);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const from = Math.floor(i * step), to = Math.floor((i + 1) * step);
    let sum = 0;
    for (let j = from; j < to; j++) sum += Math.abs(samples[j]);
    out[i] = sum / Math.max(1, to - from);
  }
  return normalise(out);
}

/** Streaming builder, for audio that arrives in pieces (e.g. from FFmpeg). */
export class EnvelopeBuilder {
  private readonly step: number;
  private acc = 0;
  private count = 0;
  private values: number[] = [];

  constructor(sampleRate: number, private readonly rate = ENVELOPE_RATE) {
    this.step = sampleRate / rate;
  }

  push(samples: ArrayLike<number>): void {
    for (let i = 0; i < samples.length; i++) {
      this.acc += Math.abs(samples[i]);
      if (++this.count >= this.step) {
        this.values.push(this.acc / this.count);
        this.acc = 0;
        this.count = 0;
      }
    }
  }

  finish(): Float32Array {
    return normalise(Float32Array.from(this.values));
  }
}

/** Scales so the loudest moment is 1. */
export function normalise(e: Float32Array): Float32Array {
  let max = 0;
  for (let i = 0; i < e.length; i++) if (e[i] > max) max = e[i];
  if (max > 0) for (let i = 0; i < e.length; i++) e[i] /= max;
  return e;
}
