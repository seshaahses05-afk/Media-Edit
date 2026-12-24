// Remove silence by speech: a file's speech found once and kept in the app's own data folder
// (`speech/`, one small file per sound file, with its size and date — a changed file is read again). One file is read
// at a time; the window that asked hears the progress. Heavy work: in Light mode other background work waits.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { app, ipcMain } from 'electron';
import { IPC } from '../../shared/ipc.js';
import type { FfmpegStatus } from '../../shared/types.js';
import type { SpeechTrack } from '../../core/audio/speech.js';
import { ffmpegSpeechScan } from '../../services/ffmpeg/speech-scan.js';
import { heavyStart } from '../jobs/heavy.js';

/** What a window gets: the track as plain arrays, or null when the file has no sound to read. */
export interface SpeechData { rate: number; snr: number[]; voice: number[]; rel: number[] }

const dir = () => join(app.getPath('userData'), 'speech');
const keyOf = (path: string) => (process.platform === 'win32' ? path.toLowerCase() : path);
const fileFor = (path: string) => join(dir(), createHash('sha1').update(keyOf(path)).digest('hex') + '.json');

/** Saved in half-dB steps (snr, rel) and 1/255 steps (voice): about 3 bytes a frame. */
function pack(t: SpeechTrack): Record<string, string | number> {
  const db = (a: Float32Array) => Buffer.from(Int8Array.from(a, (v) => Math.max(-128, Math.min(127, Math.round(v * 2)))).buffer).toString('base64');
  return { rate: t.rate, snr: db(t.snr), rel: db(t.rel), voice: Buffer.from(Uint8Array.from(t.voice, (v) => Math.round(Math.max(0, Math.min(1, v)) * 255))).toString('base64') };
}

function unpack(o: { rate: number; snr: string; rel: string; voice: string }): SpeechData {
  const db = (s: string) => Array.from(new Int8Array(Uint8Array.from(Buffer.from(s, 'base64')).buffer), (v) => v / 2);
  return { rate: o.rate, snr: db(o.snr), rel: db(o.rel), voice: Array.from(Buffer.from(o.voice, 'base64'), (v) => v / 255) };
}

function cached(path: string): SpeechData | null | undefined {
  try {
    const st = statSync(path), d = JSON.parse(readFileSync(fileFor(path), 'utf8'));
    if (d.size !== st.size || Math.abs(d.mtime - st.mtimeMs) > 2000) return undefined;
    return d.none ? null : unpack(d.track);
  } catch { return undefined; }
}

function save(path: string, track: SpeechTrack | null): void {
  try {
    const st = statSync(path);
    mkdirSync(dir(), { recursive: true });
    writeFileSync(fileFor(path), JSON.stringify({ path, size: st.size, mtime: st.mtimeMs, ...(track ? { track: pack(track) } : { none: true }) }));
  } catch { /* not kept: read again next time */ }
}

export function registerSpeech(ffmpeg: () => Promise<FfmpegStatus>, duration: (path: string) => Promise<number>): void {
  let chain: Promise<unknown> = Promise.resolve();
  const busy = new Map<string, Promise<SpeechData | null>>();
  ipcMain.handle(IPC.speechTrack, (e, path: unknown): Promise<SpeechData | null> => {
    if (typeof path !== 'string') return Promise.resolve(null);
    const have = cached(path);
    if (have !== undefined) return Promise.resolve(have);
    const k = keyOf(path), going = busy.get(k);
    if (going) return going;
    const job = (chain = chain.then(async () => {
      const ff = await ffmpeg();
      if (!ff.found || !ff.ffmpegPath) return null;
      const len = await duration(path).catch(() => 0), ended = heavyStart();
      try {
        const r = await ffmpegSpeechScan(ff.ffmpegPath, path, len, (f) => { if (!e.sender.isDestroyed()) e.sender.send(IPC.speechProgress, path, f); }, new AbortController().signal);
        if (!r.ok) return null;
        save(path, r.track);
        return r.track ? { rate: r.track.rate, snr: Array.from(r.track.snr), voice: Array.from(r.track.voice), rel: Array.from(r.track.rel) } : null;
      } finally { ended(); }
    })) as Promise<SpeechData | null>;
    busy.set(k, job);
    void job.finally(() => busy.delete(k));
    return job;
  });
}
