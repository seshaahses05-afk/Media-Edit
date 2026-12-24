// Cutting time out of the Video edit timeline (Remove silence with the gaps closed):
// stretches of timeline time are taken out of every clip on every track, and everything after moves earlier. A clip
// that spans a cut becomes pieces (the first keeps its id and fade in, the last its fade out); times inside a cut go
// to where it was. Cut's parts and reels move with the cut. Pure; tested.
import { keptSpans, type Span } from '../audio/silence.js';
import { speedOf } from './clip-speed.js';

/** The cuts sorted and joined where they touch. */
export function mergeSpans(cuts: readonly Span[]): Span[] {
  const out: Span[] = [];
  for (const c of [...cuts].filter((x) => x.end > x.start).sort((a, b) => a.start - b.start)) {
    const last = out[out.length - 1];
    if (last && c.start <= last.end + 1e-9) last.end = Math.max(last.end, c.end); else out.push({ ...c });
  }
  return out;
}

/** Timeline time `t` after the cuts (`cuts` merged). */
export function timeAfter(t: number, cuts: readonly Span[]): number {
  let d = 0;
  for (const c of cuts) {
    if (t >= c.end) d += c.end - c.start;
    else if (t > c.start) d += t - c.start;
  }
  return t - d;
}

/** Every clip with the cut time taken out (`newId` names the extra pieces). */
export function cutClips<T extends { id: number; start: number; offset: number; length: number; image?: boolean; fadeIn?: number; fadeOut?: number; speed?: number }>(
  clips: readonly T[], cuts: readonly Span[], newId: () => number): T[] {
  const m = mergeSpans(cuts);
  return clips.flatMap((c) => {
    const inside = m.filter((x) => x.end > c.start && x.start < c.start + c.length);
    if (!inside.length) return [{ ...c, start: timeAfter(c.start, m) }];
    const kept = keptSpans(inside, c.start, c.start + c.length).filter((k) => k.end - k.start > 1e-3);
    return kept.map((k, i): T => ({
      ...c, id: i === 0 ? c.id : newId(), start: timeAfter(k.start, m), length: k.end - k.start,
      offset: c.image ? c.offset : c.offset + (k.start - c.start) * speedOf(c),
      ...(c.fadeIn !== undefined && i > 0 ? { fadeIn: 0 } : {}),
      ...(c.fadeOut !== undefined && i < kept.length - 1 ? { fadeOut: 0 } : {}),
    }));
  });
}

/** Ranges of the timeline (Cut's parts, In / Out) after the cuts; one left shorter than `min` is null. */
export function cutRange(a: number, b: number, cuts: readonly Span[], min = 1e-3): [number, number] | null {
  const m = mergeSpans(cuts), x = timeAfter(a, m), y = timeAfter(b, m);
  return y - x >= min ? [x, y] : null;
}
