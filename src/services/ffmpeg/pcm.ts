// Reads a short piece of a file's sound with the user's FFmpeg (separate program) as 16-bit samples,
// for the Audio tool's sharp frequency view when zoomed in.
import { spawn } from 'node:child_process';

/** Up to this many seconds per read. */
const MAX_SECONDS = 70;

export function ffmpegPcm(ffmpegPath: string, file: string, start: number, seconds: number, channels: 1 | 2, sampleRate: number,
  signal?: AbortSignal): Promise<Int16Array | null> {
  const len = Math.max(0.01, Math.min(MAX_SECONDS, seconds));
  return readPcm(ffmpegPath, ['-ss', String(Math.max(0, start)), '-t', String(len), '-i', file], channels, sampleRate, Math.ceil(len * sampleRate * channels * 2) + 65536, signal);
}

/** Auto sync: the whole file's sound, mono, at `sampleRate` (a low rate; up to 4 hours). */
export function ffmpegSyncPcm(ffmpegPath: string, file: string, sampleRate: number): Promise<Int16Array | null> {
  return readPcm(ffmpegPath, ['-i', file], 1, sampleRate, Math.ceil(4 * 3600 * sampleRate * 2));
}

function readPcm(ffmpegPath: string, input: string[], channels: 1 | 2, sampleRate: number, max: number, signal?: AbortSignal): Promise<Int16Array | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const p = spawn(ffmpegPath, ['-hide_banner', '-v', 'error', '-nostdin', ...input,
      '-vn', '-ac', String(channels), '-ar', String(sampleRate), '-f', 's16le', '-acodec', 'pcm_s16le', 'pipe:1'], { windowsHide: true });
    const stop = () => p.kill();
    signal?.addEventListener('abort', stop, { once: true });
    p.stdout.on('data', (c: Buffer) => {
      if (size + c.length > max) { p.kill(); return; }
      chunks.push(c);
      size += c.length;
    });
    p.on('error', () => { signal?.removeEventListener('abort', stop); resolve(null); });
    p.on('close', () => {
      signal?.removeEventListener('abort', stop);
      if (signal?.aborted || !size) { resolve(null); return; }
      const buf = Buffer.concat(chunks, size - (size % 2));
      resolve(new Int16Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length)));
    });
  });
}
