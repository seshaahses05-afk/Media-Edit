// Applies spectral edits and DeNoise to the samples on screen off the window's main thread (Audio tool preview).
import { applyDenoise, type DenoiseOp } from './denoise.js';
import { applyEdits, type SpecEdit } from './spectral-edit.js';

export interface EditJob { channels: Float32Array[]; startSample: number; sampleRate: number; edits: SpecEdit[]; denoise: DenoiseOp[] }

self.onmessage = (e: MessageEvent<EditJob>) => {
  const { channels, startSample, sampleRate, edits, denoise } = e.data;
  applyEdits(channels, startSample, sampleRate, edits);
  // DeNoise after the spectral edits, as when saving.
  if (denoise.length) applyDenoise(channels, startSample, sampleRate, denoise);
  (self as unknown as Worker).postMessage(channels, channels.map((c) => c.buffer));
};
