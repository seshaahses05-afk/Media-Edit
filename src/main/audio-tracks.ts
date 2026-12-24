// Audio tracks for live playback: a file's audio tracks (read once with the user's
// ffprobe, kept while the file is unchanged); every track is mixed.
import { statSync } from 'node:fs';
import { ffprobeTech } from '../services/ffmpeg/index.js';

const known = new Map<string, { stamp: string; titles: Array<string | null> }>();

const keyOf = (path: string) => path.toLowerCase();
const stampOf = (path: string) => { try { const s = statSync(path); return `${s.size}:${s.mtimeMs}`; } catch { return ''; } };

/** The file's audio track names (null where the file gives none); [] when ffprobe is missing or cannot read it. */
export async function audioTrackTitles(ffprobe: string | null, path: string): Promise<Array<string | null>> {
  const stamp = stampOf(path), had = known.get(keyOf(path));
  if (had && had.stamp === stamp) return had.titles;
  if (!ffprobe) return [];
  const t = await ffprobeTech(ffprobe, path).catch(() => null);
  if (!t) return [];
  const titles = t.audio.map((a) => a.title?.trim() || null);
  known.set(keyOf(path), { stamp, titles });
  return titles;
}
