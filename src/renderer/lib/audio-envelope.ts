// Reads a file's sound as a loudness envelope (Multicam waveforms and auto-sync).
// With FFmpeg: any format, any length. Without FFmpeg: the built-in decoder, for
// common formats up to a size that fits comfortably in memory.
import { ENVELOPE_RATE, envelopeFromSamples } from '../../core/sync/envelope.js';
import { canPreviewNatively } from '../../shared/media-types.js';
import type { Envelope } from '../../shared/types.js';
import { api } from '../api.js';
import { ffmpeg } from './ffmpeg-state.js';

export const HIGH_PITCH_HZ = 2000;
const MAX_BUILTIN_BYTES = 400 * 1024 * 1024;

export type EnvelopeResult =
  | { ok: true; envelope: Envelope }
  | { ok: false; reason: 'needs-ffmpeg' | 'no-audio' };

export async function loadEnvelope(path: string, name: string, size: number, highPitch: boolean): Promise<EnvelopeResult> {
  if (ffmpeg().found) {
    const env = await api.ffmpegEnvelope(path, ENVELOPE_RATE, highPitch ? HIGH_PITCH_HZ : undefined);
    if (env && env.values.length) return { ok: true, envelope: env };
    return { ok: false, reason: 'no-audio' };
  }
  if (!canPreviewNatively(name) || size > MAX_BUILTIN_BYTES) return { ok: false, reason: 'needs-ffmpeg' };
  try {
    const data = await (await fetch(api.mediaUrl(path))).arrayBuffer();
    const decoded = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(data);
    const buffer = highPitch ? await highPass(decoded) : decoded;
    return { ok: true, envelope: { rate: ENVELOPE_RATE, values: envelopeFromSamples(mono(buffer), buffer.sampleRate) } };
  } catch {
    return { ok: false, reason: 'no-audio' };
  }
}

function mono(b: AudioBuffer): Float32Array {
  if (b.numberOfChannels === 1) return b.getChannelData(0);
  const out = new Float32Array(b.length);
  for (let c = 0; c < b.numberOfChannels; c++) {
    const d = b.getChannelData(c);
    for (let i = 0; i < d.length; i++) out[i] += d[i] / b.numberOfChannels;
  }
  return out;
}

async function highPass(b: AudioBuffer): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(1, b.length, b.sampleRate);
  const src = ctx.createBufferSource();
  src.buffer = b;
  const filter = ctx.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.value = HIGH_PITCH_HZ;
  src.connect(filter).connect(ctx.destination);
  src.start();
  return ctx.startRendering();
}
