// Snapshot all: frames of a video saved as full-size JPEGs by the user's FFmpeg (separate program),
// exactly as filmed, a few at a time. The video is only read; an existing file is never overwritten (-n). Can be stopped:
// pictures already finished stay, one half-written is removed.
import { spawn } from 'node:child_process';
import { existsSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';

export interface SnapItem { t: number; name: string }
export interface SnapResult { saved: number; failed: string[]; cancelled: boolean }

function one(ffmpegPath: string, file: string, out: string, t: number, signal: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    // -update: one picture, so a % in the name is not read as a number pattern.
    const p = spawn(ffmpegPath, ['-hide_banner', '-v', 'error', '-nostdin', '-n', '-ss', t.toFixed(6), '-i', file, '-map', '0:v:0', '-frames:v', '1', '-an', '-q:v', '2', '-update', '1', out], { windowsHide: true });
    const stop = () => p.kill();
    signal.addEventListener('abort', stop, { once: true });
    p.stderr.resume();
    p.on('error', () => { signal.removeEventListener('abort', stop); resolve(false); });
    p.on('close', (code) => {
      signal.removeEventListener('abort', stop);
      const ok = code === 0 && !signal.aborted && existsSync(out) && statSync(out).size > 0;
      if (!ok && signal.aborted) rmSync(out, { force: true });
      resolve(ok);
    });
  });
}

export async function saveSnapshots(ffmpegPath: string, file: string, folder: string, items: readonly SnapItem[], onProgress: (done: number, total: number) => void, signal: AbortSignal, workers = 3): Promise<SnapResult> {
  let next = 0, done = 0, saved = 0;
  const failed: string[] = [];
  const run = async () => {
    while (next < items.length && !signal.aborted) {
      const it = items[next++];
      const ok = await one(ffmpegPath, file, join(folder, it.name), it.t, signal);
      if (signal.aborted) return;
      if (ok) saved++; else failed.push(it.name);
      onProgress(++done, items.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(workers, items.length) }, run));
  return { saved, failed, cancelled: signal.aborted };
}
