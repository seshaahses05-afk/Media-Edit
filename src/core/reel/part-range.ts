// A part's own edits follow its new range (audit fix, 16 Nov 2026). A Cut part's edits (Reel edit, captions) are a
// reel of pieces of the video between the part's In and Out. When the part's ends are dragged or the part is split,
// the reel was left on the old range, so the export (which uses the reel's pieces) wrote the old footage — a split
// part came out twice. Now the reel's pieces are cut to the new range (the piece at an old end grows with that end),
// and texts, captions, stickers, music and layers keep to the footage they were on; one wholly outside goes.
// Pure; tested.
import { cutRange, timeAfter } from '../edit/cut-time.js';
import type { Span } from '../audio/silence.js';
import { MIN_PART, partLength, partStart, type ReelPart } from './reel.js';
import { MIN_ITEM } from './reel-items.js';
import type { ReelState } from './part-edit.js';

const EPS = 1e-6;

/** Pieces of the video (not added clips) in source order, by index. */
const footage = (parts: readonly ReelPart[]) => parts.map((p, i) => ({ p, i })).filter((x) => !x.p.src);

/**
 * The reel moved from a part's range [oldIn, oldOut] to [newIn, newOut] (source seconds). Null when no piece of the
 * video is left in the new range (the part then starts again without its own edits).
 */
export function reelToRange(r: ReelState, oldIn: number, oldOut: number, newIn: number, newOut: number): ReelState | null {
  if (Math.abs(oldIn - newIn) < EPS && Math.abs(oldOut - newOut) < EPS) return r;
  const vids = footage(r.parts);
  if (!vids.length) return null;
  const first = Math.min(...vids.map((x) => x.p.start)), last = Math.max(...vids.map((x) => x.p.end));
  // Each old part: what is left of it (null = gone).
  const kept: Array<ReelPart | null> = r.parts.map((p, i) => {
    if (p.src) {
      // An added clip stays with the piece of the video before it in play order (or the start).
      const before = r.parts.slice(0, i).reverse().find((q) => !q.src);
      const at = before ? before.end : first;
      const inside = at > newIn - EPS && (at < newOut - EPS || (at <= newOut + EPS && newOut >= oldOut - EPS));
      return inside ? p : null;
    }
    let s = Math.max(p.start, newIn), e = Math.min(p.end, newOut);
    // The piece at the part's old start or end grows with it.
    if (Math.abs(p.start - first) < EPS && Math.abs(first - oldIn) < 0.05 && newIn < oldIn) s = newIn;
    if (Math.abs(p.end - last) < EPS && Math.abs(last - oldOut) < 0.05 && newOut > oldOut) e = newOut;
    return e - s >= MIN_PART - EPS ? { ...p, start: s, end: e } : null;
  });
  const parts = kept.filter((p): p is ReelPart => !!p);
  if (!parts.some((p) => !p.src)) return null;
  return rebuild(r, kept, (x) => x);
}

/**
 * The reel after time is cut out of the timeline (Remove silence in Video edit; audit fix): its
 * pieces of the video close up like the timeline (`cuts` merged, timeline seconds), and its texts, captions,
 * stickers, music and layers move with the footage they are on (they used to stay put and drift). The parts may
 * all go (an empty reel), as before.
 */
export function reelAfterCut(r: ReelState, cuts: readonly Span[]): ReelState {
  const kept = r.parts.map((p) => {
    if (p.src) return p;
    const x = cutRange(p.start, p.end, cuts, MIN_PART);
    return x ? { ...p, start: x[0], end: x[1] } : null;
  });
  return rebuild(r, kept, (x) => timeAfter(x, cuts));
}

/**
 * The reel with each old part replaced by `kept[i]` (null = gone); `toNew` takes an old footage time to the new
 * one. Timed items move by their footage; one wholly in a removed stretch goes.
 */
function rebuild(r: ReelState, kept: ReadonlyArray<ReelPart | null>, toNew: (x: number) => number): ReelState {
  const parts = kept.filter((p): p is ReelPart => !!p);
  // Old reel time → new: inside a kept piece by its footage; in a removed stretch, to where the cut is.
  const newStart = new Map<number, number>();
  parts.forEach((p, k) => newStart.set(p.id, partStart(parts, k)));
  const map = (t: number): number => {
    let i = r.parts.length - 1;
    while (i > 0 && partStart(r.parts, i) > t + EPS) i--;
    // The first kept part at or after old part i (for times in a removed one).
    for (let j = i; j < r.parts.length; j++) {
      const q = kept[j];
      if (!q) continue;
      const at = newStart.get(q.id)!;
      if (j > i) return at;
      const old = r.parts[i], into = (t - partStart(r.parts, i)) * old.speed;
      if (old.src) return at + Math.max(0, into) / old.speed;
      const x = Math.min(Math.max(toNew(old.start + into), q.start), q.end);
      return at + (x - q.start) / q.speed;
    }
    const end = parts.length ? partStart(parts, parts.length - 1) + partLength(parts[parts.length - 1]) : 0;
    return end;
  };
  const move = <T extends { start: number; length: number }>(x: T): T | null => {
    const a = map(x.start), b = map(x.start + x.length);
    return b - a < MIN_ITEM / 2 ? null : { ...x, start: a, length: Math.max(MIN_ITEM, b - a) };
  };
  const all = <T extends { start: number; length: number }>(list: readonly T[]) => list.map(move).filter((x): x is T => !!x);
  // The last piece has no transition (the part it led into may be gone).
  const tidy = parts.map((p, k) => (k === parts.length - 1 && p.trans ? (({ trans: _t, ...rest }) => rest)(p) as ReelPart : p));
  return {
    ...r, parts: tidy, texts: all(r.texts), stickers: all(r.stickers), music: all(r.music), layers: all(r.layers),
    cover: r.cover === null ? null : map(r.cover),
  };
}
