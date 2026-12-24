// Turn copies: the chosen videos are copied, turned, into a "Turned copies" folder next to each; the
// originals are only read, never written. Nothing is re-encoded:
//   - MP4, MOV, M4V, 3GP: the file is copied and the copy's rotation flag set (rotate-in-place.ts, with all its checks);
//   - other videos: the user's FFmpeg repacks the copy as MP4 with the turn as its display rotation (turn-copy.ts).
// A copy is made under a "~turning" name and renamed only when finished and checked; Stop or a failure removes it.
// Free space is checked first; an existing file is never overwritten (" (2)" … instead); one job at a time.
import { ipcMain } from 'electron';
import { createReadStream, createWriteStream, existsSync, mkdirSync, statSync, statfsSync } from 'node:fs';
import { rename, rm } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { basename, dirname, extname, join, parse, parse as parsePath } from 'node:path';
import { IPC } from '../../shared/ipc.js';
import type { FfmpegStatus } from '../../shared/types.js';
import { kindOf } from '../../shared/media-types.js';
import { FLAG_EXTS, addTurn } from '../../core/media/rotation-flag.js';
import { rotateInPlace } from '../jobs/rotate-in-place.js';
import { turnCopy } from '../../services/ffmpeg/turn-copy.js';
import { heavyStart } from '../jobs/heavy.js';
import { probe } from './files.js';

export const TURN_FOLDER = 'Turned copies';
export interface TurnItem { path: string; cw: 90 | 180 | 270 }
export interface TurnResult { made: string[]; failed: Array<{ name: string; why: string }>; cancelled: boolean; folders: string[]; error?: string }

/** A name in `dir` that is not taken: "clip.mp4", then "clip (2).mp4"… */
export function freeName(dir: string, base: string, ext: string, taken: (p: string) => boolean = existsSync): string {
  let p = join(dir, base + ext);
  for (let n = 2; taken(p); n++) p = join(dir, `${base} (${n})${ext}`);
  return p;
}

/** Valid items only: real video files, quarter turns, each once. */
export function cleanItems(items: unknown): TurnItem[] {
  if (!Array.isArray(items)) return [];
  const seen = new Set<string>(), out: TurnItem[] = [];
  for (const x of items.slice(0, 500) as Array<Partial<TurnItem>>) {
    if (!x || typeof x.path !== 'string' || ![90, 180, 270].includes(x.cw as number) || kindOf(basename(x.path)) !== 'video') continue;
    const k = x.path.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ path: x.path, cw: x.cw as 90 | 180 | 270 });
  }
  return out;
}

export function registerTurnCopies(ffmpeg: () => Promise<FfmpegStatus>, journalDir: string, changed: (folder: string) => void): void {
  let running: AbortController | null = null;
  ipcMain.handle(IPC.turnCopiesCancel, () => { running?.abort(); });
  ipcMain.handle(IPC.turnCopiesStart, async (e, raw: unknown): Promise<TurnResult> => {
    const none = (error: string): TurnResult => ({ made: [], failed: [], cancelled: false, folders: [], error });
    if (running) return none('Turned copies are already being made.');
    const items = cleanItems(raw).filter((x) => { try { return statSync(x.path).isFile(); } catch { return false; } });
    if (!items.length) return none('Nothing to copy.');
    const ff = await ffmpeg();
    const canRepack = !!(ff.found && ff.ffmpegPath && ff.caps?.displayRotation !== false);
    // Free space on each drive the copies go to.
    const need = new Map<string, number>();
    for (const x of items) { const d = dirname(x.path); need.set(d, (need.get(d) ?? 0) + statSync(x.path).size); }
    const perRoot = new Map<string, { need: number; dir: string }>();
    for (const [d, n] of need) { const r = parse(d).root.toLowerCase(); const v = perRoot.get(r); perRoot.set(r, { need: (v?.need ?? 0) + n, dir: d }); }
    for (const [, v] of perRoot) {
      try {
        const s = statfsSync(v.dir), free = s.bavail * s.bsize;
        if (free < v.need * 1.05) return none(`Not enough free space on ${parse(v.dir).root}: about ${Math.ceil(v.need / 1e9 * 10) / 10} GB is needed and ${Math.floor(free / 1e9 * 10) / 10} GB is free. Nothing was copied.`);
      } catch { /* unknown: go on */ }
    }
    const abort = new AbortController();
    running = abort;
    const ended = heavyStart();
    const total = items.reduce((a, x) => a + statSync(x.path).size, 0);
    let doneBytes = 0;
    const tell = (name: string, extra = 0) => { if (!e.sender.isDestroyed()) e.sender.send(IPC.turnCopiesProgress, doneBytes + extra, total, name); };
    const result: TurnResult = { made: [], failed: [], cancelled: false, folders: [] };
    try {
      for (const x of items) {
        if (abort.signal.aborted) { result.cancelled = true; break; }
        const name = basename(x.path), size = statSync(x.path).size, flag = FLAG_EXTS.has(extname(x.path).toLowerCase());
        tell(name);
        if (!flag && !canRepack) { result.failed.push({ name, why: 'needs FFmpeg 7 or newer (it is not a format with a rotation flag)' }); doneBytes += size; continue; }
        const folder = join(dirname(x.path), TURN_FOLDER);
        try { mkdirSync(folder, { recursive: true }); } catch (err) { result.failed.push({ name, why: `the folder could not be made: ${(err as Error).message}` }); doneBytes += size; continue; }
        const base = parsePath(name).name, ext = flag ? extname(name) : '.mp4';
        const temp = freeName(folder, `${base}~turning`, ext);
        let why: string | null = null;
        try {
          if (flag) {
            let copied = 0;
            const src = createReadStream(x.path);
            src.on('data', (c: Buffer | string) => { copied += c.length; if (copied % (64 * 1024 * 1024) < c.length) tell(name, copied); });
            await pipeline(src, createWriteStream(temp, { flags: 'wx' }), { signal: abort.signal });
            if (statSync(temp).size !== size) why = 'the copy is not the same size';
            else {
              const r = await rotateInPlace(journalDir, temp, x.cw);
              if (!r.ok) why = r.error ?? 'the turn could not be set';
            }
          } else {
            const src = await probe(x.path).catch(() => null);
            why = await turnCopy(ff.ffmpegPath!, x.path, temp, addTurn(src?.rotation ?? 0, x.cw), abort.signal);
            if (!why) {
              const out = await probe(temp).catch(() => null);
              if (!existsSync(temp) || statSync(temp).size === 0) why = 'FFmpeg made an empty file';
              else if (src?.durationSec && out?.durationSec && Math.abs(src.durationSec - out.durationSec) > 1.5) why = 'the copy is not the same length';
            }
          }
        } catch (err) {
          why = abort.signal.aborted ? 'Stopped.' : (err as Error).message;
        }
        if (why) {
          await rm(temp, { force: true }).catch(() => undefined);
          if (abort.signal.aborted) { result.cancelled = true; break; }
          result.failed.push({ name, why });
        } else {
          const final = freeName(folder, base, ext);
          try { await rename(temp, final); result.made.push(final); if (!result.folders.includes(folder)) result.folders.push(folder); }
          catch (err) { await rm(temp, { force: true }).catch(() => undefined); result.failed.push({ name, why: (err as Error).message }); }
        }
        doneBytes += size;
        tell(name);
      }
    } finally {
      ended();
      running = null;
      for (const f of result.folders) changed(f);
    }
    return result;
  });
}
