// Export page: a whole video or sound file saved again as a new file — the same
// video copied (no quality loss), re-encoded as H.264 / H.265 / MOV at its size or smaller (1080p, 720p) and a
// quality, or only its sound as MP3, WAV or AAC. Pure; used by edit.ts and needs.ts.
import type { ConvertOptions, ExportRequest } from '../../shared/types.js';
import { num } from './filter-text.js';

type Info = { hasVideo?: boolean; ext: string };

const HEAD = ['-hide_banner', '-v', 'error', '-nostdin', '-y'];
const TAIL = ['-progress', 'pipe:1', '-nostats'];
const CRF = { high: [18, 20], medium: [23, 26], small: [28, 30] } as const;
const AUDIO_KBPS = { high: 320, medium: 192, small: 128 } as const;

/** Is the new file only sound (a sound file, or a video saved as Sound only)? */
export const soundOnly = (c: ConvertOptions, info: Info) => !info.hasVideo || c.video === 'audio';

/** Extension of the new file. */
export function convertExt(c: ConvertOptions, info: Info): string {
  if (soundOnly(c, info)) return c.audio === 'mp3' ? '.mp3' : c.audio === 'wav' ? '.wav' : '.m4a';
  if (c.video === 'mov') return '.mov';
  if (c.video === 'same') return info.ext.toLowerCase() || '.mp4';
  return '.mp4';
}

function soundArgs(c: ConvertOptions): string[] {
  if (c.audio === 'wav') return ['-c:a', 'pcm_s16le'];
  if (c.audio === 'mp3') return ['-c:a', 'libmp3lame', '-b:a', `${AUDIO_KBPS[c.quality]}k`];
  return ['-c:a', 'aac', '-b:a', `${AUDIO_KBPS[c.quality]}k`];
}

/** Only ever smaller: the short side becomes `height` (1080 or 720) when it is bigger; the shape stays. */
export function scaleFilter(height: number): string {
  return `scale=w='if(gte(iw,ih),-2,min(${height},iw))':h='if(gte(iw,ih),min(${height},ih),-2)'`;
}

/** The FFmpeg command for one file; `seconds` is its length (for the progress bar). */
export function convertStep(req: ExportRequest, info: Info, out: string): { args: string[]; seconds: number } {
  const c = req.convert!, seconds = Math.max(0, req.segments[0]?.end ?? 0);
  const fast = out.toLowerCase().endsWith('.mp4') || out.toLowerCase().endsWith('.mov') || out.toLowerCase().endsWith('.m4a') ? ['-movflags', '+faststart'] : [];
  if (soundOnly(c, info)) {
    return { seconds, args: [...HEAD, '-i', req.source, '-vn', '-map', '0:a:0', ...soundArgs(c), '-map_metadata', '0', ...fast, ...TAIL, out] };
  }
  if (c.video === 'same' && c.noAudio) {
    // Video only: the picture copied as it is (no re-encoding), no sound.
    return { seconds, args: [...HEAD, '-i', req.source, '-map', '0:v:0', '-c', 'copy', '-an', '-map_metadata', '0', ...fast, ...TAIL, out] };
  }
  if (c.video === 'same') {
    return { seconds, args: [...HEAD, '-i', req.source, '-map', '0:v:0', '-map', '0:a?', '-c', 'copy', '-map_metadata', '0', ...fast, ...TAIL, out] };
  }
  const h265 = c.video === 'h265', crf = CRF[c.quality][h265 ? 1 : 0];
  const video = h265 ? ['-c:v', 'libx265', '-crf', num(crf), '-preset', 'medium', '-tag:v', 'hvc1'] : ['-c:v', 'libx264', '-crf', num(crf), '-preset', 'medium'];
  return {
    seconds,
    args: [...HEAD, '-i', req.source, '-map', '0:v:0', '-map', '0:a?', ...(c.height ? ['-vf', scaleFilter(c.height)] : []), ...video, '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', `${AUDIO_KBPS[c.quality]}k`, '-map_metadata', '0', '-map_chapters', '-1', ...fast, ...TAIL, out],
  };
}

/** For the export queue, e.g. "MP4 · H.264 · 1080p · High", "MOV · same video", "MP3 · 192 kbps". */
export function describeConvert(c: ConvertOptions, info: Info): string {
  const ext = convertExt(c, info).slice(1).toUpperCase();
  const q = c.quality[0].toUpperCase() + c.quality.slice(1);
  if (soundOnly(c, info)) return c.audio === 'wav' ? `${ext} · PCM 16-bit` : `${ext} · ${AUDIO_KBPS[c.quality]} kbps`;
  if (c.video === 'same') return c.noAudio ? `${ext} · same video, no sound` : `${ext} · same video`;
  return `${ext} · ${c.video === 'h265' ? 'H.265' : 'H.264'} · ${c.height ? `${c.height}p` : 'original size'} · ${q}`;
}

/** Encoders and filters this export needs from the user's FFmpeg. */
export function convertNeeds(c: ConvertOptions, info: Info, hasAudio: boolean): { encoders: string[]; filters: string[] } {
  if (soundOnly(c, info)) return { encoders: c.audio === 'mp3' ? ['libmp3lame'] : c.audio === 'aac' ? ['aac'] : [], filters: [] };
  if (c.video === 'same') return { encoders: [], filters: [] };
  return { encoders: [c.video === 'h265' ? 'libx265' : 'libx264', ...(hasAudio ? ['aac'] : [])], filters: c.height ? ['scale'] : [] };
}
