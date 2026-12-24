// Several items at once in Reel edit (box select). Parts,
// music, texts, stickers and layers picked together (a box, or Shift / Ctrl+click) are deleted in one step, and the
// row items among them move together, keeping their distances. A reel keeps at least one part. Pure; tested.
import type { ReelState } from './part-edit.js';
import { MIN_ITEM } from './reel-items.js';
import type { RowKind } from './rows.js';

export type PickKind = 'part' | RowKind;
export interface Pick { kind: PickKind; id: number }

export const pickKey = (p: Pick) => `${p.kind}:${p.id}`;

/**
 * The picks still in force: only while the one shown selected is among them. Selecting anything else — on the
 * preview, by adding an item, a split… — ends them, so Delete never removes items picked earlier.
 */
export function livePicks(picks: readonly Pick[], sel: { kind: string; id: number } | null): Pick[] {
  return picks.length > 1 && sel && picks.some((p) => p.kind === sel.kind && p.id === sel.id) ? [...picks] : [];
}

/** Picks without repeats, in order; `add` first, then `more`. */
export function joinPicks(add: readonly Pick[], more: readonly Pick[]): Pick[] {
  const seen = new Set<string>(), out: Pick[] = [];
  for (const p of [...add, ...more]) { const k = pickKey(p); if (!seen.has(k)) { seen.add(k); out.push(p); } }
  return out;
}

const LIST = { music: 'music', text: 'texts', sticker: 'stickers', layer: 'layers' } as const;

/**
 * The reel without the picked items. When every part is picked, the parts stay (a reel needs one) and `keptParts`
 * says so; the rest still goes.
 */
export function removePicked(s: ReelState, picks: readonly Pick[]): { change: Partial<ReelState>; keptParts: boolean; removed: number } {
  const ids = (kind: PickKind) => new Set(picks.filter((p) => p.kind === kind).map((p) => p.id));
  const parts = ids('part'), allParts = s.parts.length > 0 && s.parts.every((p) => parts.has(p.id));
  const change: Partial<ReelState> = {};
  let removed = 0;
  if (parts.size && !allParts) { const next = s.parts.filter((p) => !parts.has(p.id)); removed += s.parts.length - next.length; change.parts = next; }
  for (const kind of ['music', 'text', 'sticker', 'layer'] as const) {
    const gone = ids(kind), key = LIST[kind];
    if (!gone.size) continue;
    const list = s[key] as Array<{ id: number }>, next = list.filter((x) => !gone.has(x.id));
    removed += list.length - next.length;
    (change as Record<string, unknown>)[key] = next;
  }
  return { change, keptParts: allParts && parts.size > 0, removed };
}

/**
 * The picked row items moved together by `dt` seconds (from `base`, the reel when the drag began), kept inside the
 * reel as a group: the first does not go before 0, the last not past the end. Parts are not moved this way.
 */
export function movePicked(base: ReelState, picks: readonly Pick[], dt: number, total: number): Partial<ReelState> {
  const rows = picks.filter((p): p is { kind: RowKind; id: number } => p.kind !== 'part');
  if (!rows.length) return {};
  const items = rows.flatMap((p) => (base[LIST[p.kind]] as Array<{ id: number; start: number; length: number }>).filter((x) => x.id === p.id));
  if (!items.length) return {};
  const lo = -Math.min(...items.map((x) => x.start)), hi = Math.max(0, total - MIN_ITEM) - Math.max(...items.map((x) => x.start));
  const d = Math.min(Math.max(dt, lo), Math.max(lo, hi));
  const change: Partial<ReelState> = {};
  for (const kind of ['music', 'text', 'sticker', 'layer'] as const) {
    const ids = new Set(rows.filter((p) => p.kind === kind).map((p) => p.id));
    if (!ids.size) continue;
    const key = LIST[kind];
    (change as Record<string, unknown>)[key] = (base[key] as Array<{ id: number; start: number }>).map((x) => (ids.has(x.id) ? { ...x, start: x.start + d } : x));
  }
  return change;
}
