// Reads a video with the user's FFmpeg (separate program) as small colour frames — `fps` per second, at most
// `box` pixels on the longer side — for Auto Reframe's person detection. Streams, so videos of any
// length work; `onFrame` may return a promise, and FFmpeg waits while it is busy; can be stopped.
import { spawn } from 'node:child_process';
import { PnmReader } from './cull-scan.js';

export interface FramesResult { ok: boolean; cancelled: boolean; frames: number; error?: string }

export function ffmpegRgbFrames(ffmpegPath: string, file: string, fps: number, box: number,
  onFrame: (index: number, w: number, h: number, rgb: Uint8Array) => Promise<void>, signal: AbortSignal): Promise<FramesResult> {
  return new Promise((resolve) => {
    let frames = 0, errText = '', failed = '';
    let busy: Promise<void> = Promise.resolve();
    const p = spawn(ffmpegPath, ['-hide_banner', '-v', 'error', '-nostdin', '-i', file, '-an', '-sn', '-dn',
      '-vf', `fps=${fps},scale=w=${box}:h=${box}:force_original_aspect_ratio=decrease:flags=area,format=rgb24`,
      '-f', 'image2pipe', '-c:v', 'ppm', 'pipe:1'], { windowsHide: true });
    const stop = () => p.kill();
    if (signal.aborted) stop(); else signal.addEventListener('abort', stop, { once: true });
    const reader = new PnmReader((w, h, data) => {
      const i = frames++;
      // One frame at a time: FFmpeg is paused until the detector has finished the frame before.
      p.stdout.pause();
      busy = busy.then(() => onFrame(i, w, h, data)).catch((e: Error) => { failed ||= e.message; p.kill(); }).finally(() => p.stdout.resume());
    });
    p.stdout.on('data', (chunk: Buffer) => {
      if (failed) return;
      try { reader.push(chunk); } catch (e) { failed = (e as Error).message; p.kill(); }
    });
    p.stderr.on('data', (c: Buffer) => { errText = (errText + c.toString('utf8')).slice(-2000); });
    p.on('error', (e) => { signal.removeEventListener('abort', stop); resolve({ ok: false, cancelled: false, frames, error: e.message }); });
    p.on('close', (code) => {
      void busy.then(() => {
        signal.removeEventListener('abort', stop);
        if (signal.aborted) resolve({ ok: false, cancelled: true, frames });
        else if (failed || (code !== 0 && !frames)) resolve({ ok: false, cancelled: false, frames, error: failed || errText.trim().split(/\r?\n/).slice(-2).join(' · ') || 'No picture could be read' });
        else resolve({ ok: true, cancelled: false, frames });
      });
    });
  });
}
