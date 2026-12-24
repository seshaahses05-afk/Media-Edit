// Sync in Video edit: Auto sync matches the sound waves themselves; the
// files' timecode / creation time and a clap or manual sync point ◆ on each camera are kept for other uses. Each gives
// each camera's place; the clips are then moved on the timeline (podcast.ts). Camera 1 stays where it is.
import type { WaveJob, WaveJobResult } from '../../../core/sync/wave-worker.js';
import { loadSyncSound, SYNC_RATE } from '../../lib/sync-sound.js';
import type { Camera } from '../multicam/camera.js';

export type SyncMethod = 'audio' | 'time' | 'markers';

/** Each camera's new place (where its file starts on the timeline), or why it cannot be worked out. */
/** `sure` (audio): how sure the match is, 0–1 (the weakest camera's). */
export type SyncResult = { offsets: Map<string, number>; note?: string; sure?: number } | { error: string };

export async function syncPlaces(cams: Camera[], method: SyncMethod): Promise<SyncResult> {
  const ref = cams[0];
  if (!ref || cams.length < 2) return { error: 'Select at least two video clips to sync.' };
  if (method === 'time') return byTime(ref, cams);
  if (method === 'markers') return byMarkers(cams);
  return byAudio(ref, cams);
}

function byTime(ref: Camera, cams: Camera[]): SyncResult {
  const t0 = ref.probe?.creationTime;
  if (!t0) return { error: `${ref.label} has no creation time in its file.` };
  const offsets = new Map<string, number>(), missing: string[] = [];
  for (const c of cams) {
    if (c === ref) continue;
    if (!c.probe?.creationTime) { missing.push(c.label); continue; }
    offsets.set(c.id, ref.offset + (c.probe.creationTime - t0) / 1000);
  }
  return { offsets, ...(missing.length ? { note: `No creation time in ${missing.join(', ')}: not moved.` } : {}) };
}

function byMarkers(cams: Camera[]): SyncResult {
  const marked = cams.filter((c) => c.marker !== null);
  if (marked.length < 2) return { error: 'Set a sync point ◆ on at least two cameras first.' };
  const anchor = marked[0], at = anchor.offset + anchor.marker!;
  const offsets = new Map<string, number>();
  for (const c of marked) if (c !== anchor) offsets.set(c.id, at - c.marker!);
  return { offsets };
}

/**
 * By the sound waves themselves (by sound): each camera's whole sound against the
 * first's, exact to 1/4000 s and checked on several stretches; nothing moves when it is not clear.
 */
async function byAudio(ref: Camera, cams: Camera[]): Promise<SyncResult> {
  const waves: Float32Array[] = [];
  // One after the other: an hour of sound is a few tens of MB each.
  for (const c of cams) {
    const w = await loadSyncSound(c.path, c.size);
    if (!w) return { error: `The sound of ${c.name} could not be read (it needs FFmpeg for some files).` };
    waves.push(w);
  }
  const job: WaveJob = { rate: SYNC_RATE, ref: waves[0], others: cams.slice(1).map((c, i) => ({ id: c.id, data: waves[i + 1] })) };
  const result = await new Promise<WaveJobResult | null>((resolve) => {
    const w = new Worker(new URL('../../../core/sync/wave-worker.js', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<WaveJobResult>) => { resolve(e.data); w.terminate(); };
    w.onerror = () => { resolve(null); w.terminate(); };
    w.postMessage(job);
  });
  if (!result) return { error: 'Auto sync failed.' };
  const offsets = new Map<string, number>();
  let sure = 1;
  for (const r of result.results) {
    const c = cams.find((x) => x.id === r.id)!;
    if ('error' in r.result) {
      return { error: r.result.error === 'mixed'
        ? `${c.name} matches ${ref.name} differently in different parts (another recording?): nothing was moved.`
        : r.result.error === 'too-short' ? `${c.name} is too short to sync by its sound.`
          : `The sound of ${c.name} does not clearly match ${ref.name}: nothing was moved. Are they the same recording session?` };
    }
    offsets.set(r.id, ref.offset + r.result.offsetSec);
    sure = Math.min(sure, r.result.sure);
  }
  return { offsets, sure, ...(sure < 0.5 ? { note: 'The sounds match weakly: check the sync by playing it.' } : {}) };
}
