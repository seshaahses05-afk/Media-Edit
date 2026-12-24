// Video tracks in the Video tool: V1 is the opened video; V2 … V8 hold other
// videos and photos laid over it. An upper clip fills the frame by default (fitted, keeping its shape) and can be made
// smaller and moved, with its own opacity and fade in / out. Placed on the final picture (also on a reel).
// Each track can be hidden or locked; clips never overlap on one track. Pure; shared by the screen, export and tests.
import { ptsFromSaved, valueAt, type PenPt } from './pen-points.js';
import { speedFromSaved, speedOf } from './clip-speed.js';
import { frameFromSaved, type ClipFrame } from './clip-frame.js';
import { cellFromSaved, type Cell } from './grid-cells.js';
import { textsFromSaved, type ReelText } from '../reel/reel-items.js';

export interface VideoClip {
  id: number; path: string; name: string; image: boolean;
  /** Where it starts in the video (s), from where in its file, how long, on which track (1 = V2). */
  start: number; offset: number; length: number; track: number;
  /** Length of the whole file (s); photos can be as long as wanted. */
  fileDur: number;
  /** Centre in % of the output frame, size in % of "fits the frame", opacity %, fades in s. */
  x: number; y: number; size: number; opacity: number; fadeIn: number; fadeOut: number;
  /** Its own turn in Cut, degrees clockwise; none: upright. */
  r?: number;
  /** Pen points: opacity % at places in the file. */
  pts?: PenPt[];
  /** The sequence: a video clip and its own sound share a link number and move together. */
  link?: number;
  /** Reframe per clip: its own framing; none: laid by its place and size. */
  frame?: ClipFrame;
  /** Speed: the clip plays its file this many times as fast. */
  speed?: number;
  /** Reverse: the clip plays a reversed copy of its stretch; `rev` is where that stretch came from. */
  rev?: { path: string; offset: number; fileDur: number };
  /** Split screen's grid box: the clip shows only there, its picture covering it; none: the whole frame. */
  cell?: Cell;
  /**
   * A text clip: words on the picture, on any video track, a higher
   * track on top. Its `path` is TEXT_PATH; the clip's x / y place the words, its size scales them.
   */
  text?: ReelText;
  /** A part's own text: the Cut part it is over, and the span it was last laid on; it follows the part. */
  part?: { id: number; from: number; to: number };
}

/** `thumbs`: thumbnail view; `keys` (V1 only): the Reframe keyframe rows are open. */
export interface VideoTrack { hidden: boolean; locked: boolean; thumbs: boolean; keys?: boolean }

/** What an export needs for one upper clip (`opacity` 0–1). */
export interface OverlayOut {
  path: string; image: boolean; start: number; offset: number; length: number;
  x: number; y: number; size: number; opacity: number; fadeIn: number; fadeOut: number;
}

export const MAX_VTRACKS = 8;
export const PHOTO_SECONDS = 5;
/** A photo has no end of its own: it can be stretched up to this. */
export const PHOTO_MAX = 24 * 3600;
export const SIZE_MIN = 5;
export const SIZE_MAX = 400;

export const newVideoTrack = (): VideoTrack => ({ hidden: false, locked: false, thumbs: false });

/** A text clip's path (it has no file). */
export const TEXT_PATH = 'text:';
/** A new text clip's length Pro's. */
export const TEXT_SECONDS = 5;

/** A text clip at `start` on `track`. */
export function newTextClip(id: number, text: ReelText, start: number, track: number, x = 50, y = 50): VideoClip {
  return { id, path: TEXT_PATH, name: text.text, image: true, start, offset: 0, length: TEXT_SECONDS, track, fileDur: PHOTO_MAX, x, y, size: 100, opacity: 100, fadeIn: 0, fadeOut: 0, text };
}

/** A text clip's words as drawn: placed by the clip, scaled by its size, on the sequence's clock (null: not a text clip). */
export function clipText(c: VideoClip): ReelText | null {
  return c.text ? { ...c.text, x: c.x, y: c.y, size: (c.text.size * c.size) / 100, start: c.start, length: c.length } : null;
}
/** A new video starts with V1 (itself) and V2. */
export const startVideoTracks = (): VideoTrack[] => [newVideoTrack(), newVideoTrack()];

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Is [start, end) free on a track (V1 too: in the sequence, it is a track like the others)? */
export function vIsFree(clips: readonly VideoClip[], track: number, start: number, end: number, except?: number): boolean {
  return track >= 0 && !clips.some((c) => c.id !== except && c.track === track && c.start < end - 1e-6 && start < c.start + c.length - 1e-6);
}

/**
 * The track a new clip goes on: the wanted one, else the next free one above it (wrapping round to V1, which is a track
 * like the others in the sequence; skipping tracks that are not `usable`, e.g. locked); -1 when all are
 * taken.
 */
export function vPlaceTrack(clips: readonly VideoClip[], count: number, want: number, start: number, end: number, usable: (i: number) => boolean = () => true): number {
  for (let k = 0; k < count; k++) {
    const i = (Math.max(0, want) + k) % count;
    if (usable(i) && vIsFree(clips, i, start, end)) return i;
  }
  return -1;
}

/** The clip's opacity (0–1) at video time `t`, with its fades; 0 outside it. */
export function opacityAt(c: VideoClip, t: number): number {
  const local = t - c.start;
  if (local < 0 || local >= c.length) return 0;
  // Pen points give the opacity at this place in the file.
  let a = valueAt(c.pts, c.offset + local, c.opacity) / 100;
  if (c.fadeIn > 0) a *= Math.min(1, local / c.fadeIn);
  if (c.fadeOut > 0) a *= Math.min(1, (c.length - local) / c.fadeOut);
  return clamp(a, 0, 1);
}

/** Where a clip of natural size nw × nh sits on a W × H frame (pixels): fitted, times its size, centred at x / y. */
export function overlayBox(c: Pick<VideoClip, 'x' | 'y' | 'size'>, nw: number, nh: number, W: number, H: number): { left: number; top: number; w: number; h: number } {
  const s = Math.min(W / Math.max(1, nw), H / Math.max(1, nh)) * (c.size / 100);
  const w = nw * s, h = nh * s;
  return { left: (W * c.x) / 100 - w / 2, top: (H * c.y) / 100 - h / 2, w, h };
}

/** Upper clips an export lays over V1, bottom track first (hidden tracks left out). */
export function overlayList(clips: readonly VideoClip[], tracks: readonly VideoTrack[]): OverlayOut[] {
  return clips
    .filter((c) => !c.text && c.track >= 1 && c.track < tracks.length && !tracks[c.track].hidden && c.opacity > 0 && c.length > 0.01)
    .sort((a, b) => a.track - b.track || a.start - b.start)
    .map((c) => ({
      path: c.path, image: c.image, start: c.start, offset: c.offset, length: c.length,
      x: c.x, y: c.y, size: c.size, opacity: c.opacity / 100, fadeIn: c.fadeIn, fadeOut: c.fadeOut,
      ...(c.pts?.length ? { pts: c.pts.map((p) => ({ t: p.t, v: p.v / 100 })) } : {}),
    }));
}

/** Video tracks read back from saved marks (at least V1 and V2, at most 8). */
export function vTracksFromSaved(raw: unknown): VideoTrack[] {
  const list = (Array.isArray(raw) ? raw.slice(0, MAX_VTRACKS) : []) as Array<Record<string, unknown>>;
  const out: VideoTrack[] = list.map((t) => ({ hidden: t?.hidden === true, locked: t?.locked === true, thumbs: t?.thumbs === true, keys: t?.keys === true }));
  while (out.length < 2) out.push(newVideoTrack());
  return out;
}

/**
 * Clips read back from saved marks (anything malformed or overlapping is left out): upper clips only (`lowest` 1),
 * or in a sequence (`lowest` 0) V1's too.
 */
export function vClipsFromSaved(raw: unknown, trackCount: number, newId: () => number, lowest = 1): VideoClip[] {
  const fin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
  const out: VideoClip[] = [];
  for (const s of (Array.isArray(raw) ? raw.slice(0, 50) : []) as Array<Record<string, unknown>>) {
    if (!s || typeof s.path !== 'string' || !fin(s.start) || !fin(s.offset) || !fin(s.length) || !fin(s.track) || s.length <= 0) continue;
    const track = Math.floor(s.track), start = Math.max(0, s.start), length = s.length;
    if (track < lowest || track >= trackCount || !vIsFree(out, track, start, start + length)) continue;
    // A text clip: its words read back as a Reel text is.
    const text = s.path === TEXT_PATH ? textsFromSaved([{ ...(s.text && typeof s.text === 'object' ? s.text : {}), start: 0, length: 1 }])[0] : undefined;
    if (s.path === TEXT_PATH && !text) continue;
    const image = s.image === true || !!text, offset = image ? 0 : Math.max(0, s.offset);
    out.push({
      id: newId(), path: s.path, name: text ? text.text : s.path.split(/[\\/]/).pop() ?? s.path, image, start, offset, length, track,
      fileDur: image ? PHOTO_MAX : fin(s.fileDur) && s.fileDur >= offset + length * speedOf(speedFromSaved(s.speed)) ? s.fileDur : offset + length * speedOf(speedFromSaved(s.speed)),
      ...(image ? {} : speedFromSaved(s.speed)), ...revFromSaved(s.rev),
      ...(fin(s.r) && Math.abs(s.r) > 1e-3 ? { r: clamp(s.r, -180, 180) } : {}),
      x: fin(s.x) ? clamp(s.x, -50, 150) : 50, y: fin(s.y) ? clamp(s.y, -50, 150) : 50,
      size: fin(s.size) ? clamp(s.size, SIZE_MIN, SIZE_MAX) : 100, opacity: fin(s.opacity) ? clamp(s.opacity, 0, 100) : 100,
      fadeIn: fin(s.fadeIn) ? clamp(s.fadeIn, 0, 10) : 0, fadeOut: fin(s.fadeOut) ? clamp(s.fadeOut, 0, 10) : 0,
      ...(ptsFromSaved(s.pts, 100) ? { pts: ptsFromSaved(s.pts, 100) } : {}),
      ...(fin(s.link) ? { link: s.link } : {}),
      ...(frameFromSaved(s.frame) ? { frame: frameFromSaved(s.frame) } : {}),
      ...(cellFromSaved(s.cell) ? { cell: cellFromSaved(s.cell) } : {}),
      ...(text ? { text } : {}),
      ...(text && s.part && typeof s.part === 'object' && fin((s.part as Record<string, unknown>).id) && fin((s.part as Record<string, unknown>).from) && fin((s.part as Record<string, unknown>).to)
        ? { part: { id: (s.part as { id: number }).id, from: (s.part as { from: number }).from, to: (s.part as { to: number }).to } } : {}),
    });
  }
  return out;
}

/** A saved Reverse: where the reversed copy's stretch came from. */
function revFromSaved(raw: unknown): { rev?: { path: string; offset: number; fileDur: number } } {
  const r = raw as { path?: unknown; offset?: unknown; fileDur?: unknown } | null;
  const ok = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
  return r && typeof r.path === 'string' && ok(r.offset) && ok(r.fileDur) ? { rev: { path: r.path, offset: r.offset, fileDur: r.fileDur } } : {};
}
