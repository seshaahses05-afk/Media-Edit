// The Advanced timeline as a sequence: its own clock, where the opened video is
// only a clip — on V1 at first, with its sound on A1 — that moves, trims, splits and changes track like any other.
// Where no clip is, the picture is black and silent. A video clip and the sound that came with it share a `link`
// number and move together. Old edits (V1 = the video's own clock) read in unchanged: the clocks are equal at first.
// Pure; tested.
import type { SoundClip } from './sound-tracks.js';
import { fileAt } from './clip-speed.js';
import { splitClip } from './timeline-edits.js';
import type { VideoClip } from './video-tracks.js';

/** A clip in the sequence: its `link` ties a video clip to its own sound (and the pieces a split makes). */
export type SeqVideo = VideoClip & { link?: number };
export type SeqSound = SoundClip & { link?: number };

export interface Sequence { video: SeqVideo[]; sound: SeqSound[] }

const end = (c: { start: number; length: number }) => c.start + c.length;

/** How long the sequence is: to the end of its last clip. */
export function seqLength(s: Sequence): number {
  return Math.max(0, ...s.video.map(end), ...s.sound.map(end));
}

/** Where new clip ids and link numbers come from: one counter for all, or the editors' own. */
export interface SeqIds { video(): number; sound(): number; link(): number }
const idsOf = (ids: SeqIds | (() => number)): SeqIds => (typeof ids === 'function' ? { video: ids, sound: ids, link: ids } : ids);

let lastLink = 0;
/** A new link number (never one already in use: links read back are noted with `noteLinks`). */
export function newLink(): number { return ++lastLink; }
export function noteLinks(clips: ReadonlyArray<{ link?: number }>): void {
  for (const c of clips) if (c.link !== undefined && c.link > lastLink) lastLink = Math.ceil(c.link);
}

/**
 * The opened video as the sequence's first clip: its picture on V1 and its sound on A1, from 0, filling the frame,
 * linked. `volume` is its sound's (%); `hidden`: its picture is left out but its sound stays.
 */
export function openedVideo(path: string, duration: number, ids: SeqIds | (() => number), opts: { volume: number; mute: boolean; hasSound: boolean; hidden?: boolean }): Sequence {
  const name = path.split(/[\\/]/).pop() ?? path, id = idsOf(ids), link = id.link();
  const pic: SeqVideo = { id: id.video(), path, name, image: false, start: 0, offset: 0, length: duration, track: 0, fileDur: duration, x: 50, y: 50, size: 100, opacity: 100, fadeIn: 0, fadeOut: 0, link };
  const snd: SeqSound = { id: id.sound(), path, name, start: 0, offset: 0, length: duration, volume: opts.mute ? 0 : opts.volume, track: 0, fileDur: duration, orig: true, link };
  return { video: opts.hidden ? [] : [pic], sound: opts.hasSound ? [snd] : [] };
}

/**
 * An edit saved before the sequence (V1 = the video's clock) as a sequence: the opened video on V1 (and, unless its
 * sound was already detached onto A1, its sound on A1), then the upper clips and the sound clips as they were.
 */
export function seqFromOld(path: string, duration: number, ids: SeqIds | (() => number),
  old: { video: VideoClip[]; sound: SoundClip[]; detached: boolean; volume: number; mute: boolean; hasSound: boolean; hidden: boolean }): Sequence {
  const first = openedVideo(path, duration, ids, { volume: old.volume, mute: old.mute, hasSound: old.hasSound && !old.detached, hidden: old.hidden });
  // A detached sound that is still the whole video's sound, where it was, joins the picture's link; one that
  // was cut or moved stays apart, as it was.
  const pic = first.video[0], origs = old.sound.filter((c) => c.orig);
  const whole = !!pic && origs.length === 1 && Math.abs(origs[0].start) < 1e-3 && Math.abs(origs[0].offset) < 1e-3 && Math.abs(origs[0].length - pic.length) < 1e-3;
  const sound = old.sound.map((c) => (c.orig && whole ? { ...c, link: pic.link } : c));
  return { video: [...first.video, ...old.video], sound: [...first.sound, ...sound] };
}

/** The pictures seen at time `t`, bottom track first, each with the place in its file (hidden tracks left out). */
export function seenAt(video: readonly SeqVideo[], hidden: (track: number) => boolean, t: number): Array<{ clip: SeqVideo; fileT: number }> {
  return video
    .filter((c) => t >= c.start && t < end(c) && !hidden(c.track))
    .sort((a, b) => a.track - b.track)
    .map((clip) => ({ clip, fileT: fileAt(clip, t) }));
}

/** The clips linked with clip `id` (itself included) in both lists: they move and trim together. */
export function linkedIds(s: Sequence, id: number): { video: number[]; sound: number[] } {
  const c = [...s.video, ...s.sound].find((x) => x.id === id);
  if (c?.link === undefined) return { video: s.video.some((x) => x.id === id) ? [id] : [], sound: s.sound.some((x) => x.id === id) ? [id] : [] };
  return { video: s.video.filter((x) => x.link === c.link).map((x) => x.id), sound: s.sound.filter((x) => x.link === c.link).map((x) => x.id) };
}

/**
 * Linked clips stay together: every clip of `to` that shares a link with a clip of `from` takes its place in
 * time and in the file (a picture and its own sound are the same piece of the same file). Pairs only: a link with
 * more than one clip on a side is left alone.
 */
export function followLinks<T extends { link?: number; start: number; offset: number; length: number; speed?: number }>(from: ReadonlyArray<{ link?: number; start: number; offset: number; length: number; speed?: number }>, to: readonly T[]): T[] {
  const one = (list: ReadonlyArray<{ link?: number }>, l: number) => list.filter((c) => c.link === l).length === 1;
  return to.map((c) => {
    const m = c.link === undefined ? undefined : from.find((x) => x.link === c.link);
    if (!m || !one(from, c.link!) || !one(to, c.link!)) return c;
    // Linked picture and sound share their speed too.
    if (m.start === c.start && m.offset === c.offset && m.length === c.length && m.speed === c.speed) return c;
    const { speed: _s, ...rest } = c;
    return { ...rest, start: m.start, offset: m.offset, length: m.length, ...(m.speed !== undefined ? { speed: m.speed } : {}) } as T;
  });
}

/**
 * After a Razor cut linked clips are paired again: when one side of a link was cut, the other is cut at
 * the same places; then each piece keeps its partner, the first pieces keeping the link and the others getting new
 * ones. A piece that cannot be paired (the other side was trimmed apart) loses its link.
 */
export function relink<V extends SeqVideo, S extends SeqSound>(video: readonly V[], sound: readonly S[], ids: SeqIds): { video: V[]; sound: S[] } {
  let v = [...video], s = [...sound];
  const links = new Set([...v, ...s].flatMap((c) => (c.link === undefined ? [] : [c.link])));
  for (const l of links) {
    const on = <T extends { link?: number; start: number }>(list: T[]) => list.filter((c) => c.link === l).sort(byStart);
    if (on(v).length <= 1 && on(s).length <= 1) continue;
    if (on(v).length > 1 && on(s).length === 1) s = cutLike(s, on(s)[0], on(v), ids.sound);
    else if (on(s).length > 1 && on(v).length === 1) v = cutLike(v, on(v)[0], on(s), ids.video);
    const a = on(v), b = on(s), next = new Map<object, number | undefined>();
    a.forEach((x, i) => {
      const y = b.find((c) => Math.abs(c.start - x.start) < 1e-6 && Math.abs(c.length - x.length) < 1e-6);
      const keep = i === 0 && !!y ? l : y ? ids.link() : undefined;
      next.set(x, keep);
      if (y) next.set(y, keep);
    });
    const put = <T extends { link?: number }>(list: T[]) => list.map((c) => {
      if (c.link !== l) return c;
      const k = next.get(c);
      if (k === l) return c;
      const { link: _gone, ...rest } = c;
      return (k === undefined ? rest : { ...rest, link: k }) as T;
    });
    v = put(v);
    s = put(s);
  }
  return { video: v, sound: s };
}

const byStart = (a: { start: number }, b: { start: number }) => a.start - b.start;

/** `piece` cut where the pieces of `like` begin, if it covers exactly what they cover; else unchanged. */
function cutLike<T extends SeqVideo | SeqSound>(list: T[], piece: T, like: ReadonlyArray<{ start: number; length: number }>, newId: () => number): T[] {
  const from = like[0].start, to = like[like.length - 1].start + like[like.length - 1].length;
  if (Math.abs(piece.start - from) > 1e-6 || Math.abs(piece.start + piece.length - to) > 1e-6) return list;
  let out = list, id = piece.id;
  for (const p of like.slice(1)) { const nid = newId(); out = splitClip(out, id, p.start, nid); id = nid; }
  return out;
}

/** Whether any two clips on one track overlap (a move that would do that is not allowed). */
export function overlapping(clips: ReadonlyArray<{ track: number; start: number; length: number }>): boolean {
  return clips.some((a, i) => clips.some((b, j) => j > i && a.track === b.track && a.start < b.start + b.length - 1e-6 && b.start < a.start + a.length - 1e-6));
}

/** Where in its file clip `c` is at sequence time `t` (a photo is always at 0). */
export const fileTime = (c: { start: number; offset: number; image?: boolean; speed?: number }, t: number): number => fileAt(c, t);

/**
 * Every clip piece inside sequence time [a, b) — for exporting a part: where the piece is in the part, how long, and
 * from where in its file.
 */
export function piecesIn<T extends { start: number; length: number; offset: number; image?: boolean; speed?: number }>(clips: readonly T[], a: number, b: number): Array<{ clip: T; at: number; length: number; fileFrom: number }> {
  return clips.flatMap((clip) => {
    const from = Math.max(a, clip.start), to = Math.min(b, end(clip));
    return to - from > 0.01 ? [{ clip, at: from - a, length: to - from, fileFrom: fileAt(clip, from) }] : [];
  });
}
