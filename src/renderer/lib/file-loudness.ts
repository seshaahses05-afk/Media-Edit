// Files' loudness for Remove silence: each file's sound read once (the last few kept while the app is
// open), so the Remove silence window opens at once the next time.
import { loudness, type Loudness } from '../../core/audio/silence.js';
import { loadEnvelope } from './audio-envelope.js';

const cache = new Map<string, Loudness | null>();

/** A file's loudness, or null when it has no sound the app can read. */
export async function fileLoudness(path: string): Promise<Loudness | null> {
  if (cache.has(path)) return cache.get(path)!;
  const r = await loadEnvelope(path, path.split(/[\/]/).pop() ?? path, 0, false);
  const l = r.ok ? loudness(r.envelope) : null;
  cache.set(path, l);
  if (cache.size > 8) cache.delete(cache.keys().next().value!);
  return l;
}
