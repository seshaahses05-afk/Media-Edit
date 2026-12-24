// Scene detect: reads a video with the user's FFmpeg (separate program) as tiny colour frames,
// every frame up to 60 a second (decoded by the graphics chip when it can; FFmpeg falls back by itself), and finds the
// camera cuts with our own code (core/scene/shot-cuts.ts). Streams, so clips
// of any length work; can be stopped. Nothing is written anywhere.
import { spawn } from 'node:child_process';
import { ShotFinder } from '../../core/scene/shot-cuts.js';
import { PnmReader } from './cull-scan.js';

export interface SceneScanResult { ok: boolean; cancelled: boolean; cuts: number[]; seconds: number; error?: string }

export function ffmpegSceneScan(ffmpegPath: string, file: string, sourceFps: number, expectedSeconds: number,
  onProgress: (fraction: number) => void, signal: AbortSignal): Promise<SceneScanResult> {
  return new Promise((resolve) => {
    const fps = sourceFps > 1 ? Math.min(60, Math.round(sourceFps * 1000) / 1000) : 25;
    const finder = new ShotFinder(fps);
    let errText = '', failed = '', lastReport = 0;
    const reader = new PnmReader((w, h, data) => {
      finder.push({ w, h, data });
      const sec = finder.count / fps;
      if (expectedSeconds > 0 && sec - lastReport >= 1) { lastReport = sec; onProgress(Math.min(0.99, sec / expectedSeconds)); }
    });
    const p = spawn(ffmpegPath, ['-hide_banner', '-v', 'error', '-nostdin', '-hwaccel', 'auto', '-i', file, '-an', '-sn', '-dn',
      '-vf', `fps=${fps},scale=64:36:flags=area,format=rgb24`, '-f', 'image2pipe', '-c:v', 'ppm', 'pipe:1'], { windowsHide: true });
    const stop = () => p.kill();
    if (signal.aborted) stop(); else signal.addEventListener('abort', stop, { once: true });
    p.stdout.on('data', (chunk: Buffer) => {
      if (failed) return;
      try { reader.push(chunk); } catch (e) { failed = (e as Error).message; p.kill(); }
    });
    p.stderr.on('data', (chunk: Buffer) => { errText = (errText + chunk.toString('utf8')).slice(-2000); });
    p.on('error', (err) => { signal.removeEventListener('abort', stop); resolve({ ok: false, cancelled: false, cuts: [], seconds: 0, error: err.message }); });
    p.on('close', (code) => {
      signal.removeEventListener('abort', stop);
      const seconds = finder.count / fps;
      if (signal.aborted) { resolve({ ok: false, cancelled: true, cuts: [], seconds }); return; }
      if (failed || finder.count === 0 || (code !== 0 && finder.count < 2)) {
        resolve({ ok: false, cancelled: false, cuts: [], seconds, error: failed || errText.trim().split('\n').pop() || 'FFmpeg could not read the video.' });
        return;
      }
      onProgress(1);
      resolve({ ok: true, cancelled: false, cuts: finder.finish(), seconds });
    });
  });
}
