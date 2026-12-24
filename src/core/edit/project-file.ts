// Media Edit project files: one small file (.visai) holding a whole edit — Video edit,
// Reel edit and Reframe together — for one opened video: the timeline and tracks, parts, reels, framing, captions,
// sound fixes, the Project panel. Media files are not copied, only where they are; the
// originals are never changed. Plain text (JSON), read back with every field checked.
import type { VideoMarks } from '../../shared/types.js';

export const PROJECT_EXT = '.visai';
export const PROJECT_FORMAT = 'visai-project';
export const PROJECT_VERSION = 1;
/** Projects bigger than this are not read (a sign the file is not a project). */
export const PROJECT_MAX_BYTES = 20_000_000;
export const RECENT_MAX = 10;

export interface ProjectData { video: string; marks: VideoMarks }

/** The file's text. */
export function projectText(d: ProjectData, savedIso: string, appName: string): string {
  return JSON.stringify({ format: PROJECT_FORMAT, version: PROJECT_VERSION, app: appName, saved: savedIso, video: d.video, marks: d.marks }, null, 1);
}

/** The project in a file's text, or why it cannot be opened. */
export function readProject(text: string): { ok: true; data: ProjectData; saved: number } | { ok: false; error: string } {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { ok: false, error: 'This file is damaged or is not a Media Edit project.' }; }
  const o = raw as { format?: unknown; version?: unknown; video?: unknown; marks?: unknown; saved?: unknown };
  if (!o || typeof o !== 'object' || o.format !== PROJECT_FORMAT) return { ok: false, error: 'This file is not a Media Edit project.' };
  if (typeof o.version !== 'number' || o.version > PROJECT_VERSION) return { ok: false, error: 'This project was saved by a newer Media Edit. Update the app to open it.' };
  if (typeof o.video !== 'string' || !o.video.trim()) return { ok: false, error: 'This project names no video: it is damaged.' };
  if (!o.marks || typeof o.marks !== 'object' || Array.isArray(o.marks)) return { ok: false, error: 'This project holds no edit: it is damaged.' };
  const saved = typeof o.saved === 'string' ? Date.parse(o.saved) : NaN;
  return { ok: true, data: { video: o.video, marks: o.marks as VideoMarks }, saved: Number.isFinite(saved) ? saved : 0 };
}

const ABS = /^(?:[a-zA-Z]:[\\/]|\\\\)/;
const lower = (p: string) => p.replace(/\//g, '\\').toLowerCase();

/**
 * The media files a project uses: the video and every other file named in its edit (clips on the tracks, photos,
 * music, Project panel files) — not the app's own working files under `internalRoot` (fixed sounds and the like).
 */
export function mediaPaths(d: ProjectData, internalRoot: string): string[] {
  const seen = new Map<string, string>(), inner = lower(internalRoot);
  const add = (s: string) => { const k = lower(s); if (ABS.test(s) && /\.[a-z0-9]{2,5}$/i.test(s) && !k.startsWith(inner) && !seen.has(k)) seen.set(k, s); };
  add(d.video);
  const walk = (v: unknown, depth: number): void => {
    if (depth > 12) return;
    if (typeof v === 'string') add(v);
    else if (Array.isArray(v)) for (const x of v) walk(x, depth + 1);
    else if (v && typeof v === 'object') for (const x of Object.values(v)) walk(x, depth + 1);
  };
  walk(d.marks, 0);
  return [...seen.values()];
}

/** The project with files moved: every place naming an old path (any case, / or \) names the new one. */
export function relocate(d: ProjectData, moved: Readonly<Record<string, string>>): ProjectData {
  const map = new Map(Object.entries(moved).map(([a, b]) => [lower(a), b]));
  if (!map.size) return d;
  const fix = (v: unknown, depth: number): unknown => {
    if (depth > 12) return v;
    if (typeof v === 'string') return map.get(lower(v)) ?? v;
    if (Array.isArray(v)) return v.map((x) => fix(x, depth + 1));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fix(x, depth + 1)]));
    return v;
  };
  return { video: fix(d.video, 0) as string, marks: fix(d.marks, 0) as VideoMarks };
}

/** The recent list with `path` first (once, any case), at most RECENT_MAX. */
export function pushRecent(list: readonly string[], path: string): string[] {
  return [path, ...list.filter((p) => lower(p) !== lower(path))].slice(0, RECENT_MAX);
}

/** A project's name: its file name without .visai. */
export function projectName(path: string): string {
  const n = path.split(/[\\/]/).pop() ?? path;
  return n.toLowerCase().endsWith(PROJECT_EXT) ? n.slice(0, -PROJECT_EXT.length) : n;
}
