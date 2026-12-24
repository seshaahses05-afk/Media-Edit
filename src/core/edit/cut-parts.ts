// The Video tool's Cut parts: Trim's In / Out parts and the Clips list became
// one list. Videos saved before keep their work: both old lists are read into the new one. Pure.
import { renumber } from './part-tidy.js';

/** `edit`: the part's own edits as saved, read by the Video tool. */
export interface CutPart {
  id: number; name: string; inS: number; outS: number; on: boolean; edit?: unknown;
  /** Its own bottom text in Split into parts' Reel layout; none: the automatic "Part N of T". */
  bottom?: string;
}

const fin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/**
 * One list from saved Clips (`clips`, with names and ticks) and saved Trim parts (`trimParts`, unnamed, all
 * saved): in time order, a range that is in both kept once, numbered again from 1. The names the app gave follow
 * time order.
 */
export function mergeParts(clips: unknown, trimParts: unknown): CutPart[] {
  type Raw = { inS?: unknown; outS?: unknown; name?: unknown; on?: unknown; edit?: unknown; bottom?: unknown };
  const valid = (x: Raw | null): x is Raw & { inS: number; outS: number } => !!x && fin(x.inS) && fin(x.outS) && x.outS > x.inS;
  const named = (Array.isArray(clips) ? clips as Raw[] : []).filter(valid)
    .map((c) => ({ name: String(c.name ?? '').slice(0, 80), inS: c.inS, outS: c.outS, on: c.on !== false, ...(c.edit ? { edit: c.edit } : {}), ...(typeof c.bottom === 'string' ? { bottom: c.bottom.slice(0, 200) } : {}) }));
  const trims = (Array.isArray(trimParts) ? trimParts as Raw[] : []).filter(valid)
    .map((p, i) => ({ name: `Part ${i + 1}`, inS: p.inS, outS: p.outS, on: true }));
  const same = (a: { inS: number; outS: number }, b: { inS: number; outS: number }) => Math.abs(a.inS - b.inS) < 1e-3 && Math.abs(a.outS - b.outS) < 1e-3;
  const all = [...named, ...trims.filter((t) => !named.some((c) => same(c, t)))].sort((a, b) => a.inS - b.inS);
  return renumber(all.map((p, i) => ({ id: i + 1, ...p })));
}
