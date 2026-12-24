// Reel edit: the reel is a list of parts of the source video, in the order they
// play, each with its own speed. Times in a part are source seconds; "reel time" is the finished reel's clock
// (after the order and the speeds). Pure; shared by the Reel edit page, the export and tests.
import { placeFromSaved, type ClipPlace } from './clip-place.js';
import { animFromSaved, type PartAnim } from './anim.js';
import { fixFromSaved, type SoundFix } from '../audio/sound-fix.js';

/**
 * A part of the reel. Without `src` it is a piece of the video being reframed (its framing comes along); with
 * `src` it is an added clip: another video, or a photo (`image`), filling the frame centred.
 */
export interface ReelPart {
  id: number; start: number; end: number; speed: number;
  src?: string; image?: boolean; hasAudio?: boolean;
  /** Length of the added file (s); a photo has no end of its own. */
  fileDur?: number;
  /** Transition into the next part; the two parts overlap by its length. */
  trans?: ReelTrans;
  /** How the part comes in and goes out. */
  animIn?: PartAnim; animOut?: PartAnim;
  /** An added clip's place, size and turn; without one it fills the frame, centred. */
  place?: ClipPlace;
  /** An added clip's sound fixed in the Audio tool: it plays instead of the clip's own (same times). */
  sound?: { path: string; fix: SoundFix };
}

export type TransKind = 'fade' | 'black' | 'white' | 'slide' | 'slideright' | 'slideup' | 'slidedown' | 'wipeleft' | 'wiperight' | 'wipeup' | 'wipedown'
  | 'circleopen' | 'circleclose' | 'zoom' | 'pixelize' | 'blur' | 'dissolve' | 'squeeze' | 'radial' | 'diagonal';
export interface ReelTrans { kind: TransKind; dur: number }
/** The 20 transitions: id, name, and FFmpeg's xfade transition that makes it. */
export const TRANS_LIST: Array<[TransKind, string, string]> = [
  ['fade', 'Cross-fade', 'fade'], ['black', 'Dip to black', 'fadeblack'], ['white', 'Dip to white', 'fadewhite'],
  ['slide', 'Slide left', 'slideleft'], ['slideright', 'Slide right', 'slideright'], ['slideup', 'Slide up', 'slideup'], ['slidedown', 'Slide down', 'slidedown'],
  ['wipeleft', 'Wipe left', 'wipeleft'], ['wiperight', 'Wipe right', 'wiperight'], ['wipeup', 'Wipe up', 'wipeup'], ['wipedown', 'Wipe down', 'wipedown'],
  ['circleopen', 'Circle open', 'circleopen'], ['circleclose', 'Circle close', 'circleclose'], ['zoom', 'Zoom', 'zoomin'], ['pixelize', 'Pixelate', 'pixelize'],
  ['blur', 'Blur', 'hblur'], ['dissolve', 'Dissolve', 'dissolve'], ['squeeze', 'Squeeze', 'squeezeh'], ['radial', 'Radial', 'radial'], ['diagonal', 'Diagonal', 'diagtl'],
];
export const TRANS: Array<[TransKind, string]> = TRANS_LIST.map(([k, n]) => [k, n]);
export const xfadeName = (k: string) => TRANS_LIST.find(([id]) => id === k)?.[2] ?? 'fade';
export const TRANS_DURS = [0.3, 0.5, 1];

/** How long part `i`'s transition into the next really is (never more than half of either part; 0 for none). */
export function transDur(parts: readonly ReelPart[], i: number): number {
  const p = parts[i], q = parts[i + 1];
  if (!p?.trans || !q) return 0;
  return Math.max(0, Math.min(p.trans.dur, partLength(p) / 2, partLength(q) / 2));
}

/** A photo can be stretched up to this. */
export const PHOTO_MAX = 24 * 3600;

export const SPEEDS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4];
/** Shortest part a trim or split can leave (s of source). */
export const MIN_PART = 0.2;

let nextId = 1;
export const newPartId = () => nextId++;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** How long a part lasts in the reel. */
export const partLength = (p: ReelPart) => (p.end - p.start) / p.speed;

/** The reel's length: the parts' lengths, less the overlaps of the transitions. */
export function reelLength(parts: readonly ReelPart[]): number {
  return parts.reduce((s, p, i) => s + partLength(p) - transDur(parts, i), 0);
}

/** The first reel: the Reframe In / Out as one part at normal speed. */
export function reelFromRange(inS: number, outS: number): ReelPart[] {
  return outS - inS > 0.01 ? [{ id: newPartId(), start: inS, end: outS, speed: 1 }] : [];
}

/** Where reel time `t` is: which part (index), and the source time there. */
export function locate(parts: readonly ReelPart[], t: number): { index: number; src: number } | null {
  if (!parts.length) return null;
  // During a transition the next part has already started (it is the one coming in).
  let at = 0;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i], next = at + partLength(p) - transDur(parts, i);
    if (t < next || i === parts.length - 1) return { index: i, src: clamp(p.start + (t - at) * p.speed, p.start, p.end) };
    at = next;
  }
  return null;
}

/** Reel time where part `index` starts. */
export function partStart(parts: readonly ReelPart[], index: number): number {
  let at = 0;
  for (let i = 0; i < index && i < parts.length; i++) at += partLength(parts[i]) - transDur(parts, i);
  return at;
}

/** At reel time `t`, the transition going on (from part `index` into the next) and how far it is (0 … 1). */
export function transitionAt(parts: readonly ReelPart[], t: number): { index: number; kind: TransKind; p: number } | null {
  for (let i = 0; i < parts.length - 1; i++) {
    const d = transDur(parts, i);
    if (d <= 0) continue;
    const s = partStart(parts, i + 1);
    if (t >= s && t < s + d) return { index: i, kind: parts[i].trans!.kind, p: (t - s) / d };
  }
  return null;
}

export function setTrans(parts: readonly ReelPart[], id: number, trans: ReelTrans | null): ReelPart[] {
  return parts.map((p) => (p.id !== id ? p : trans ? { ...p, trans: { ...trans } } : (({ trans: _t, ...rest }) => rest)(p)));
}

/** Reel time of source time `src` inside part `index`. */
export function reelTimeOf(parts: readonly ReelPart[], index: number, src: number): number {
  const p = parts[index];
  return p ? partStart(parts, index) + (clamp(src, p.start, p.end) - p.start) / p.speed : 0;
}

/** Splits the part under reel time `t` in two (nothing when too close to an end). */
export function splitAt(parts: readonly ReelPart[], t: number): ReelPart[] {
  const at = locate(parts, t);
  if (!at) return [...parts];
  const p = parts[at.index];
  if (at.src - p.start < MIN_PART || p.end - at.src < MIN_PART) return [...parts];
  // The first half keeps the way in, the second the way out and the transition.
  const { trans: _t, animOut: _o, ...first } = p;
  const { animIn: _i, ...second } = p;
  const a = { ...first, end: at.src }, b = { ...second, id: newPartId(), start: at.src };
  return [...parts.slice(0, at.index), a, b, ...parts.slice(at.index + 1)];
}

/** One end of a part dragged by `dt` source seconds; it stays inside the video and at least MIN_PART long. */
export function trimPart(parts: readonly ReelPart[], id: number, edge: 'start' | 'end', dt: number, duration: number): ReelPart[] {
  return parts.map((p) => {
    if (p.id !== id) return p;
    // An added clip stops at its own file's end; a photo's start stays at 0 and its end moves.
    const max = p.src ? (p.image ? PHOTO_MAX : p.fileDur ?? p.end) : duration;
    if (p.image) return { ...p, start: 0, end: clamp(p.end + (edge === 'start' ? -dt : dt), MIN_PART, max) };
    if (edge === 'start') return { ...p, start: clamp(p.start + dt, 0, p.end - MIN_PART) };
    return { ...p, end: clamp(p.end + dt, p.start + MIN_PART, max) };
  });
}

/** An added clip (video or photo) as a new part, put after part `after` (or at the end). */
export function addClip(parts: readonly ReelPart[], clip: { src: string; image: boolean; hasAudio: boolean; fileDur: number }, after: number): ReelPart[] {
  const len = clip.image ? 3 : clip.fileDur;
  const p: ReelPart = { id: newPartId(), start: 0, end: Math.max(MIN_PART, len), speed: 1, src: clip.src, image: clip.image, hasAudio: clip.hasAudio, fileDur: clip.image ? PHOTO_MAX : clip.fileDur };
  const i = after < 0 || after >= parts.length ? parts.length : after + 1;
  return [...parts.slice(0, i), p, ...parts.slice(i)];
}

export function movePart(parts: readonly ReelPart[], id: number, by: -1 | 1): ReelPart[] {
  const i = parts.findIndex((p) => p.id === id), j = i + by;
  if (i < 0 || j < 0 || j >= parts.length) return [...parts];
  const out = [...parts];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

export function setSpeed(parts: readonly ReelPart[], ids: ReadonlySet<number> | 'all', speed: number): ReelPart[] {
  const s = SPEEDS.includes(speed) ? speed : 1;
  return parts.map((p) => (ids === 'all' || ids.has(p.id) ? { ...p, speed: s } : p));
}

/** FFmpeg's atempo takes 0.5 … 2 per step in older builds: slower or faster speeds are made of several steps. */
export function atempoChain(speed: number): string[] {
  const out: string[] = [];
  let s = speed;
  while (s < 0.5 - 1e-9) { out.push('atempo=0.5'); s /= 0.5; }
  while (s > 2 + 1e-9) { out.push('atempo=2'); s /= 2; }
  if (Math.abs(s - 1) > 1e-9) out.push(`atempo=${Math.round(s * 1e6) / 1e6}`);
  return out;
}

/** Parts read back from saved marks (anything malformed is left out). */
export function partsFromSaved(raw: unknown, duration: number): ReelPart[] {
  const fin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
  type Raw = { start: number; end: number; speed?: number; src?: unknown; image?: unknown; hasAudio?: unknown; fileDur?: unknown };
  return (Array.isArray(raw) ? raw.slice(0, 200) : [])
    .filter((p): p is Raw => !!p && fin(p.start) && fin(p.end))
    .map((p): ReelPart => {
      const speed = fin(p.speed) && SPEEDS.includes(p.speed) ? p.speed : 1;
      const tr = (p as { trans?: { kind?: unknown; dur?: unknown } }).trans;
      const raw = p as { animIn?: unknown; animOut?: unknown }, ai = animFromSaved(raw.animIn), ao = animFromSaved(raw.animOut);
      const trans: Partial<ReelPart> = {
        ...(tr && TRANS.some(([k]) => k === tr.kind) && fin(tr.dur) && TRANS_DURS.includes(tr.dur) ? { trans: { kind: tr.kind as TransKind, dur: tr.dur } } : {}),
        ...(ai ? { animIn: ai } : {}), ...(ao ? { animOut: ao } : {}),
      };
      if (typeof p.src !== 'string') return { id: newPartId(), start: clamp(p.start, 0, duration), end: clamp(p.end, 0, duration), speed, ...trans };
      const image = p.image === true, fileDur = image ? PHOTO_MAX : fin(p.fileDur) ? p.fileDur : p.end;
      const place = placeFromSaved((p as { place?: unknown }).place);
      const snd = (p as { sound?: { path?: unknown; fix?: unknown } }).sound, fix = fixFromSaved(snd?.fix);
      const sound = !image && p.hasAudio === true && typeof snd?.path === 'string' && fix ? { sound: { path: snd.path, fix } } : {};
      return { id: newPartId(), start: image ? 0 : clamp(p.start, 0, fileDur), end: clamp(p.end, 0, fileDur), speed, src: p.src, image, hasAudio: p.hasAudio === true, fileDur, ...trans, ...(place ? { place } : {}), ...sound };
    })
    .filter((p) => p.end - p.start >= MIN_PART / 2);
}
