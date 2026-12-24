// Reads a file's sound for the frequency view (Audio tool): with the user's FFmpeg for
// any format, or, without it, decoded by the window itself for common formats. The maths runs off the main thread.
import type { AudioAnalysis } from '../../core/audio/analysis.js';
import type { SpecJob } from '../../core/audio/spec-worker.js';
import { canPreviewNatively } from '../../shared/media-types.js';
import { api } from '../api.js';
import { ffmpeg } from './ffmpeg-state.js';

const MAX_BUILTIN_BYTES = 400 * 1024 * 1024;

/** 'needs-ffmpeg' when this format can only be read with FFmpeg and it is not installed. */
export async function loadAudioAnalysis(path: string, name: string, size: number, seconds: number): Promise<AudioAnalysis | null | 'needs-ffmpeg'> {
  if (ffmpeg().found) return api.audioSpectrogram(path, seconds).catch(() => null);
  if (!canPreviewNatively(name) || (size || 0) > MAX_BUILTIN_BYTES) return 'needs-ffmpeg';
  return builtinAnalysis(path);
}

async function builtinAnalysis(path: string): Promise<AudioAnalysis | null> {
  try {
    const bytes = await (await fetch(api.mediaUrl(path))).arrayBuffer();
    const buf = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(bytes);
    const channels = Array.from({ length: Math.min(2, buf.numberOfChannels) }, (_x, c) => buf.getChannelData(c).slice());
    const w = new Worker(new URL('../../core/audio/spec-worker.js', import.meta.url), { type: 'module' });
    return await new Promise<AudioAnalysis | null>((res) => {
      w.onmessage = (e: MessageEvent<AudioAnalysis>) => { res(e.data); w.terminate(); };
      w.onerror = () => { res(null); w.terminate(); };
      const job: SpecJob = { channels, sampleRate: buf.sampleRate };
      w.postMessage(job, channels.map((c) => c.buffer));
    });
  } catch {
    return null;
  }
}
