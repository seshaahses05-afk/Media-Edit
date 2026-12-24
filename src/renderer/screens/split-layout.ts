// Split into parts' settings, Reel layout and export jobs, shared by the
// quick window (gallery right-click) and Video edit's Split into parts panel: one set of choices, remembered for the
// next video, so a setting made in one is there in the other.
import { api } from '../api.js';
import type { LastPart } from '../../core/media/split-parts.js';
import type { ExportRequest } from '../../shared/types.js';

export type SplitSpace = 'blur' | 'black' | 'white';
export interface SplitPrefs {
  len: number; last: LastPart; quality: 'fast' | 'exact'; shape: 'orig' | 'reel'; space: SplitSpace;
  title: string; bottom: string; textSize: 's' | 'm' | 'l';
  /** Video edit gives every new In / Out part its own "Part N" text layer. */
  autoText: boolean;
}

const KEY = 'visai.splitParts';
const DEFAULTS: SplitPrefs = { len: 55, last: 'keep', quality: 'fast', shape: 'orig', space: 'blur', title: '', bottom: 'Part {part} of {total}', textSize: 'm', autoText: true };
/** The Reel frame. */
export const SPLIT_W = 1080, SPLIT_H = 1920;
const FONT_PX = { s: 52, m: 68, l: 88 } as const;

export function loadSplitPrefs(): SplitPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<SplitPrefs> & { v?: number };
    // In older projects the bottom box was one text for every part: a fixed one typed there ("Part 3") numbered all parts
    // the same. It goes back to the automatic pattern; each part now has its own bottom text.
    if (raw.v !== 2 && typeof raw.bottom === 'string' && !/\{part\}/i.test(raw.bottom)) delete raw.bottom;
    const { v: _v, ...rest } = raw;
    return { ...DEFAULTS, ...rest };
  } catch { return { ...DEFAULTS }; }
}
export function saveSplitPrefs(p: SplitPrefs): void { try { localStorage.setItem(KEY, JSON.stringify({ ...p, v: 2 })); } catch { /* kept for this time only */ } }

/** Text lines of at most `max` pixels wide (two lines at most, the rest cut with …). */
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  const words = text.split(/\s+/).filter(Boolean), lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(next).width <= max || !cur) cur = next; else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  if (lines.length > 2) { lines.length = 2; lines[1] = `${lines[1]}…`; }
  return lines;
}

/** The picture's height in the Reel frame: fitted, never stretched or cropped. */
export const fittedHeight = (aspect: number): number => Math.min(SPLIT_H, SPLIT_W / (aspect || 16 / 9));

/** The title and the part text in the space above and below the picture (a W × H frame drawn at `scale`). */
export function drawSplitTexts(ctx: CanvasRenderingContext2D, scale: number, aspect: number, top: string, bottom: string, p: SplitPrefs): void {
  const px = FONT_PX[p.textSize] * scale, bar = Math.max(0, (SPLIT_H - fittedHeight(aspect)) / 2) * scale;
  ctx.save();
  ctx.font = `bold ${px}px "Segoe UI", "Nirmala UI", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = p.space === 'white' ? '#111111' : '#FFFFFF';
  ctx.shadowColor = p.space === 'white' ? 'transparent' : 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 8 * scale;
  const put = (text: string, cy: number) => {
    const lines = wrap(ctx, text, SPLIT_W * 0.9 * scale), lh = px * 1.2;
    lines.forEach((l, i) => ctx.fillText(l, (SPLIT_W * scale) / 2, cy + (i - (lines.length - 1) / 2) * lh));
  };
  const area = Math.max(bar, px * 2);
  if (top.trim()) put(top.trim(), area / 2);
  if (bottom.trim()) put(bottom.trim(), SPLIT_H * scale - area / 2);
  ctx.restore();
}

/**
 * The space above and below the picture (black, white or the picture blurred), leaving the picture's place clear;
 * `src` is a still or the playing video. Over the whole frame when `full` (the quick window's preview).
 */
export function drawSplitSpace(ctx: CanvasRenderingContext2D, scale: number, aspect: number, p: SplitPrefs, src: CanvasImageSource | null, srcW: number, srcH: number,
  place?: { x: number; y: number; w: number; h: number }): void {
  const fw = SPLIT_W * scale, fh = SPLIT_H * scale;
  // Where the picture is (where it was moved to, in frame pixels); else fitted in the middle.
  const picH = (place ? place.h : fittedHeight(aspect)) * scale, picW = (place ? place.w : Math.min(SPLIT_W, fittedHeight(aspect) * (aspect || 16 / 9))) * scale;
  const x = place ? place.x * scale : (fw - picW) / 2, y = place ? place.y * scale : (fh - picH) / 2;
  ctx.save();
  // Only the space around the picture.
  ctx.beginPath();
  ctx.rect(0, 0, fw, fh);
  ctx.rect(x + picW, y, -picW, picH);
  ctx.clip('evenodd');
  ctx.fillStyle = p.space === 'white' ? '#FFFFFF' : '#000000';
  ctx.fillRect(0, 0, fw, fh);
  if (src && p.space === 'blur' && srcW && srcH) {
    // Blurred cheaply: drawn small, then spread over the frame.
    const s = Math.max(fw / srcW, fh / srcH);
    ctx.filter = `blur(${Math.max(2, Math.round(20 * scale))}px) brightness(0.8)`;
    ctx.drawImage(src, (fw - srcW * s) / 2, (fh - srcH * s) / 2, srcW * s, srcH * s);
    ctx.filter = 'none';
  }
  ctx.restore();
}

/** A frame (preview or the real 1080 × 1920 text picture): space, picture and texts, or the texts alone. */
export function drawSplitFrame(canvas: HTMLCanvasElement, scale: number, img: HTMLImageElement | null, aspect: number, top: string, bottom: string, p: SplitPrefs, textsOnly: boolean): void {
  canvas.width = Math.round(SPLIT_W * scale); canvas.height = Math.round(SPLIT_H * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!textsOnly) {
    drawSplitSpace(ctx, scale, aspect, p, img, img?.naturalWidth ?? 0, img?.naturalHeight ?? 0);
    const picH = fittedHeight(aspect), picW = Math.min(SPLIT_W, picH * (aspect || 16 / 9)), x = ((SPLIT_W - picW) / 2) * scale, y = ((SPLIT_H - picH) / 2) * scale;
    if (img) ctx.drawImage(img, x, y, picW * scale, picH * scale);
    else { ctx.fillStyle = '#334'; ctx.fillRect(x, y, picW * scale, picH * scale); }
  }
  drawSplitTexts(ctx, scale, aspect, top, bottom, p);
}

/** The texts as a full-frame 1080 × 1920 picture in the temp folder (its path), or null when there are none. */
export async function splitTextPicture(aspect: number, top: string, bottom: string, p: SplitPrefs): Promise<string | null> {
  if (!top.trim() && !bottom.trim()) return null;
  const c = document.createElement('canvas');
  drawSplitFrame(c, 1, null, aspect, top, bottom, p, true);
  return api.writeTempPng(c.toDataURL('image/png')).catch(() => null);
}

/** Reframe's settings for the Reel layout: the whole picture fitted into 9:16, the space as chosen. */
export function splitReframe(p: SplitPrefs, srcW: number, srcH: number): NonNullable<ExportRequest['reframe']> {
  return {
    width: SPLIT_W, height: SPLIT_H, fill: p.space === 'blur' ? 'blur' : p.space === 'black' ? 'black' : 'color', color: '#FFFFFF',
    position: 50, positionY: 50, zoom: 100, rotation: 0, keys: [], motion: { pos: [], scale: [], rot: [] }, smooth: 0, srcW, srcH,
  };
}

/** The text picture laid over the whole frame for `length` seconds from `start`. */
export const splitTextOverlay = (path: string, start: number, length: number): NonNullable<ExportRequest['overlays']>[number] =>
  ({ path, image: true, start, offset: 0, length, x: 50, y: 50, size: 100, opacity: 1, fadeIn: 0, fadeOut: 0 });
