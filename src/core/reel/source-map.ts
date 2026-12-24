// The video's own clock and the editor's reel clock (step 2). Video tracks, sound tracks and Reframe's
// keyframes are placed on the video's clock (they stay with the footage); the editor's timeline runs on the reel's,
// where parts can be reordered, sped up or left out. These convert between the two. Pure.
import { partStart, type ReelPart } from './reel.js';

/** Where a stretch of the video shows in the reel: reel start and length, its start in the video, the part's speed. */
export interface ReelSpan { at: number; len: number; src: number; speed: number; part: number }

/** Every place in the reel where video seconds [a, b) are seen (one per part that holds some of them). */
export function reelSpans(parts: readonly ReelPart[], a: number, b: number): ReelSpan[] {
  const out: ReelSpan[] = [];
  parts.forEach((p, i) => {
    if (p.src) return;
    const s = Math.max(a, p.start), e = Math.min(b, p.end);
    if (e - s <= 1e-6) return;
    out.push({ at: partStart(parts, i) + (s - p.start) / p.speed, len: (e - s) / p.speed, src: s, speed: p.speed, part: i });
  });
  return out;
}

/** The video second at reel time `t`, and how fast that part plays; null in an added clip or photo, or past the end. */
export function sourceAt(parts: readonly ReelPart[], t: number): { t: number; speed: number } | null {
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i], at = partStart(parts, i);
    if (t >= at - 1e-9 && t <= at + (p.end - p.start) / p.speed + 1e-9) return p.src ? null : { t: p.start + (t - at) * p.speed, speed: p.speed };
  }
  return null;
}
