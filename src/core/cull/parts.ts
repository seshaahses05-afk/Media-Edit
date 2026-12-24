// Keep / reject marks for culling: marking a part, a clip's status, and the
// parts to send to Trim.
import type { CullInfo, CullPart, CullState } from '../../shared/types.js';

export const EMPTY_CULL: CullInfo = { state: null, parts: [] };

/**
 * Marks `from`–`to` as `state` (or clears it with null). Parts it overlaps are cut back; touching
 * parts with the same mark become one. Returns a new, sorted list.
 */
export function markRange(parts: CullPart[], from: number, to: number, state: CullState | null): CullPart[] {
  const a = Math.min(from, to), b = Math.max(from, to);
  const out: CullPart[] = [];
  for (const p of parts) {
    if (p.to <= a || p.from >= b) { out.push({ ...p }); continue; }
    if (p.from < a) out.push({ ...p, to: a });
    if (p.to > b) out.push({ ...p, from: b });
  }
  if (state && b > a) out.push({ from: a, to: b, state });
  out.sort((x, y) => x.from - y.from);
  const merged: CullPart[] = [];
  for (const p of out) {
    const last = merged[merged.length - 1];
    if (last && last.state === p.state && p.from - last.to <= 1e-6) last.to = Math.max(last.to, p.to);
    else merged.push(p);
  }
  return merged.filter((p) => p.to - p.from > 1e-6);
}

/** Kept, Rejected, or null (Unchecked). */
export function cullStatus(info: CullInfo | undefined): CullState | null {
  if (!info) return null;
  if (info.state === 'keep' || info.parts.some((p) => p.state === 'keep')) return 'keep';
  if (info.state === 'reject') return 'reject';
  return null;
}

/**
 * The parts to send to Trim: the parts marked keep; or, for a clip marked keep as a whole, the
 * clip without its rejected parts. Empty when nothing is kept.
 */
export function keptRanges(info: CullInfo | undefined, duration: number): Array<{ from: number; to: number }> {
  if (!info) return [];
  const kept = info.parts.filter((p) => p.state === 'keep').map(({ from, to }) => ({ from, to }));
  if (kept.length) return kept;
  if (info.state !== 'keep' || !(duration > 0)) return [];
  const out: Array<{ from: number; to: number }> = [];
  let t = 0;
  for (const p of info.parts.filter((x) => x.state === 'reject').sort((x, y) => x.from - y.from)) {
    if (p.from > t) out.push({ from: t, to: Math.min(p.from, duration) });
    t = Math.max(t, p.to);
  }
  if (t < duration) out.push({ from: t, to: duration });
  return out.filter((r) => r.to - r.from > 0.05);
}
