// Editing copies: in Light mode a heavy video (bigger than 1080p, or a codec old
// PCs cannot play smoothly, or a format the window cannot play) gets a small 540p copy made by the user's FFmpeg for
// the preview; exports always read the original. Copies live in the app's own folder, up to 10 GB, oldest out first.
// Pure; tested.

export const COPY_LIMIT = 10 * 1024 ** 3;
/** The copy's picture fits in this box (landscape 960 × 540, upright 540 × 960). */
export const COPY_BOX = 960;

/** Codecs an old PC's processor or graphics chip often cannot play smoothly. */
const HEAVY_CODECS = ['hevc', 'h265', 'prores', 'dnxhd', 'dnxhr', 'av1', 'vp9', 'mpeg2video', 'mjpeg', 'jpeg2000', 'cfhd'];

/** Does this video need an editing copy? (`native`: the window can play its format itself.) */
export function needsCopy(v: { width?: number; height?: number; codec?: string }, native: boolean): boolean {
  if (!v.width || !v.height) return false;
  if (!native) return true;
  if (v.width * v.height > 1920 * 1088) return true;
  const c = (v.codec ?? '').toLowerCase();
  return HEAVY_CODECS.some((k) => c.startsWith(k));
}

/**
 * FFmpeg arguments for a copy: 540p H.264 with a keyframe every 12 frames (quick to jump around in on a slow PC),
 * the first sound track as AAC, the same frame rate and length; FFmpeg's own upright turn is kept in the picture.
 */
export function copyArgs(src: string, out: string): string[] {
  return ['-hide_banner', '-v', 'error', '-nostdin', '-y', '-i', src, '-map', '0:v:0', '-map', '0:a:0?', '-sn', '-dn',
    '-vf', `scale=${COPY_BOX}:${COPY_BOX}:force_original_aspect_ratio=decrease:force_divisible_by=2,format=yuv420p`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24', '-g', '12', '-bf', '0',
    '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-movflags', '+faststart', '-progress', 'pipe:1', '-nostats', out];
}

export type CopyState = 'none' | 'waiting' | 'making' | 'ready' | 'failed';
/** A video's editing copy: not needed or not asked for, waiting, being made (0 … 1), ready, or it could not be made. */
export interface CopyStatus { path: string; state: CopyState; fraction: number }

export interface CopyEntry { key: string; file: string; bytes: number; lastUsed: number }

/** The copies to delete so the rest fit in `limit` bytes (with room for `adding` more): the least used first. */
export function copiesToDrop(list: readonly CopyEntry[], limit = COPY_LIMIT, adding = 0): CopyEntry[] {
  let total = list.reduce((a, c) => a + c.bytes, 0) + adding;
  const out: CopyEntry[] = [];
  for (const c of [...list].sort((a, b) => a.lastUsed - b.lastUsed)) {
    if (total <= limit) break;
    out.push(c);
    total -= c.bytes;
  }
  return out;
}

/**
 * The video's real picture size, upright, for exports and placing. The player may be showing an editing
 * copy (smaller, same shape): then the file's own size is used. Otherwise the player's size, as before.
 */
export function realSize(shown: { w: number; h: number }, file: { width?: number; height?: number; rotation?: number } | null | undefined): { w: number; h: number } | null {
  const turned = file?.rotation === 90 || file?.rotation === 270;
  const fw = (turned ? file?.height : file?.width) ?? 0, fh = (turned ? file?.width : file?.height) ?? 0;
  if (!shown.w || !shown.h) return fw && fh ? { w: fw, h: fh } : null;
  const smaller = fw * fh > shown.w * shown.h * 1.1, sameShape = fw && fh && Math.abs(fw / fh - shown.w / shown.h) < 0.03;
  return smaller && sameShape ? { w: fw, h: fh } : { w: shown.w, h: shown.h };
}
