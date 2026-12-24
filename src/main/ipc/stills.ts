// Snapshot under every preview: one frame of a video at its full size, taken by the
// user's FFmpeg from the original file — used when the window only has a smaller picture (an editing copy).
import { spawn } from 'node:child_process';
import { ipcMain } from 'electron';
import { IPC } from '../../shared/ipc.js';
import type { FfmpegStatus } from '../../shared/types.js';

/** The frame at `t` seconds as a PNG data URL, or null. */
function grab(ffmpegPath: string, file: string, t: number): Promise<string | null> {
  return new Promise((resolve) => {
    const p = spawn(ffmpegPath, ['-hide_banner', '-v', 'error', '-nostdin', '-ss', String(Math.max(0, t)), '-i', file,
      '-frames:v', '1', '-an', '-f', 'image2pipe', '-c:v', 'png', 'pipe:1'], { windowsHide: true });
    const chunks: Buffer[] = [];
    p.stdout.on('data', (c: Buffer) => chunks.push(c));
    p.stderr.resume();
    p.on('error', () => resolve(null));
    p.on('close', (code) => resolve(code === 0 && chunks.length ? `data:image/png;base64,${Buffer.concat(chunks).toString('base64')}` : null));
  });
}

export function registerStills(ffmpeg: () => Promise<FfmpegStatus>): void {
  ipcMain.handle(IPC.grabStill, async (_e, file: unknown, t: unknown) => {
    const ff = await ffmpeg();
    if (!ff.ffmpegPath || typeof file !== 'string' || typeof t !== 'number' || !Number.isFinite(t)) return null;
    return grab(ff.ffmpegPath, file, t);
  });
}
