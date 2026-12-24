// Remove silence in Reel: each part is split at the silences of its own sound and
// the silent pieces are left out, the gaps closed. The first piece keeps the part's way in, the last its way out and
// transition. Texts (captions too), stickers, music and layers run on the reel's clock: they move with the cut, so
// captions stay on their words. Pure; tested.
import { keptSpans, type Span } from '../audio/silence.js';
import { MIN_PART, newPartId, partLength, partStart, type ReelPart } from './reel.js';
import { MIN_ITEM } from './reel-items.js';
import type { ReelState } from './part-edit.js';

/** A kept stretch of the reel: where it was (old reel time), where it is now, how long. */
interface Anchor { was: number; now: number; len: number }

/** The kept pieces of a part, none shorter than MIN_PART (a short word is widened into the silence round it). */
function pieces(p: ReelPart, silences: readonly Span[]): Span[] {
  const out: Span[] = [];
  for (const k of keptSpans(silences, p.start, p.end)) {
    const grow = Math.max(0, MIN_PART - (k.end - k.start)) / 2;
    const s = Math.max(p.start, k.start - grow), e = Math.min(p.end, k.end + grow), last = out[out.length - 1];
    if (last && s <= last.end + 1e-6) last.end = Math.max(last.end, e); else out.push({ start: s, end: e });
  }
  return out;
}

/** The part as its kept pieces: the first keeps its id and way in, the last its way out and transition. */
function splitPart(p: ReelPart, kept: readonly Span[]): ReelPart[] {
  return kept.map((k, i) => {
    const { trans, animIn, animOut, ...base } = p;
    return {
      ...base, id: i === 0 ? p.id : newPartId(), start: k.start, end: k.end,
      ...(i === 0 && animIn ? { animIn } : {}),
      ...(i === kept.length - 1 ? { ...(animOut ? { animOut } : {}), ...(trans ? { trans } : {}) } : {}),
    };
  });
}

/** Old reel time → new: inside a kept stretch it moves with it; in a removed one it goes to the cut. */
function mapper(anchors: readonly Anchor[]): (t: number) => number {
  return (t) => {
    for (let i = anchors.length - 1; i >= 0; i--) {
      const a = anchors[i];
      if (t >= a.was - 1e-9) return a.now + Math.min(t - a.was, a.len);
    }
    return 0;
  };
}

/**
 * The reel with the silences cut out. `silences[i]`: part i's silent stretches in its own (source) seconds, or null
 * to leave it whole (photos, clips without sound). Null when nothing would be left.
 */
export function cutSilences(r: ReelState, silences: ReadonlyArray<readonly Span[] | null>): ReelState | null {
  const parts: ReelPart[] = [], kept: Array<{ was: number; speed: number; index: number }> = [];
  r.parts.forEach((p, i) => {
    const s = silences[i], spans = s?.length ? pieces(p, s) : [{ start: p.start, end: p.end }];
    const split = s?.length ? splitPart(p, spans) : [p];
    split.forEach((q) => { kept.push({ was: partStart(r.parts, i) + (q.start - p.start) / p.speed, speed: p.speed, index: parts.length }); parts.push(q); });
  });
  if (!parts.length) return null;
  const anchors = kept.map((k) => ({ was: k.was, now: partStart(parts, k.index), len: partLength(parts[k.index]) }));
  const map = mapper(anchors);
  // A timed item's both ends move; one wholly inside a silence goes.
  const move = <T extends { start: number; length: number }>(x: T): T | null => {
    const a = map(x.start), b = map(x.start + x.length);
    return b - a < MIN_ITEM / 2 ? null : { ...x, start: a, length: Math.max(MIN_ITEM, b - a) };
  };
  const all = <T extends { start: number; length: number }>(list: readonly T[]) => list.map(move).filter((x): x is T => !!x);
  return {
    ...r, parts, texts: all(r.texts), stickers: all(r.stickers), music: all(r.music), layers: all(r.layers),
    cover: r.cover === null ? null : map(r.cover),
  };
}

/** What would be cut, on the reel's clock (for the window's count, length and bar). */
export function removedOnReel(parts: readonly ReelPart[], silences: ReadonlyArray<readonly Span[] | null>): Span[] {
  return parts.flatMap((p, i) => {
    const s = silences[i];
    if (!s?.length) return [];
    const at = partStart(parts, i);
    return keptSpans(pieces(p, s), p.start, p.end).map((x) => ({ start: at + (x.start - p.start) / p.speed, end: at + (x.end - p.start) / p.speed }));
  });
}
