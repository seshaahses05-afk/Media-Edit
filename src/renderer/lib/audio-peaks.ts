// Audio tile waveforms: asks for the peaks of sound files whose tiles are on screen, 2 files at a time, and
// remembers them for this session (the app's data folder keeps them between runs). A changed file (size or modified
// time) is asked for again. Without FFmpeg nothing is asked.
import type { FileEntry } from '../../shared/types.js';
import { api } from '../api.js';
import { ffmpeg } from './ffmpeg-state.js';

const PARALLEL = 2;

/** Peaks, or null when they could not be made (the tile keeps its music note). */
const done = new Map<string, number[] | null>();
const waiting = new Map<string, Array<() => void>>();
const queue: FileEntry[] = [];
let running = 0;

const keyOf = (f: FileEntry) => `${f.path}|${f.size}|${Math.round(f.modified)}`;

/** The peaks when made; null when they cannot be made; undefined while not known yet. */
export function cachedPeaks(f: FileEntry): number[] | null | undefined {
  return done.get(keyOf(f));
}

/** True when a waveform is on its way or may be made (FFmpeg found, and not already failed). */
export function peaksPossible(f: FileEntry): boolean {
  return f.kind === 'audio' && ffmpeg().found && done.get(keyOf(f)) !== null;
}

/** Asks for a sound file's peaks; `cb` runs once they are known (at once when already known). */
export function requestPeaks(f: FileEntry, cb: () => void): void {
  if (!peaksPossible(f)) return;
  const key = keyOf(f);
  if (done.has(key)) { cb(); return; }
  const list = waiting.get(key);
  if (list) { list.push(cb); return; }
  waiting.set(key, [cb]);
  queue.push(f);
  pump();
}

/** Drops queued files whose tiles are no longer on screen (files already being read finish and are kept). */
export function cancelPendingPeaks(keep: (path: string) => boolean): void {
  for (let i = queue.length - 1; i >= 0; i--) {
    if (!keep(queue[i].path)) { waiting.delete(keyOf(queue[i])); queue.splice(i, 1); }
  }
}

function pump(): void {
  while (running < PARALLEL && queue.length) {
    const f = queue.shift()!;
    const key = keyOf(f);
    running++;
    api.audioPeaks(f.path).catch(() => null).then((peaks) => {
      done.set(key, peaks && peaks.length ? peaks : null);
      for (const cb of waiting.get(key) ?? []) cb();
      waiting.delete(key);
    }).finally(() => { running--; pump(); });
  }
}
