// Turn copies: a turned copy of a video whose container has no rotation flag of
// ours (MKV, MTS, AVI…): the user's FFmpeg repacks the picture and sound unchanged (no re-encoding) into an MP4 that
// carries the turn as its display rotation. The original is only read. `-n`: an existing file is never overwritten.
import { spawn } from 'node:child_process';

/** FFmpeg's arguments: `cwTotal` is the whole turn the copy shows (clockwise); FFmpeg's flag counts anticlockwise. */
export function turnCopyArgs(src: string, out: string, cwTotal: 0 | 90 | 180 | 270): string[] {
  const ccw = (360 - cwTotal) % 360;
  return ['-hide_banner', '-v', 'error', '-nostdin', '-n', '-display_rotation:v:0', String(ccw), '-i', src,
    '-map', '0:v:0', '-map', '0:a?', '-c', 'copy', '-map_metadata', '0', out];
}

/** Runs it; resolves with an error text, or null when FFmpeg finished. Stopping kills FFmpeg. */
export function turnCopy(ffmpegPath: string, src: string, out: string, cwTotal: 0 | 90 | 180 | 270, signal: AbortSignal): Promise<string | null> {
  return new Promise((resolve) => {
    if (signal.aborted) { resolve('Stopped.'); return; }
    const p = spawn(ffmpegPath, turnCopyArgs(src, out, cwTotal), { windowsHide: true });
    let err = '';
    p.stderr.on('data', (d: Buffer) => { if (err.length < 4000) err += d.toString(); });
    const stop = () => p.kill();
    signal.addEventListener('abort', stop, { once: true });
    p.on('error', (e) => { signal.removeEventListener('abort', stop); resolve(e.message); });
    p.on('close', (code) => {
      signal.removeEventListener('abort', stop);
      if (signal.aborted) resolve('Stopped.');
      else resolve(code === 0 ? null : (err.trim().split(/\r?\n/).pop() || `FFmpeg stopped (${code}).`));
    });
  });
}
