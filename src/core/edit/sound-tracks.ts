// Sound tracks in the Video tool: A1 holds the video's own sound, "+ Track" adds
// more (up to 8), each with Mute, Solo and its own volume. A clip never overlaps another on its track. Detach audio
// turns the video's own sound into a clip that can be moved, trimmed or deleted like an added one. Pure; tested.
import { ptsFromSaved, type PenPt } from './pen-points.js';
import { speedFromSaved, speedOf } from './clip-speed.js';
import { fixFromSaved, type SoundFix } from '../audio/sound-fix.js';

/** A sound clip: where it starts in the video (s), from where in its file, how long, its volume (%) and track. */
export interface SoundClip {
  id: number; path: string; name: string; start: number; offset: number; length: number; volume: number;
  track: number;
  /** Length of the whole file (s): a trimmed end can be pulled back out up to here. */
  fileDur: number;
  /** The video's own sound after Detach audio. */
  orig?: boolean;
  /** Pen points: volume % at places in the file. */
  pts?: PenPt[];
  /** The sequence: the link number it shares with its picture. */
  link?: number;
  /** Speed: the clip plays its file this many times as fast; `keepPitch` false: voices go higher / lower too. */
  speed?: number; keepPitch?: boolean;
  /** Fixed in the Audio tool: `path` is then the fixed sound, `fix.orig` the file it came from. */
  fix?: SoundFix;
}

/** `wave`: shown tall, with each clip's waveform. */
export interface SoundTrack { mute: boolean; solo: boolean; volume: number; wave?: boolean }

export const MAX_TRACKS = 8;
/** Shortest clip (s) a trim can leave. */
export const MIN_CLIP = 0.1;

export const newTrack = (): SoundTrack => ({ mute: false, solo: false, volume: 100 });
/** A new video starts with A1 (its own sound) and A2. */
export const startTracks = (): SoundTrack[] => [newTrack(), newTrack()];

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Gain of a track (1 = 100 %): 0 when muted, or when another track is soloed and this one is not. */
export function trackGain(tracks: readonly SoundTrack[], i: number): number {
  const t = tracks[i];
  if (!t || t.mute) return 0;
  if (tracks.some((x) => x.solo) && !t.solo) return 0;
  return t.volume / 100;
}

/** Is [start, end) free on `track`? The video's linked sound fills A1 while it is there. */
export function isFree(clips: readonly SoundClip[], track: number, start: number, end: number, linkedA1: boolean, except?: number): boolean {
  if (track === 0 && linkedA1) return false;
  return !clips.some((c) => c.id !== except && c.track === track && c.start < end - 1e-6 && start < c.start + c.length - 1e-6);
}

/** The track a new clip goes on: the wanted one, else the next free one after it (wrapping); -1 when all are taken. */
export function placeTrack(clips: readonly SoundClip[], count: number, want: number, start: number, end: number, linkedA1: boolean): number {
  for (let k = 0; k < count; k++) {
    const i = (want + k) % count;
    if (isFree(clips, i, start, end, linkedA1)) return i;
  }
  return -1;
}

/** What moving and trimming need from a clip (sound or video, /); `image` clips have no file limits. */
export interface TimedClip { id: number; start: number; offset: number; length: number; track: number; fileDur: number; image?: boolean; speed?: number }

/** A clip moved by `dt` seconds onto `track` (its start stays inside the video). */
export function movedClip<T extends TimedClip>(c: T, dt: number, track: number, duration: number): T {
  return { ...c, track, start: clamp(c.start + dt, 0, Math.max(0, duration - MIN_CLIP)) };
}

/** The free room around a clip on its track: where the clip before it ends and the one after it starts. */
export function freeSpan(clips: readonly TimedClip[], c: TimedClip): { lo: number; hi: number } {
  let lo = 0, hi = Infinity;
  for (const o of clips) {
    if (o.id === c.id || o.track !== c.track) continue;
    if (o.start + o.length <= c.start + 1e-6) lo = Math.max(lo, o.start + o.length);
    else if (o.start >= c.start + c.length - 1e-6) hi = Math.min(hi, o.start);
  }
  return { lo, hi };
}

/**
 * A clip with one end dragged by `dt` seconds. The left end moves the start and the point in the file together
 * (the sound under it stays in place); neither end goes past the file, the video or the clips next to it
 * (`span`), and at least MIN_CLIP is left.
 */
export function trimmedClip<T extends TimedClip>(c: T, edge: 'start' | 'end', dt: number, duration: number, span = { lo: 0, hi: Infinity }): T {
  if (edge === 'start') {
    const s = speedOf(c), d = clamp(dt, -Math.min(c.image ? Infinity : c.offset / s, c.start - span.lo), c.length - MIN_CLIP);
    return { ...c, start: c.start + d, offset: c.image ? 0 : c.offset + d * s, length: c.length - d };
  }
  const max = Math.max(MIN_CLIP, Math.min((c.fileDur - c.offset) / speedOf(c), duration - c.start, span.hi - c.start));
  return { ...c, length: clamp(c.length + dt, MIN_CLIP, max) };
}

/** Detach audio: the video's own sound as a clip on A1, the whole length, at its volume. */
export function detachedClip(id: number, path: string, name: string, duration: number, volume: number): SoundClip {
  return { id, path, name, start: 0, offset: 0, length: duration, volume, track: 0, fileDur: duration, orig: true };
}

/** What an export mixes: every clip that can be heard, its volume (1 = 100 %) times its track's. */
export function mixList(clips: readonly SoundClip[], tracks: readonly SoundTrack[]): Array<{ path: string; start: number; offset: number; length: number; volume: number; pts?: PenPt[]; speed?: number; keepPitch?: boolean }> {
  // With Pen points the points give the volume (as a factor, the track's included).
  return clips
    .map((c) => ({ c, tg: trackGain(tracks, c.track) }))
    .map(({ c, tg }) => ({ c, tg, g: tg * (c.pts?.length ? Math.max(...c.pts.map((p) => p.v)) : c.volume) / 100 }))
    .filter((x) => x.g > 0 && x.c.length > 0.01)
    .map(({ c, tg, g }) => ({ path: c.path, start: c.start, offset: c.offset, length: c.length, volume: c.pts?.length ? tg : g,
      ...(c.pts?.length ? { pts: c.pts.map((p) => ({ t: p.t, v: p.v / 100 })) } : {}),
      ...(c.speed ? { speed: c.speed } : {}), ...(c.speed && c.keepPitch === false ? { keepPitch: false } : {}) }));
}

/** Tracks read back from saved marks (at least A1 and A2, at most 8). */
export function tracksFromSaved(raw: unknown): SoundTrack[] {
  const list = (Array.isArray(raw) ? raw.slice(0, MAX_TRACKS) : []) as Array<Record<string, unknown>>;
  const out = list.map((t) => ({
    mute: t?.mute === true, solo: t?.solo === true,
    volume: typeof t?.volume === 'number' && Number.isFinite(t.volume) ? clamp(t.volume, 0, 200) : 100,
    ...(t?.wave === true ? { wave: true } : {}),
  }));
  while (out.length < 2) out.push(newTrack());
  return out;
}

/**
 * Clips read back from saved marks (anything malformed is left out). Clips saved before tracks existed have no
 * track: each goes on the first free track from A2, and tracks are added for overlapping ones (up to 8).
 */
export function clipsFromSaved(raw: unknown, tracks: SoundTrack[], linkedA1: boolean, newId: () => number): SoundClip[] {
  const fin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
  const out: SoundClip[] = [];
  for (const s of (Array.isArray(raw) ? raw.slice(0, 50) : []) as Array<Record<string, unknown>>) {
    if (!s || typeof s.path !== 'string' || !fin(s.start) || !fin(s.offset) || !fin(s.length) || s.length <= 0) continue;
    const start = Math.max(0, s.start), offset = Math.max(0, s.offset), length = s.length;
    let track = fin(s.track) ? Math.floor(s.track) : -1;
    if (track < 0 || track >= tracks.length || !isFree(out, track, start, start + length, linkedA1 && !s.orig)) {
      track = placeTrack(out, tracks.length, 1, start, start + length, linkedA1);
      if (track < 0 && tracks.length < MAX_TRACKS) { tracks.push(newTrack()); track = tracks.length - 1; }
      if (track < 0) continue;
    }
    out.push({
      id: newId(), path: s.path, name: s.path.split(/[\\/]/).pop() ?? s.path, start, offset, length,
      volume: fin(s.volume) ? clamp(s.volume, 0, 200) : 100, track,
      fileDur: fin(s.fileDur) && s.fileDur >= offset + length * speedOf(speedFromSaved(s.speed)) ? s.fileDur : offset + length * speedOf(speedFromSaved(s.speed)),
      ...speedFromSaved(s.speed), ...(s.keepPitch === false ? { keepPitch: false } : {}),
      ...(s.orig === true ? { orig: true } : {}),
      ...(ptsFromSaved(s.pts, 200) ? { pts: ptsFromSaved(s.pts, 200) } : {}),
      ...(fin(s.link) ? { link: s.link } : {}),
      ...(fixFromSaved(s.fix) ? { fix: fixFromSaved(s.fix) } : {}),
    });
  }
  return out;
}
