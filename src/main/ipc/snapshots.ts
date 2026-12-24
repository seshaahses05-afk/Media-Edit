// Snapshot all: a new folder for the pictures (" (2)" … when the name is taken, nothing is ever
// overwritten), free space checked first; one job at a time; the window that asked hears the progress and can stop it.
import { ipcMain } from 'electron';
import { existsSync, mkdirSync, readdirSync, rmSync, statfsSync } from 'node:fs';
import { join } from 'node:path';
import { IPC } from '../../shared/ipc.js';
import type { FfmpegStatus, SnapshotsResult } from '../../shared/types.js';
import { saveSnapshots, type SnapItem } from '../../services/ffmpeg/snapshots.js';
import { heavyStart } from '../jobs/heavy.js';

const SAFE = /^[^\\/:*?"<>|]+\.jpg$/i;
const none = (error: string): SnapshotsResult => ({ saved: 0, failed: [], cancelled: false, error });

export function registerSnapshots(ffmpeg: () => Promise<FfmpegStatus>): void {
  let running: AbortController | null = null;
  ipcMain.handle(IPC.snapshotsSave, async (e, file: unknown, parent: unknown, name: unknown, items: unknown, bytes: unknown): Promise<SnapshotsResult> => {
    if (running) return none('Snapshots are already being saved.');
    if (typeof file !== 'string' || typeof parent !== 'string' || typeof name !== 'string' || /[\\/:*?"<>|]/.test(name) || !Array.isArray(items) || !items.length) return none('Nothing to save.');
    const list = items as SnapItem[];
    if (list.some((x) => typeof x?.t !== 'number' || !Number.isFinite(x.t) || typeof x.name !== 'string' || !SAFE.test(x.name))) return none('Nothing to save.');
    const ff = await ffmpeg();
    if (!ff.found || !ff.ffmpegPath) return none('FFmpeg is not installed.');
    if (!existsSync(parent)) return none('That folder is not there any more.');
    try {
      const s = statfsSync(parent), free = s.bavail * s.bsize, need = (Number(bytes) || 0) * 1.2;
      if (free < need) return none(`Not enough free space: about ${Math.ceil(need / 1e6)} MB is needed and ${Math.floor(free / 1e6)} MB is free.`);
    } catch { /* unknown: go on */ }
    let folder = join(parent, name);
    for (let n = 2; existsSync(folder); n++) folder = join(parent, `${name} (${n})`);
    try { mkdirSync(folder); } catch (err) { return none(`The folder could not be made: ${(err as Error).message}`); }
    const abort = new AbortController();
    running = abort;
    const ended = heavyStart();
    try {
      const r = await saveSnapshots(ff.ffmpegPath, file, folder, list, (d, t) => { if (!e.sender.isDestroyed()) e.sender.send(IPC.snapshotsProgress, d, t); }, abort.signal);
      // Stopped before any picture: no empty folder left behind.
      if (!r.saved && !readdirSync(folder).length) { rmSync(folder, { recursive: true, force: true }); return r; }
      return { ...r, folder };
    } finally {
      ended();
      running = null;
    }
  });
  ipcMain.handle(IPC.snapshotsCancel, () => { running?.abort(); });
}
