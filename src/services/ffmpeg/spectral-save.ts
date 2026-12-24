// "Save as new file" with spectral edits: the user's FFmpeg decodes the sound, our own code
// applies the edits as it streams past (core/audio/sound-chain.ts: edits, DeNoise, cut-out time), and a second FFmpeg encodes the new
// file — with the fades, and for a video the picture copied unchanged. When time is cut out of a video, its picture is
// cut at the same points and re-encoded. Works for files of any length.
import { spawn } from 'node:child_process';
import type { DenoiseOp } from '../../core/audio/denoise.js';
import { SoundChain } from '../../core/audio/sound-chain.js';
import type { SpecEdit } from '../../core/audio/spectral-edit.js';
import { keptRanges, type Cut } from '../../core/audio/timeline.js';
import type { RunResult } from './run.js';

export interface SpectralSaveJob {
  source: string;
  /** File to write (the queue's temporary name). */
  out: string;
  hasVideo: boolean;
  sampleRate: number;
  channels: 1 | 2;
  seconds: number;
  edits: SpecEdit[];
  /** DeNoise, in file seconds. */
  denoise: DenoiseOp[];
  /** The Audio tool's working copy to take the sound from; the picture and details still come from `source`. */
  soundFrom?: string;
  /** Time to leave out (file seconds); for a video the picture loses it too. */
  cuts: Cut[];
  /** Fades as an FFmpeg audio filter ('' for none). */
  fadeFilter: string;
  /** Sound encoder arguments for the output format. */
  encoder: string[];
  faststart: boolean;
}

/** Picture arguments for the encoder: copied unchanged, or (with cuts) the kept parts joined and re-encoded. */
export function pictureArgs(hasVideo: boolean, cuts: Cut[], seconds: number): string[] {
  if (!hasVideo) return [];
  const kept = keptRanges(cuts, seconds);
  if (!cuts.length || !kept.length) return ['-map', '1:v:0', '-c:v', 'copy'];
  const n = (x: number) => String(Math.round(x * 1e6) / 1e6);
  const parts = kept.map(([a, b], i) => `[1:v:0]trim=start=${n(a)}:end=${n(b)},setpts=PTS-STARTPTS[k${i}]`);
  const graph = `${parts.join(';')};${kept.map((_k, i) => `[k${i}]`).join('')}concat=n=${kept.length}:v=1:a=0,format=yuv420p[pic]`;
  return ['-filter_complex', graph, '-map', '[pic]', '-c:v', 'libx264', '-crf', '18', '-preset', 'slow'];
}

export function runSpectralSave(ffmpegPath: string, job: SpectralSaveJob, onProgress: (fraction: number) => void, signal: AbortSignal): Promise<RunResult> {
  const C = job.channels, sr = job.sampleRate;
  return pipeSound(ffmpegPath, {
    input: job.soundFrom ?? job.source, sampleRate: sr, channels: C, seconds: job.seconds,
    chain: new SoundChain(sr, C, { edits: job.edits, denoise: job.denoise, cuts: job.cuts }),
    encode: ['-f', 'f32le', '-ar', String(sr), '-ac', String(C), '-i', 'pipe:0', '-i', job.source,
      ...pictureArgs(job.hasVideo, job.cuts, job.seconds), '-map', '0:a:0',
      '-af', job.fadeFilter || 'anull', ...job.encoder, '-map_metadata', '1', '-map_chapters', '-1',
      ...(job.faststart ? ['-movflags', '+faststart'] : []), job.out],
  }, onProgress, signal);
}

/**
 * The user's FFmpeg decodes `input` as 32-bit samples, `chain` changes them as they stream past, and a second
 * FFmpeg (`encode`: its arguments, reading pipe:0) writes the result. Works for files of any length.
 */
export function pipeSound(ffmpegPath: string, p: { input: string; sampleRate: number; channels: number; seconds: number; chain: SoundChain; encode: string[] },
  onProgress: (fraction: number) => void, signal: AbortSignal): Promise<RunResult> {
  return new Promise((resolve) => {
    if (signal.aborted) { resolve({ ok: false, cancelled: true }); return; }
    const C = p.channels, sr = p.sampleRate;
    const dec = spawn(ffmpegPath, ['-hide_banner', '-v', 'error', '-nostdin', '-i', p.input, '-vn', '-ac', String(C), '-ar', String(sr),
      '-f', 'f32le', '-acodec', 'pcm_f32le', 'pipe:1'], { windowsHide: true });
    const enc = spawn(ffmpegPath, ['-hide_banner', '-v', 'error', '-nostdin', '-y', ...p.encode], { windowsHide: true });
    let errText = '';
    let carry: Buffer | null = null;
    let frames = 0, lastReport = 0;
    let finished = false;
    const total = Math.max(1, p.seconds * sr);
    const done = (r: RunResult) => { if (!finished) { finished = true; signal.removeEventListener('abort', stop); resolve(r); } };
    const stop = () => { dec.kill(); enc.kill(); };
    signal.addEventListener('abort', stop, { once: true });
    const write = (chunks: Float32Array[]) => {
      let ok = true;
      for (const c of chunks) if (c.length) ok = enc.stdin.write(Buffer.from(c.buffer, c.byteOffset, c.byteLength)) && ok;
      if (!ok) { dec.stdout.pause(); enc.stdin.once('drain', () => dec.stdout.resume()); }
    };
    dec.stdout.on('data', (chunk: Buffer) => {
      const buf: Buffer = carry ? Buffer.concat([carry, chunk]) : chunk;
      const usable = buf.length - (buf.length % (4 * C));
      // Copy into a fresh, aligned array of 32-bit samples.
      const f = new Float32Array(usable / 4);
      new Uint8Array(f.buffer).set(buf.subarray(0, usable));
      carry = usable < buf.length ? buf.subarray(usable) : null;
      frames += f.length / C;
      write(p.chain.push(f));
      if (frames - lastReport > sr * 2) { lastReport = frames; onProgress(Math.min(0.99, frames / total)); }
    });
    dec.stderr.on('data', (c: Buffer) => { errText = (errText + c.toString('utf8')).slice(-2000); });
    enc.stderr.on('data', (c: Buffer) => { errText = (errText + c.toString('utf8')).slice(-2000); });
    enc.stdin.on('error', () => undefined);
    dec.on('error', (e) => { stop(); done({ ok: false, cancelled: false, error: e.message }); });
    enc.on('error', (e) => { stop(); done({ ok: false, cancelled: false, error: e.message }); });
    dec.on('close', (code) => {
      if (signal.aborted) return;
      if (code !== 0 && !frames) { enc.kill(); done({ ok: false, cancelled: false, error: errText.trim().split(/\r?\n/).slice(-2).join(' · ') || 'The sound could not be read' }); return; }
      write(p.chain.finish());
      enc.stdin.end();
    });
    enc.on('close', (code) => {
      if (signal.aborted) { done({ ok: false, cancelled: true }); return; }
      if (code === 0) { onProgress(1); done({ ok: true, cancelled: false }); }
      else done({ ok: false, cancelled: false, error: errText.trim().split(/\r?\n/).slice(-3).join(' · ') || `FFmpeg stopped (code ${code})` });
    });
  });
}
