// Analyses sound off the window's main thread (used when FFmpeg is not installed and the window
// decoded the sound itself).
import { AudioAnalyser, type AudioAnalysis } from './analysis.js';

export interface SpecJob { channels: Float32Array[]; sampleRate: number }

self.onmessage = (e: MessageEvent<SpecJob>) => {
  const { channels, sampleRate } = e.data;
  const ch = Math.min(2, channels.length);
  const frames = channels[0].length;
  const a = new AudioAnalyser(sampleRate, ch, frames / sampleRate);
  const CHUNK = 1 << 15;
  const buf = new Float32Array(CHUNK * ch);
  for (let f = 0; f < frames; f += CHUNK) {
    const n = Math.min(CHUNK, frames - f);
    for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) buf[i * ch + c] = channels[c][f + i];
    a.push(buf.subarray(0, n * ch));
  }
  const out: AudioAnalysis = a.finish();
  (self as unknown as Worker).postMessage(out);
};
