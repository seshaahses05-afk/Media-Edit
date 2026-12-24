// Per-video marks for the Video tool — trim points, clip list, keyframes.
// One small file per video in the app's own data folder; nothing is written next to the footage.
import { app } from 'electron';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { isObject, readSafe, writeSafe } from './safe-json.js';
import { join } from 'node:path';
import type { VideoMarks } from '../shared/types.js';

// Room for a film cut into thousands of shots (at 1 MB such an edit was silently not saved).
const MAX_BYTES = 64_000_000;

function fileFor(videoPath: string): string {
  const key = process.platform === 'win32' ? videoPath.toLowerCase() : videoPath;
  return join(app.getPath('userData'), 'video-tool', createHash('sha1').update(key).digest('hex') + '.json');
}

export function loadMarks(videoPath: string): VideoMarks | null {
  // A damaged marks file is kept aside and its last good copy used: it was read as "no marks" and overwritten.
  const r = readSafe<{ marks?: VideoMarks } | null>(fileFor(videoPath), (v): v is { marks?: VideoMarks } => isObject(v), null);
  if (r.problem) console.warn(`[marks] ${r.problem === 'restored' ? 'restored from its last good copy' : 'damaged, set aside'}: ${videoPath}`);
  const m = r.value?.marks;
  return m && typeof m === 'object' ? m : null;
}

/**
 * A copy of the video's saved marks as they are now, kept beside them under `tag` (before its texts move onto the
 * tracks); made once — a copy already there is never overwritten. True when the copy is there.
 */
export function keepMarksCopy(videoPath: string, tag: string): boolean {
  if (!/^[a-z0-9-]{1,40}$/.test(tag)) return false;
  const f = fileFor(videoPath), copy = f.replace(/\.json$/, `.${tag}.json`);
  if (existsSync(copy)) return true;
  if (!existsSync(f)) return false;
  try { copyFileSync(f, copy); return true; } catch { return false; }
}

/** Saves the marks; empty marks remove the file. */
export function saveMarks(videoPath: string, marks: VideoMarks | null): void {
  const f = fileFor(videoPath);
  if (!marks || !Object.keys(marks).length) { rmSync(f, { force: true }); rmSync(`${f}.bak`, { force: true }); return; }
  const text = JSON.stringify({ path: videoPath, saved: Date.now(), marks });
  if (text.length > MAX_BYTES) { console.warn(`[marks] too large to save (${text.length} bytes): ${videoPath}`); return; }
  mkdirSync(join(app.getPath('userData'), 'video-tool'), { recursive: true });
  writeSafe(f, text);
}
