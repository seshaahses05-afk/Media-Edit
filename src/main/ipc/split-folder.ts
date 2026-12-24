// Split into parts: the "<video> - parts" folder next to the video (" (2)"… when the name is taken,
// never an existing folder), after checking there is room for the parts. The path comes from the window, so it is
// checked: a real video file on this PC.
import { ipcMain } from 'electron';
import { existsSync, mkdirSync, statSync, statfsSync } from 'node:fs';
import { basename, dirname, join, parse } from 'node:path';
import { IPC } from '../../shared/ipc.js';
import { kindOf } from '../../shared/media-types.js';

export function splitFolderName(dir: string, base: string, taken: (p: string) => boolean = existsSync): string {
  let p = join(dir, `${base} - parts`);
  for (let n = 2; taken(p); n++) p = join(dir, `${base} - parts (${n})`);
  return p;
}

export function registerSplitFolder(): void {
  ipcMain.handle(IPC.splitFolder, (_e, video: unknown, needBytes: unknown): { folder?: string; error?: string } => {
    if (typeof video !== 'string' || kindOf(basename(video)) !== 'video') return { error: 'That is not a video.' };
    try { if (!statSync(video).isFile()) return { error: 'The video was not found.' }; } catch { return { error: 'The video was not found.' }; }
    const dir = dirname(video), need = Number(needBytes) > 0 ? Number(needBytes) : 0;
    try {
      const s = statfsSync(dir), free = s.bavail * s.bsize;
      if (need && free < need * 1.1) return { error: `Not enough free space on ${parse(dir).root}: about ${Math.ceil(need / 1e8) / 10} GB is needed and ${Math.floor(free / 1e8) / 10} GB is free. Nothing was exported.` };
    } catch { /* unknown: go on */ }
    const folder = splitFolderName(dir, parse(video).name);
    try { mkdirSync(folder); } catch (err) { return { error: `The folder could not be made: ${(err as Error).message}` }; }
    return { folder };
  });
}
