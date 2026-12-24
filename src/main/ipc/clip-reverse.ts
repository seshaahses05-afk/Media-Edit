// Reverse on the Video edit timeline: a clip's stretch of its file written backwards
// (picture and sound) by the user's FFmpeg into the app's own folder; the clip then plays that copy forwards. The
// original is never changed. FFmpeg's reverse holds every frame in memory, so the stretch is reversed in short
// pieces, last piece first, and the pieces joined.
import { spawn } from 'node:child_process';
import { ipcMain } from 'electron';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { splitExt } from '../../core/edit/names.js';
import { IPC } from '../../shared/ipc.js';
import type { FfmpegStatus } from '../../shared/types.js';

/** Longest stretch that can be reversed (s), and the length of each piece. */
export const REVERSE_MAX = 10 * 60;
const PIECE = 4;

function run(ffmpegPath: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    let err = '';
    const p = spawn(ffmpegPath, ['-hide_banner', '-v', 'error', '-nostdin', '-y', ...args], { windowsHide: true });
    p.stderr.on('data', (c: Buffer) => { err = (err + c.toString('utf8')).slice(-1500); });
    p.on('error', (e) => resolve(e.message));
    p.on('close', (code) => resolve(code === 0 ? null : err.trim().split(/\r?\n/).pop() ?? `FFmpeg stopped (code ${code})`));
  });
}

export function registerClipReverse(ffmpeg: () => Promise<FfmpegStatus>, keepRoot: string): void {
  const dir = join(keepRoot, 'reversed');
  let n = 0;
  ipcMain.handle(IPC.clipReverse, async (_e, path: unknown, offset: unknown, seconds: unknown) => {
    const ff = await ffmpeg();
    if (!ff.found || !ff.ffmpegPath) return { ok: false, error: 'Install FFmpeg to use this feature.' };
    const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
    if (typeof path !== 'string' || !existsSync(path) || !fin(offset) || !fin(seconds) || seconds < 0.05) return { ok: false, error: 'This clip could not be read.' };
    if (seconds > REVERSE_MAX) return { ok: false, error: `Up to ${REVERSE_MAX / 60} minutes can be reversed at a time: trim the clip first.` };
    mkdirSync(dir, { recursive: true });
    const stamp = `${Date.now()}-${++n}`, out = join(dir, `${splitExt(basename(path)).base}_rev-${stamp}.mp4`);
    const work = join(dir, `work-${stamp}`);
    mkdirSync(work, { recursive: true });
    const video = ['-vf', 'reverse', '-c:v', 'libx264', '-crf', '16', '-preset', 'veryfast', '-pix_fmt', 'yuv420p'];
    const pieces: string[] = [];
    let withSound = true, err: string | null = null;
    // The last piece first: each reversed on its own, then joined in that order.
    for (let end = offset + seconds, i = 0; end > offset + 1e-3; end -= PIECE, i++) {
      const from = Math.max(offset, end - PIECE), piece = join(work, `p${String(i).padStart(4, '0')}.mp4`);
      const input = ['-ss', String(from), '-t', String(end - from), '-i', path];
      err = withSound ? await run(ff.ffmpegPath, [...input, ...video, '-af', 'areverse', '-c:a', 'aac', '-b:a', '320k', piece]) : 'no sound';
      // A clip without sound is reversed without it.
      if (err && i === 0) { withSound = false; err = await run(ff.ffmpegPath, [...input, ...video, '-an', piece]); }
      if (err) break;
      pieces.push(piece);
    }
    if (!err) {
      const list = join(work, 'list.txt');
      writeFileSync(list, pieces.map((p) => `file '${p.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'), 'utf8');
      err = await run(ff.ffmpegPath, ['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', out]);
    }
    rmSync(work, { recursive: true, force: true });
    if (err) { rmSync(out, { force: true }); return { ok: false, error: err }; }
    return { ok: true, path: out };
  });
}
