// A file's whole sound for Auto sync: mono, −1 … 1, at 4000 a second. With FFmpeg: any format and
// length. Without it: the built-in decoder, for the formats the window plays, up to a size that fits in memory.
import { canPreviewNatively } from '../../shared/media-types.js';
import { api } from '../api.js';
import { ffmpeg } from './ffmpeg-state.js';
import { SYNC_RATE } from '../../core/sync/wave-match.js';

export { SYNC_RATE };
const MAX_BUILTIN_BYTES = 400 * 1024 * 1024;

export async function loadSyncSound(path: string, size: number): Promise<Float32Array | null> {
  if (ffmpeg().found) {
    const r = await api.syncSound(path).catch(() => null);
    if (!r?.data.length) return null;
    const out = new Float32Array(r.data.length);
    for (let i = 0; i < out.length; i++) out[i] = r.data[i] / 32768;
    return out;
  }
  if (!canPreviewNatively(path) || size > MAX_BUILTIN_BYTES) return null;
  try {
    const data = await (await fetch(api.mediaUrl(path))).arrayBuffer();
    // Decoded straight to 8000 a second, then every two samples averaged.
    const b = await new OfflineAudioContext(1, 1, 2 * SYNC_RATE).decodeAudioData(data);
    const n = Math.floor(b.length / 2), out = new Float32Array(n), ch = b.numberOfChannels;
    for (let c = 0; c < ch; c++) {
      const d = b.getChannelData(c);
      for (let i = 0; i < n; i++) out[i] += (d[2 * i] + d[2 * i + 1]) / (2 * ch);
    }
    return out;
  } catch {
    return null;
  }
}
