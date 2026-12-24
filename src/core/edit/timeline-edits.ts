// The Advanced timeline's tools on track clips — video and photo clips on V2 …
// and sound clips on A1 …: Razor splits, Slip shows another part of the file, Ripple edit trims and moves the clips
// after along, Track select moves a clip and everything after it together. Pure; tested.
import { fileSpan, speedOf } from './clip-speed.js';

/** What every track clip has (VideoClip and SoundClip). */
export interface TrackClip { id: number; start: number; offset: number; length: number; track: number; fileDur: number; image?: boolean; speed?: number }

/** Shortest piece a split or trim leaves (s). */
export const MIN_PIECE = 0.05;

const end = (c: TrackClip) => c.start + c.length;

/**
 * Razor: the clip split at time `t` into two — the second gets `newId` and starts where the first now ends, at the
 * same place in its file. Fades stay at the outer ends. Unchanged when `t` is too close to an end.
 */
export function splitClip<T extends TrackClip>(clips: readonly T[], id: number, t: number, newId: number): T[] {
  const c = clips.find((x) => x.id === id);
  if (!c || t - c.start < MIN_PIECE || end(c) - t < MIN_PIECE) return [...clips];
  const cut = t - c.start;
  const a = { ...c, length: cut, ...('fadeOut' in c ? { fadeOut: 0 } : {}) };
  const b = { ...c, id: newId, start: t, length: c.length - cut, offset: c.image ? c.offset : c.offset + cut * speedOf(c), ...('fadeIn' in c ? { fadeIn: 0 } : {}) };
  return clips.flatMap((x) => (x.id === id ? [a, b] : [x]));
}

/** The clips under time `t` (for Shift + Razor on every track). */
export const clipsAt = <T extends TrackClip>(clips: readonly T[], t: number): T[] => clips.filter((c) => t > c.start + MIN_PIECE && t < end(c) - MIN_PIECE);

/**
 * Slip: the clip shows another part of its file — dragged right by `dt`, an earlier part (the file slides right
 * under it); its place and length stay. A photo has nothing to slip.
 */
export function slipClip<T extends TrackClip>(c: T, dt: number): T {
  if (c.image) return c;
  return { ...c, offset: Math.max(0, Math.min(Math.max(0, c.fileDur - fileSpan(c)), c.offset - dt * speedOf(c))) };
}

/**
 * Ripple edit: one end of the clip trimmed by `dt` (within its file), and the clips after it on its track moved by
 * as much, so no gap is left and nothing overlaps. Trimming the start keeps the clip where it starts.
 */
export function rippleTrim<T extends TrackClip>(clips: readonly T[], id: number, edge: 'start' | 'end', dt: number): T[] {
  const c = clips.find((x) => x.id === id);
  if (!c) return [...clips];
  let next: T;
  if (edge === 'end') {
    const max = c.image ? Infinity : (c.fileDur - c.offset) / speedOf(c);
    next = { ...c, length: Math.max(MIN_PIECE, Math.min(max, c.length + dt)) };
  } else {
    // Dragging the start right cuts the beginning off; left brings back earlier frames (as far as the file goes).
    const d = Math.max(c.image ? -Infinity : -c.offset / speedOf(c), Math.min(c.length - MIN_PIECE, dt));
    next = { ...c, length: c.length - d, offset: c.image ? c.offset : c.offset + d * speedOf(c) };
  }
  const shift = next.length - c.length;
  return clips.map((x) => (x.id === id ? next : x.track === c.track && x.start >= end(c) - 1e-6 ? { ...x, start: x.start + shift } : x));
}

/** Track select: the clip and every clip that starts at or after it, on its track or (`all`) on every track. */
export function clipsFrom(clips: readonly TrackClip[], id: number, all: boolean): number[] {
  const c = clips.find((x) => x.id === id);
  return c ? clips.filter((x) => x.start >= c.start - 1e-6 && (all || x.track === c.track)).map((x) => x.id) : [];
}

/**
 * The clips `ids` moved together by `dt`: never before 0, and to the left only as far as the clips left behind on
 * their tracks allow (nothing overlaps).
 */
export function moveTogether<T extends TrackClip>(clips: readonly T[], ids: readonly number[], dt: number): T[] {
  const moving = clips.filter((c) => ids.includes(c.id));
  if (!moving.length) return [...clips];
  let d = Math.max(dt, -Math.min(...moving.map((c) => c.start)));
  for (const m of moving) {
    const before = clips.filter((x) => !ids.includes(x.id) && x.track === m.track && end(x) <= m.start + 1e-6);
    if (before.length) d = Math.max(d, Math.max(...before.map(end)) - m.start);
  }
  return clips.map((c) => (ids.includes(c.id) ? { ...c, start: c.start + d } : c));
}
