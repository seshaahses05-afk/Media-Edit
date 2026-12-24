// Reads a video with the user's FFmpeg (separate program) as small grey frames, 10 per second, and
// runs the culling check on them. Streams, so clips of any length work; can be stopped.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CULL_STEP, CullAnalyser } from '../../core/cull/analyser.js';
import { cameraMoves, curveOf, parseTrf, shakeScores, shakyParts, VS_WIDTH } from '../../core/cull/vidstab.js';
import type { CullIssue } from '../../shared/types.js';

export interface CullScanResult {
  ok: boolean; cancelled: boolean; issues: CullIssue[]; seconds: number; error?: string; shake?: number[];
  /** 'vidstab': Shaky and the shake curve come from FFmpeg's stabilisation analyser. */
  shakeBy?: 'vidstab';
}

const vidstab = new Map<string, boolean>();
/** Does this FFmpeg have the stabilisation analyser (vidstabdetect)? Asked once per FFmpeg. */
export function hasVidstab(ffmpegPath: string): boolean {
  let v = vidstab.get(ffmpegPath);
  if (v === undefined) {
    const r = spawnSync(ffmpegPath, ['-hide_banner', '-filters'], { windowsHide: true, encoding: 'utf8', timeout: 15000 });
    v = /\bvidstabdetect\b/.test(r.stdout ?? '');
    vidstab.set(ffmpegPath, v);
  }
  return v;
}

let trfCount = 0;

/**
 * Splits FFmpeg's picture stream into frames: grey PGM ("P5 w h 255", then w × h bytes) or colour PPM ("P6", then w × h × 3
 * bytes, red-green-blue). Used by the culling check and Auto Reframe.
 */
export class PnmReader {
  private buf: Buffer = Buffer.alloc(0);
  constructor(private readonly onFrame: (w: number, h: number, data: Uint8Array) => void) {}

  push(chunk: Buffer): void {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    for (;;) {
      const head = this.header();
      if (!head) return;
      const end = head.start + head.w * head.h * head.channels;
      if (this.buf.length < end) return;
      this.onFrame(head.w, head.h, new Uint8Array(this.buf.subarray(head.start, end)));
      this.buf = this.buf.subarray(end);
    }
  }

  /** Reads "P5" or "P6", width, height and max value, each followed by white space. */
  private header(): { w: number; h: number; channels: number; start: number } | null {
    const b = this.buf;
    const tokens: string[] = [];
    let i = 0;
    while (tokens.length < 4) {
      while (i < b.length && /\s/.test(String.fromCharCode(b[i]))) i++;
      const s = i;
      while (i < b.length && !/\s/.test(String.fromCharCode(b[i]))) i++;
      if (i >= b.length) return null;
      tokens.push(b.toString('latin1', s, i));
      if (i - s > 12) throw new Error('Not a picture stream');
    }
    if ((tokens[0] !== 'P5' && tokens[0] !== 'P6') || tokens[3] !== '255') throw new Error('Not a picture stream');
    const w = Number(tokens[1]), h = Number(tokens[2]);
    if (!(w > 0 && h > 0 && w * h < 4_000_000)) throw new Error('Bad picture size');
    return { w, h, channels: tokens[0] === 'P6' ? 3 : 1, start: i + 1 };
  }
}

/** The grey-only name the culling check started with. */
export { PnmReader as PgmReader };

/**
 * How the video is read: `hw` — decoded by the graphics chip when it can (FFmpeg falls back to the processor by
 * itself); `extra` — options before the input (Gentle's threads); `started` — the FFmpeg process, for its priority.
 */
export interface CullReadOptions { hw?: boolean; extra?: string[]; started?: (pid: number | undefined) => () => void }

export function ffmpegCullScan(ffmpegPath: string, file: string, expectedSeconds: number,
  onProgress: (fraction: number) => void, signal: AbortSignal, read: CullReadOptions = {}): Promise<CullScanResult> {
  return new Promise((resolve) => {
    const fps = Math.round(1 / CULL_STEP);
    const analyser = new CullAnalyser();
    let errText = '';
    let failed = '';
    let lastReport = 0;
    const reader = new PnmReader((w, h, data) => {
      analyser.push({ w, h, data });
      const sec = analyser.count * CULL_STEP;
      if (expectedSeconds > 0 && sec - lastReport >= 2) { lastReport = sec; onProgress(Math.min(0.99, sec / expectedSeconds)); }
    });
    // Accurate shake: in the same read, every frame also goes to FFmpeg's stabilisation analyser, which writes the
    // patches it followed to a small text file (a plain name in the app's temp folder: FFmpeg's filter text cannot hold
    // a Windows drive's colon).
    const accurate = hasVidstab(ffmpegPath);
    const work = join(tmpdir(), 'visai-cull');
    const trf = `shake-${process.pid}-${++trfCount}.trf`;
    if (accurate) mkdirSync(work, { recursive: true });
    const grey = `fps=${fps},scale=w=320:h=320:force_original_aspect_ratio=decrease:flags=area,format=gray`;
    const input = ['-hide_banner', '-v', 'error', '-nostdin', ...(read.hw ? ['-hwaccel', 'auto'] : []), ...(read.extra ?? []), '-i', file];
    const args = accurate
      ? [...input, '-an', '-sn', '-dn',
        '-filter_complex', `[0:v]split=2[a][b];[a]${grey}[g];[b]scale=${VS_WIDTH}:-2,vidstabdetect=shakiness=8:accuracy=9:stepsize=6:result=${trf}:fileformat=ascii[s]`,
        '-map', '[g]', '-f', 'image2pipe', '-c:v', 'pgm', 'pipe:1', '-map', '[s]', '-f', 'null', '-']
      : [...input, '-an', '-sn', '-dn', '-vf', grey, '-f', 'image2pipe', '-c:v', 'pgm', 'pipe:1'];
    const p = spawn(ffmpegPath, args, { windowsHide: true, ...(accurate ? { cwd: work } : {}) });
    const untrack = read.started?.(p.pid) ?? (() => undefined);
    p.on('exit', () => untrack());
    const dropTrf = () => { if (accurate) rmSync(join(work, trf), { force: true }); };
    const stop = () => p.kill();
    if (signal.aborted) stop(); else signal.addEventListener('abort', stop, { once: true });
    p.stdout.on('data', (chunk: Buffer) => {
      if (failed) return;
      try { reader.push(chunk); } catch (e) { failed = (e as Error).message; p.kill(); }
    });
    p.stderr.on('data', (chunk: Buffer) => { errText = (errText + chunk.toString('utf8')).slice(-2000); });
    p.on('error', (err) => { signal.removeEventListener('abort', stop); dropTrf(); resolve({ ok: false, cancelled: false, issues: [], seconds: 0, error: err.message }); });
    p.on('close', (code) => {
      signal.removeEventListener('abort', stop);
      const seconds = analyser.count * CULL_STEP;
      if (signal.aborted) { dropTrf(); resolve({ ok: false, cancelled: true, issues: [], seconds }); return; }
      if (failed || (code !== 0 && analyser.count === 0) || analyser.count === 0) {
        dropTrf();
        resolve({ ok: false, cancelled: false, issues: [], seconds, error: failed || errText.trim().split(/\r?\n/).slice(-2).join(' · ') || 'No picture could be read' });
        return;
      }
      onProgress(1);
      const issues = analyser.finish();
      // Accurate shake in place of the grey frames' own; their way stays when the analyser's file is missing.
      let text = '';
      try { if (accurate) text = readFileSync(join(work, trf), 'utf8'); } catch { /* not written: the grey frames' shake */ }
      dropTrf();
      const frames = text ? parseTrf(text) : [];
      if (frames.length > 1 && seconds > 0) {
        const rate = frames.length / seconds, scores = shakeScores(cameraMoves(frames), rate);
        const shaky = shakyParts(scores, rate).map((r) => ({ kind: 'shaky' as const, ...r }));
        const all = [...issues.filter((i) => i.kind !== 'shaky'), ...shaky].sort((a, b) => a.from - b.from || a.to - b.to);
        resolve({ ok: true, cancelled: false, issues: all, seconds, shake: curveOf(scores, rate), shakeBy: 'vidstab' });
        return;
      }
      resolve({ ok: true, cancelled: false, issues, seconds, shake: analyser.shake });
    });
  });
}
