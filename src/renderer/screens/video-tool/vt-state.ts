// Video tool state that is not tied to the screen: modes, output shapes, remembered choices
// (VIDEO_TAB_SPEC §10) and the per-video marks saved in the app's data folder.
import type { FillMode, OutFormat, SaveMode, VideoMarks } from '../../../shared/types.js';
import { api } from '../../api.js';

/** Cut (trim, or many parts) and Reframe; Trim and Clips became Cut. */
export type ToolMode = 'cut' | 'reframe';
export type RfMode = 'centre' | 'manual' | 'auto';

import type { CutPart } from '../../../core/edit/cut-parts.js';
import type { PartEdit } from '../../../core/reel/part-edit.js';
/** A Cut part, with its own edits once opened in Reel edit. */
export type Clip = Omit<CutPart, 'edit'> & { edit?: PartEdit };
export { mergeParts } from '../../../core/edit/cut-parts.js';

export const FADES: Array<[number, string]> = [[0, 'None'], [0.5, '0.5 s'], [1, '1 s'], [2, '2 s']];
export const CLIP_COLORS = ['#45E397', '#7FB7FF', '#5ED4E0', '#C9A7FF', '#FFCF8A', '#F38BA8'];

export interface RatioDef { id: string; label: string; w: number; h: number }
export const RATIOS: RatioDef[] = [
  // The video's own size: the shape as filmed.
  { id: 'original', label: 'Original', w: 0, h: 0 },
  { id: '9:16', label: 'Reel 9:16', w: 1080, h: 1920 },
  { id: '4:5', label: 'Post 4:5', w: 1080, h: 1350 },
  { id: '1:1', label: 'Square 1:1', w: 1080, h: 1080 },
  { id: '16:9', label: 'Landscape 16:9', w: 1920, h: 1080 },
  { id: 'custom', label: 'Custom', w: 0, h: 0 },
];

export const FORMATS: Array<[OutFormat, string]> = [['same', 'Same as original'], ['h264', 'MP4 · H.264'], ['h265', 'MP4 · H.265'], ['mov', 'MOV']];

/** Choices remembered for next time (§10): fades, save mode, format, ratio, name pattern and a few more. */
export interface Prefs {
  fadeIn: number;
  fadeOut: number;
  save: SaveMode;
  format: OutFormat;
  ratio: string;
  /** Cut's own output shape: Original (as filmed) at first. */
  cutRatio: string;
  customW: number;
  customH: number;
  pattern: string;
  join: 'separate' | 'join';
  /** Video edit's one Export: the whole video (In to Out), each part as its own file, or the parts joined. */
  what: 'whole' | 'each' | 'joined';
  /** Each part: in a new "<video> - parts" folder next to the video. */
  partsFolder: boolean;
  fill: FillMode;
  color: string;
  safeZone: boolean;
  smooth: number;
  /** Auto · follow person: keep two people in frame when they fit. */
  autoBoth: boolean;
}

export const DEFAULT_PREFS: Prefs = {
  fadeIn: 0, fadeOut: 0,
  save: 'fast',            
  format: 'same',
  ratio: '9:16',
  cutRatio: 'original',
  customW: 1080, customH: 1440,
  pattern: '{file}_{number}_{name}',
  join: 'separate',        
  what: 'each',
  partsFolder: true,
  fill: 'crop',            // as in the design; Fit · blur is the first Fit choice
  color: '#FFFFFF',
  safeZone: true,
  smooth: 50,
  autoBoth: true,
};

const oneOf = <T>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);
const numIn = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

export async function loadPrefs(): Promise<Prefs> {
  const r = await api.videoPrefsGet().catch(() => ({} as Record<string, unknown>));
  const d = DEFAULT_PREFS;
  return {
    fadeIn: oneOf(r.fadeIn, FADES.map((f) => f[0]), d.fadeIn),
    fadeOut: oneOf(r.fadeOut, FADES.map((f) => f[0]), d.fadeOut),
    save: oneOf(r.save, ['fast', 'exact'] as const, d.save),
    format: oneOf(r.format, FORMATS.map((f) => f[0]), d.format),
    // One shape: a shape chosen only in Cut's old Output size becomes the one shape, once.
    ratio: oneOf(r.ratio, RATIOS.map((x) => x.id), d.ratio) === 'original' && oneOf(r.cutRatio, RATIOS.map((x) => x.id), 'original') !== 'original'
      ? oneOf(r.cutRatio, RATIOS.map((x) => x.id), d.ratio) : oneOf(r.ratio, RATIOS.map((x) => x.id), d.ratio),
    cutRatio: oneOf(r.cutRatio, RATIOS.map((x) => x.id), d.cutRatio),
    customW: Math.round(numIn(r.customW, 16, 8192, d.customW)),
    customH: Math.round(numIn(r.customH, 16, 8192, d.customH)),
    pattern: typeof r.pattern === 'string' && r.pattern.trim() ? r.pattern.slice(0, 120) : d.pattern,
    join: oneOf(r.join, ['separate', 'join'] as const, d.join),
    what: oneOf(r.what, ['whole', 'each', 'joined'] as const, r.join === 'join' ? 'joined' : d.what),
    partsFolder: typeof r.partsFolder === 'boolean' ? r.partsFolder : d.partsFolder,
    fill: oneOf(r.fill, ['crop', 'blur', 'color', 'black'] as const, d.fill),
    color: typeof r.color === 'string' && /^#[0-9a-f]{6}$/i.test(r.color) ? r.color : d.color,
    safeZone: typeof r.safeZone === 'boolean' ? r.safeZone : d.safeZone,
    smooth: numIn(r.smooth, 0, 100, d.smooth),
    autoBoth: typeof r.autoBoth === 'boolean' ? r.autoBoth : d.autoBoth,
  };
}

let prefsTimer = 0;
export function savePrefs(p: Prefs): void {
  clearTimeout(prefsTimer);
  prefsTimer = window.setTimeout(() => { void api.videoPrefsSet({ ...p }); }, 400);
}

let marksTimer = 0;
let pendingMarks: { path: string; marks: VideoMarks } | null = null;
/** Saves this video's marks a moment after the last change. */
export function saveMarksSoon(path: string, marks: VideoMarks): void {
  clearTimeout(marksTimer);
  pendingMarks = { path, marks };
  marksTimer = window.setTimeout(flushMarks, 600);
}

export function flushMarks(): void {
  clearTimeout(marksTimer);
  if (pendingMarks) void api.videoMarksSave(pendingMarks.path, pendingMarks.marks);
  pendingMarks = null;
}

/** HH:MM:SS for clip rows. */
export function hms(sec: number): string {
  const s = Math.max(0, Math.floor(sec + 1e-6));
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
}

/** "1h 02m", "3m 05s", "12s", or "0.4s" for very short parts. */
export function lengthText(sec: number): string {
  if (sec < 10 && sec % 1 > 0.05) return `${sec.toFixed(1)}s`;
  const t = Math.round(sec);
  const p = (n: number) => String(n).padStart(2, '0');
  if (t >= 3600) return `${Math.floor(t / 3600)}h ${p(Math.floor((t % 3600) / 60))}m`;
  if (t >= 60) return `${Math.floor(t / 60)}m ${p(t % 60)}s`;
  return `${t}s`;
}
