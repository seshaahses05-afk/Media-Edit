// Audio tile waveforms: one small file per audio file in the app's own data folder (`waveforms/`), named by a
// hash of its path and holding its size and modified time, so a changed file is read again. Nothing is written next
// to the audio, and the audio file itself is only read (by FFmpeg).
import { app } from 'electron';
import { createHash } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { peaksFromRecord, toRecord } from '../core/audio/waveform-peaks.js';

const keyOf = (path: string) => (process.platform === 'win32' ? path.toLowerCase() : path);
const dir = () => join(app.getPath('userData'), 'waveforms');
const fileFor = (path: string) => join(dir(), createHash('sha1').update(keyOf(path)).digest('hex') + '.json');

/** Runs the same file only once at a time (two places asking together). */
const running = new Map<string, Promise<number[] | null>>();

/**
 * The file's peaks: from the kept record when the file is unchanged, otherwise made with `make` and kept.
 * Null when the file is missing or no sound could be read (the tile keeps its music note).
 */
export function audioPeaks(path: string, make: (() => Promise<number[] | null>) | null): Promise<number[] | null> {
  const key = keyOf(path);
  const busy = running.get(key);
  if (busy) return busy;
  const job = peaksFor(path, make).catch(() => null).finally(() => running.delete(key));
  running.set(key, job);
  return job;
}

async function peaksFor(path: string, make: (() => Promise<number[] | null>) | null): Promise<number[] | null> {
  const before = await stat(path).catch(() => null);
  if (!before?.isFile()) return null;
  const kept = await readFile(fileFor(path), 'utf8').then((t) => peaksFromRecord(JSON.parse(t), before.size, before.mtimeMs)).catch(() => null);
  if (kept) return kept;
  if (!make) return null;
  const peaks = await make();
  if (!peaks) return null;
  // Kept only when the file did not change while it was read.
  const after = await stat(path).catch(() => null);
  if (after && after.size === before.size && after.mtimeMs === before.mtimeMs) {
    await mkdir(dir(), { recursive: true }).then(() => writeFile(fileFor(path), JSON.stringify(toRecord(path, before.size, before.mtimeMs, peaks)))).catch(() => undefined);
  }
  return peaks;
}
