// The Audio tool's working copies: Copy, Paste and Mix Paste ask for a new WAV of the sound as it is now
// with the change (services/ffmpeg/audio-work.ts). They live in their own temporary folder, emptied when the app starts
// and when the Audio tool opens another file; nothing is ever written next to the user's files.
import { ipcMain } from 'electron';
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fixFromSaved, type SoundFix } from '../../core/audio/sound-fix.js';
import { SoundChain } from '../../core/audio/sound-chain.js';
import { splitExt } from '../../core/edit/names.js';
import { audioFadeFilter } from '../../services/ffmpeg/edit.js';
import { pipeSound } from '../../services/ffmpeg/spectral-save.js';
import { cleanDenoise } from '../../core/audio/denoise.js';
import { CLIP_MAX, type PasteOp } from '../../core/audio/paste.js';
import { cleanEdits } from '../../core/audio/spectral-edit.js';
import { mergeCuts, type Cut } from '../../core/audio/timeline.js';
import { runAudioWork } from '../../services/ffmpeg/audio-work.js';
import { IPC } from '../../shared/ipc.js';
import type { AudioWorkRequest, ExportRequest, FfmpegStatus, SoundFixRequest } from '../../shared/types.js';

type Format = { sampleRate: number; channels: 1 | 2 } | null;

const fin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

function cleanOp(raw: unknown): PasteOp | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  if ((r.kind === 'range' || r.kind === 'reverse') && fin(r.from) && fin(r.to) && r.to > r.from && r.to - r.from <= CLIP_MAX + 1) return { kind: r.kind, from: Math.max(0, r.from), to: r.to };
  if ((r.kind === 'insert' || r.kind === 'replace') && fin(r.at)) return { kind: r.kind, at: Math.max(0, r.at) };
  if (r.kind === 'mix' && fin(r.at) && fin(r.gain)) return { kind: 'mix', at: Math.max(0, r.at), gain: Math.max(0, Math.min(4, r.gain)) };
  return null;
}

export function registerAudioWork(ffmpeg: () => Promise<FfmpegStatus>, format: (path: string) => Promise<Format>, tempRoot: string, keepRoot: string): void {
  const dir = join(tempRoot, 'visai-audio-work');
  // Sounds fixed for the editors are kept: the clips play them.
  const fixes = join(keepRoot, 'sound-fixes');
  const inFixes = (p: unknown): p is string => typeof p === 'string' && resolve(p).startsWith(resolve(fixes)) && existsSync(p);
  const inDir = (p: unknown): p is string => typeof p === 'string' && resolve(p).startsWith(resolve(dir)) && existsSync(p);
  rmSync(dir, { recursive: true, force: true });
  let n = 0;
  ipcMain.handle(IPC.audioWork, async (e, raw: AudioWorkRequest) => {
    const ff = await ffmpeg();
    if (!ff.found || !ff.ffmpegPath) return { ok: false, error: 'Install FFmpeg to use this feature.' };
    if (!raw || typeof raw.source !== 'string' || !existsSync(raw.source) || !fin(raw.seconds)) return { ok: false, error: 'This file could not be read.' };
    const fmt = await format(raw.source);
    if (!fmt) return { ok: false, error: 'The sound of this file could not be read.' };
    const op = raw.paste ? cleanOp(raw.paste.op) : null;
    if (raw.paste && (!op || ((op.kind === 'insert' || op.kind === 'replace' || op.kind === 'mix') && !inDir(raw.paste.clip)))) return { ok: false, error: 'Nothing was copied.' };
    mkdirSync(dir, { recursive: true });
    const out = join(dir, `${op?.kind === 'range' ? 'clip' : 'work'}-${Date.now()}-${++n}.wav`);
    // Reverse needs no copied sound; Paste and Mix Paste do.
    const cuts: Cut[] = mergeCuts((Array.isArray(raw.cuts) ? raw.cuts : []).filter((c): c is Cut => Array.isArray(c) && fin(c[0]) && fin(c[1])).map(([a, b]) => [a, b]));
    const r = await runAudioWork(ff.ffmpegPath, {
      source: raw.source, out, sampleRate: fmt.sampleRate, channels: fmt.channels, seconds: raw.seconds,
      edits: cleanEdits(raw.edits), denoise: cleanDenoise(raw.denoise), cuts,
      paste: op ? { op, ...(op.kind !== 'range' && op.kind !== 'reverse' ? { clip: raw.paste!.clip } : {}) } : null,
    }, (f) => { if (!e.sender.isDestroyed()) e.sender.send(IPC.audioWorkProgress, f); }, new AbortController().signal);
    if (!r.ok) { rmSync(out, { force: true }); return { ok: false, error: r.error ?? 'FFmpeg could not make the change.' }; }
    return { ok: true, path: out };
  });
  // Done in the Audio tool opened from an editor: the fixed sound, whole, as a lossless file in the app's folder.
  ipcMain.handle(IPC.soundFix, async (e, raw: SoundFixRequest) => {
    const ff = await ffmpeg();
    if (!ff.found || !ff.ffmpegPath) return { ok: false, error: 'Install FFmpeg to use this feature.' };
    const fix = fixFromSaved(raw?.fix);
    if (!fix || !existsSync(fix.orig) || !fin(raw.seconds)) return { ok: false, error: 'Nothing was changed.' };
    mkdirSync(fixes, { recursive: true });
    const stamp = `${Date.now()}-${++n}`, base = splitExt(basename(fix.orig)).base;
    // Pasted sound lives in a working copy: it is kept with the fix, so Edit audio again finds it.
    if (inDir(raw.working)) { const b = join(fixes, `${base}_base-${stamp}.wav`); copyFileSync(raw.working, b); fix.base = b; }
    else if (fix.base && !inFixes(fix.base)) delete fix.base;
    const input = fix.base ?? fix.orig, fmt = await format(input);
    if (!fmt) return { ok: false, error: 'The sound of this file could not be read.' };
    const out = join(fixes, `${base}_fix-${stamp}.flac`);
    const fades = audioFadeFilter({ fadeIn: fix.fin.len, fadeOut: fix.fout.len, fadeInCurve: fix.fin.curve, fadeOutCurve: fix.fout.curve, segments: [{ start: 0, end: raw.seconds }] } as ExportRequest);
    const r = await pipeSound(ff.ffmpegPath, {
      input, sampleRate: fmt.sampleRate, channels: fmt.channels, seconds: raw.seconds,
      chain: new SoundChain(fmt.sampleRate, fmt.channels, { edits: fix.edits, denoise: fix.denoise, cuts: [] }),
      encode: ['-f', 'f32le', '-ar', String(fmt.sampleRate), '-ac', String(fmt.channels), '-i', 'pipe:0', '-af', fades || 'anull', '-c:a', 'flac', out],
    }, (f) => { if (!e.sender.isDestroyed()) e.sender.send(IPC.audioWorkProgress, f); }, new AbortController().signal);
    if (!r.ok) { rmSync(out, { force: true }); return { ok: false, error: r.error ?? 'FFmpeg could not write the sound.' }; }
    return { ok: true, path: out, fix: fix as SoundFix };
  });
  // Opening another file: its working copies are no longer needed (`keep`: the ones still in use).
  ipcMain.handle(IPC.audioWorkFree, (_e, keep: unknown) => {
    if (!existsSync(dir)) return;
    const k = new Set((Array.isArray(keep) ? keep : []).filter(inDir).map((p) => basename(p)));
    for (const f of readdirSync(dir)) if (!k.has(f)) rmSync(join(dir, f), { force: true });
  });
}
