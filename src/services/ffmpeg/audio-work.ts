// The Audio tool's working copy: Copy, Paste and Mix Paste write the sound as it
// is now — edits, DeNoise and (sound files) cut-out time included — with the change, into a new WAV (32-bit float)
// in the app's temporary folder. The tool then shows and plays that file; Undo goes back to the one before. The
// original is never changed. Copy writes only the copied stretch (the clipboard).
import { spawn } from 'node:child_process';
import type { DenoiseOp } from '../../core/audio/denoise.js';
import { CLIP_MAX, type PasteOp } from '../../core/audio/paste.js';
import { SoundChain } from '../../core/audio/sound-chain.js';
import type { SpecEdit } from '../../core/audio/spectral-edit.js';
import type { Cut } from '../../core/audio/timeline.js';
import type { RunResult } from './run.js';
import { pipeSound } from './spectral-save.js';

export interface AudioWorkJob {
  source: string; out: string; sampleRate: number; channels: 1 | 2; seconds: number;
  edits: SpecEdit[]; denoise: DenoiseOp[]; cuts: Cut[];
  /** The change, and the copied sound it puts in (a file made by Copy). */
  paste: { op: PasteOp; clip?: string } | null;
}

/** A sound file as interleaved 32-bit samples at `sampleRate` / `channels`, at most CLIP_MAX seconds; null if unreadable. */
export function readClip(ffmpegPath: string, file: string, sampleRate: number, channels: number): Promise<Float32Array | null> {
  return new Promise((resolve) => {
    const max = Math.ceil(CLIP_MAX * sampleRate) * channels * 4;
    const chunks: Buffer[] = [];
    let size = 0;
    const p = spawn(ffmpegPath, ['-hide_banner', '-v', 'error', '-nostdin', '-i', file, '-vn', '-ac', String(channels), '-ar', String(sampleRate),
      '-f', 'f32le', '-acodec', 'pcm_f32le', 'pipe:1'], { windowsHide: true });
    p.stdout.on('data', (c: Buffer) => { if (size + c.length > max) { p.kill(); return; } chunks.push(c); size += c.length; });
    p.on('error', () => resolve(null));
    p.on('close', () => {
      const n = size - (size % (4 * channels));
      if (!n) { resolve(null); return; }
      const f = new Float32Array(n / 4);
      new Uint8Array(f.buffer).set(Buffer.concat(chunks, size).subarray(0, n));
      resolve(f);
    });
  });
}

export async function runAudioWork(ffmpegPath: string, job: AudioWorkJob, onProgress: (f: number) => void, signal: AbortSignal): Promise<RunResult> {
  const { sampleRate: sr, channels: C } = job;
  let clip: Float32Array | undefined;
  if (job.paste && job.paste.op.kind !== 'range' && job.paste.op.kind !== 'reverse') {
    const c = job.paste.clip ? await readClip(ffmpegPath, job.paste.clip, sr, C) : null;
    if (!c) return { ok: false, cancelled: false, error: 'The copied sound could not be read.' };
    clip = c;
  }
  const chain = new SoundChain(sr, C, { edits: job.edits, denoise: job.denoise, cuts: job.cuts, paste: job.paste ? { op: job.paste.op, clip: clip ?? new Float32Array(0) } : null });
  return pipeSound(ffmpegPath, {
    input: job.source, sampleRate: sr, channels: C, seconds: job.seconds, chain,
    encode: ['-f', 'f32le', '-ar', String(sr), '-ac', String(C), '-i', 'pipe:0', '-c:a', 'pcm_f32le', job.out],
  }, onProgress, signal);
}
