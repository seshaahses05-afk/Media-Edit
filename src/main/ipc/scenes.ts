// Scene split: one video at a time is read for its camera cuts; the window that asked hears the
// progress and can stop it. Heavy work: in Light mode other background work waits.
import { ipcMain } from 'electron';
import { IPC } from '../../shared/ipc.js';
import type { FfmpegStatus } from '../../shared/types.js';
import { ffmpegSceneScan, type SceneScanResult } from '../../services/ffmpeg/scene-scan.js';
import { heavyStart } from '../jobs/heavy.js';

export function registerScenes(ffmpeg: () => Promise<FfmpegStatus>, info: (path: string) => Promise<{ fps: number; duration: number }>): void {
  let running: AbortController | null = null;
  ipcMain.handle(IPC.sceneScan, async (e, file: unknown): Promise<SceneScanResult> => {
    if (typeof file !== 'string') return { ok: false, cancelled: false, cuts: [], seconds: 0, error: 'No video.' };
    const ff = await ffmpeg();
    if (!ff.found || !ff.ffmpegPath) return { ok: false, cancelled: false, cuts: [], seconds: 0, error: 'FFmpeg is not installed.' };
    running?.abort();
    const abort = new AbortController();
    running = abort;
    const { fps, duration } = await info(file).catch(() => ({ fps: 0, duration: 0 }));
    const ended = heavyStart();
    try {
      return await ffmpegSceneScan(ff.ffmpegPath, file, fps, duration, (f) => { if (!e.sender.isDestroyed()) e.sender.send(IPC.sceneProgress, file, f); }, abort.signal);
    } finally {
      ended();
      if (running === abort) running = null;
    }
  });
  ipcMain.handle(IPC.sceneCancel, () => { running?.abort(); });
}
