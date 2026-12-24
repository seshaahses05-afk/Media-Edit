// Estimated file size of an export output, shown under the settings. Exact for set bitrates and PCM
// sound; an estimate for quality-based and fixed-profile codecs, from typical data rates scaled by picture size and
// frame rate. Pure.
import { AUDIO_CODECS, formatDef } from './formats.js';
import { crfFor, type EncodeSource } from './args.js';
import type { EncodeSettings } from './settings.js';

/** Typical Mbps at 1920 × 1080, 29.97 fps (public data-rate tables). */
const FIXED_1080: Record<string, number> = {
  prores_proxy: 45, prores_lt: 102, prores_422: 147, prores_hq: 220, prores_4444: 330,
  dnxhr_lb: 36, dnxhr_sq: 116, dnxhr_hq: 176, dnxhr_hqx: 176, dnxhr_444: 352,
  xdcam422: 50, qtrle: 400, png: 600, raw: 1492, gif: 40,
  img_png: 600, img_jpeg: 100, img_tiff: 1492, img_dpx: 2486, img_exr: 2980, img_targa: 1492, img_bmp: 1492, img_gif: 300,
};

/** The output picture size and frame rate. */
export function outputShape(s: EncodeSettings, src: EncodeSource): { w: number; h: number; fps: number } {
  const v = s.video;
  if (v.codec === 'dvd') return { w: 720, h: v.tv === 'pal' ? 576 : 480, fps: v.tv === 'pal' ? 25 : 29.97 };
  const sw = src.width || 1920, sh = src.height || 1080;
  const w = v.width || (v.height ? Math.round((sw * v.height) / sh) : sw);
  const h = v.height || (v.width ? Math.round((sh * v.width) / sw) : sh);
  return { w, h, fps: v.fps || src.fps || 25 };
}

/** Bytes for `seconds` of output (null when there is nothing to estimate). */
export function estimateBytes(s: EncodeSettings, src: EncodeSource, seconds: number): number | null {
  if (!(seconds > 0)) return null;
  const f = formatDef(s.format), v = s.video;
  let mbps = 0;
  if (f.kind !== 'audio' && s.exportVideo && src.hasVideo) {
    const { w, h, fps } = outputShape(s, src);
    const scale = ((w * h) / (1920 * 1080)) * (fps / 29.97);
    if (f.kind === 'sequence' && !v.sequence) return ((FIXED_1080[v.codec] ?? 200) * 1e6 / 8 / 29.97) * ((w * h) / (1920 * 1080));
    if (FIXED_1080[v.codec]) mbps += FIXED_1080[v.codec] * (v.codec === 'xdcam422' ? 1 : scale);
    // About 10 Mbps at 1080p30 for quality 80 (CRF 19); every 6 CRF steps halve it; HEVC needs about 60 %.
    else if (v.rate === 'quality') mbps += 10 * scale * Math.pow(2, (19 - crfFor(v.quality)) / 6) * (v.codec === 'hevc' ? 0.6 : 1);
    else mbps += v.codec === 'dvd' ? Math.min(v.target, 9.8) : v.target;
  }
  if (f.audio.length && s.exportAudio && src.hasAudio) {
    const a = s.audio, c = AUDIO_CODECS[a.codec];
    const ch = a.channels === 'mono' ? 1 : a.channels === '5.1' ? 6 : 2;
    mbps += c.pcm ? ((a.rate || 48000) * (a.codec.includes('24') ? 24 : 16) * ch) / 1e6 : a.kbps / 1000;
  }
  return mbps > 0 ? (mbps * 1e6 / 8) * seconds : null;
}

/** "133 MB", "1.4 GB". */
export function sizeText(bytes: number | null): string {
  if (bytes === null) return '—';
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}
