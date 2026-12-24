// Puts back a turn an older version wrote into a video file (rotate-in-place.ts has the safeguards). Every window
// hears that the file changed, so thumbnails and details are read again.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ipcMain } from 'electron';
import { IPC } from '../../shared/ipc.js';
import type { FfmpegStatus } from '../../shared/types.js';
import { canUndoRotation, repairRotations, undoRotation } from '../jobs/rotate-in-place.js';

export function registerRotateFile(ffmpeg: () => Promise<FfmpegStatus>, keepRoot: string, changed: (path: string) => void): void {
  const dir = join(keepRoot, 'rotation-journal');
  // A change cut off by a power cut or crash is finished or put back first.
  void repairRotations(dir).then((paths) => { for (const p of paths) changed(p); });
  const ok = (path: unknown): path is string => typeof path === 'string' && existsSync(path);
  // Originals are never written, so there is no "turn the original" here any more (Save turned copy makes a
  // copy through Turn copies); only a turn written by an older version can be put back.
  ipcMain.handle(IPC.fileRotateUndo, async (_e, path: unknown) => {
    if (!ok(path)) return { ok: false, error: 'The file could not be found.' };
    const r = await undoRotation(dir, path);
    if (r.ok) changed(path);
    return r;
  });
  ipcMain.handle(IPC.fileRotateCanUndo, async (_e, path: unknown) => ok(path) && canUndoRotation(dir, path));
}
