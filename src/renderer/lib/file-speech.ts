// Files' speech for Remove silence: each file's sound listened to once (kept in the app's data folder by
// the main process, and the last few here while the app is open), so the Remove silence window opens at once the next
// time. While a file is read, a message shows how far it has got.
import type { SpeechTrack } from '../../core/audio/speech.js';
import { api } from '../api.js';
import { toast } from '../components/modal.js';

const cache = new Map<string, Promise<SpeechTrack | null>>();
let listening = false;

export const isHeard = (path: string) => cache.has(path);

/** A file's speech track, or null when it has no sound the app can read (FFmpeg needed). */
export function fileSpeech(path: string): Promise<SpeechTrack | null> {
  if (!listening) {
    listening = true;
    api.onSpeechProgress((p, f) => { if (f < 1) toast(`Listening for speech… ${Math.round(f * 100)} % (${p.split(/[\\/]/).pop()})`, 2500); });
  }
  let job = cache.get(path);
  if (!job) {
    job = api.speechTrack(path).then((d) => (d ? { rate: d.rate, snr: Float32Array.from(d.snr), voice: Float32Array.from(d.voice), rel: Float32Array.from(d.rel) } : null)).catch(() => null);
    cache.set(path, job);
    if (cache.size > 12) cache.delete(cache.keys().next().value!);
  }
  return job;
}
