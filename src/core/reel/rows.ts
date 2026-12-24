// Reel's free rows: one stack of plain rows, row 0 at the bottom. Any row holds
// music, texts, stickers and layers; the main video's parts are one row of their own (`mainRow`), which moves too.
// A higher row is drawn on top. Items in one row never overlap in time. An empty row between others stays where it is,
// like an empty track (a thing dragged to another track stays there). Pure; tested.
import type { ReelMusic, ReelSticker, ReelText } from './reel-items.js';
import type { ReelLayer } from './reel-layer.js';

export interface Stack { mainRow: number; music: ReelMusic[]; texts: ReelText[]; stickers: ReelSticker[]; layers: ReelLayer[] }
export type RowKind = 'music' | 'text' | 'sticker' | 'layer';
export interface RowItem { kind: RowKind; id: number; start: number; length: number; row?: number; caption?: boolean }

const LISTS = { music: 'music', text: 'texts', sticker: 'stickers', layer: 'layers' } as const;
const KINDS = Object.keys(LISTS) as RowKind[];
const overlaps = (a: RowItem, b: RowItem) => a.start < b.start + b.length - 1e-6 && b.start < a.start + a.length - 1e-6;
const same = (a: RowItem, b: { kind: RowKind; id: number }) => a.kind === b.kind && a.id === b.id;
/** Sound rows and picture rows: a row holds music only, or texts, stickers and layers only. */
const sound = (it: RowItem) => it.kind === 'music';

/** Every item in the stack. */
export function rowItems(s: Stack): RowItem[] {
  return KINDS.flatMap((kind) => (s[LISTS[kind]] as Array<{ id: number; start: number; length: number; row?: number }>).map((x) => ({ kind, id: x.id, start: x.start, length: x.length, row: x.row, caption: (x as { caption?: boolean }).caption })));
}

/** How many rows there are up to the highest one used (the main video's included; empty ones between count). */
export const rowCount = (s: Stack) => Math.max(s.mainRow, ...rowItems(s).map((x) => x.row ?? 0)) + 1;

/** The stack with each item's row from `rows` (by kind and id) and the main video's row. */
function withRows(s: Stack, rows: Map<string, number>, mainRow: number): Stack {
  const put = <T extends { id: number; row?: number }>(kind: RowKind, list: T[]) =>
    list.map((x) => { const r = rows.get(`${kind}:${x.id}`); return r === undefined || r === x.row ? x : { ...x, row: r }; });
  return { ...s, mainRow, music: put('music', s.music), texts: put('text', s.texts), stickers: put('sticker', s.stickers), layers: put('layer', s.layers) };
}

/**
 * Makes the rows right after any change:
 * - an item on the main video's row, or over another in its row, or in a row of the other sort (sound / pictures), goes
 * to a new row just above;
 * - a new item (no row yet) goes to the first row free at its time — photos, videos, texts and stickers above the
 *   main video, music under it — or a new row past the last one (captions all share one row);
 * - rows come back whole, an empty row between others kept; a row under the bottom one moves all up.
 * Rows may be given as fractions (x.5 = a new row between two: the rows above move up only when they must).
 */
export function settleRows(s: Stack): Stack {
  const items = rowItems(s), main = s.mainRow;
  const placed: RowItem[] = [];
  const free = (it: RowItem, r: number) => r !== main && !placed.some((p) => p.row === r && (overlaps(p, it) || sound(p) !== sound(it)));
  for (const it of items.filter((x) => x.row !== undefined).sort((a, b) => a.row! - b.row! || a.start - b.start)) {
    let r = it.row!, k = 1;
    // Halfway to the next row each time (always between the two); after many, past every row.
    while (!free(it, r)) r = k < 40 ? it.row! + 1 - 0.5 ** k++ : 1e6 + k++;
    placed.push({ ...it, row: r });
  }
  const fresh = items.filter((x) => x.row === undefined);
  const groups = [fresh.filter((x) => x.kind === 'text' && x.caption), ...fresh.filter((x) => !(x.kind === 'text' && x.caption)).map((x) => [x])].filter((g) => g.length);
  for (const group of groups) {
    const rows = [...new Set([main, ...placed.map((p) => p.row!)])].sort((a, b) => a - b);
    const up = group[0].kind !== 'music';
    const side = up ? rows.filter((r) => r > main) : rows.filter((r) => r < main).reverse();
    const r = side.find((x) => group.every((it) => free(it, x))) ?? (up ? rows[rows.length - 1] + 1 : rows[0] - 1);
    for (const it of group) placed.push({ ...it, row: r });
  }
  const order = [...new Set([main, ...placed.map((p) => p.row!)])].sort((a, b) => a - b);
  const index = new Map<number, number>();
  let last = -Infinity, shift = 0;
  for (const r of order) {
    // A whole row keeps its number (plus any rows put in under it); a fraction takes the row just above its floor;
    // past every row (1e6 …): the next one.
    const want = r >= 1e6 ? last + 1 : Number.isInteger(r) ? r + shift : Math.floor(r) + 1 + shift;
    const v = Math.max(want, last + 1);
    if (Number.isInteger(r) && r < 1e6) shift = v - r;
    index.set(r, v);
    last = v;
  }
  const low = Math.min(...index.values()), up = low < 0 ? -low : 0;
  const at = (r: number) => index.get(r)! + up;
  return withRows(s, new Map(placed.map((p) => [`${p.kind}:${p.id}`, at(p.row!)])), at(main));
}

/** The rows numbered 0, 1, 2 … with no empty ones: after a layer-order change, and for a reel saved before rows. */
export function compactRows(s: Stack): Stack {
  const t = settleRows(s), items = rowItems(t);
  const order = [...new Set([t.mainRow, ...items.map((x) => x.row ?? 0)])].sort((a, b) => a - b);
  const index = new Map(order.map((r, i) => [r, i]));
  return withRows(t, new Map(items.map((x) => [`${x.kind}:${x.id}`, index.get(x.row ?? 0)!])), index.get(t.mainRow)!);
}

/**
 * An item dropped on row `target` (after it was moved in time): there when that row is free then (an empty track above
 * the top one too); under the bottom one, a new row there; on the main video's row or a taken place, a new
 * row just past it, in the drag's direction (nothing else moves).
 */
export function dropOnRow(s: Stack, key: { kind: RowKind; id: number }, target: number): Stack {
  const items = rowItems(s), it = items.find((x) => same(x, key));
  if (!it) return s;
  const from = it.row ?? 0, n = rowCount(s);
  const free = target !== s.mainRow && !items.some((x) => !same(x, key) && x.row === target && overlaps(x, it));
  const row = target >= n ? Math.round(target) : target < 0 ? -1 : free ? target : target + (target >= from ? 0.5 : -0.5);
  return settleRows(withRows(s, new Map([[`${key.kind}:${key.id}`, row]]), s.mainRow));
}

export type Restack = 'front' | 'forward' | 'backward' | 'back';

/**
 * Layer order: a text, sticker or picture (or the main video, `'main'`) brought forward
 * (just over the next thing seen with it), to the front (over everything seen with it), backward or to the back, as in
 * a photo editor. Only what is seen at the same time counts (music is not seen). Null when it is already there.
 */
export function restack(s: Stack, key: { kind: RowKind; id: number } | 'main', how: Restack): Stack | null {
  const seen = rowItems(s).filter((x) => x.kind !== 'music');
  const pick = (above: number[], below: number[]): number | null =>
    how === 'forward' ? (above.length ? Math.min(...above) + 0.5 : null)
      : how === 'front' ? (above.length ? Math.max(...above) + 0.5 : null)
        : how === 'backward' ? (below.length ? Math.max(...below) - 0.5 : null)
          : (below.length ? Math.min(...below) - 0.5 : null);
  if (key === 'main') {
    const rows = seen.map((x) => x.row ?? 0);
    const t = pick(rows.filter((r) => r > s.mainRow), rows.filter((r) => r < s.mainRow));
    return t === null ? null : compactRows({ ...s, mainRow: t });
  }
  const it = seen.find((x) => same(x, key));
  if (!it) return null;
  const me = it.row ?? 0;
  // The main video is seen all through the reel.
  const others = [...seen.filter((x) => !same(x, key) && overlaps(x, it)).map((x) => x.row ?? 0), s.mainRow];
  const t = pick(others.filter((r) => r > me), others.filter((r) => r < me));
  return t === null ? null : compactRows(withRows(s, new Map([[`${key.kind}:${key.id}`, t]]), s.mainRow));
}

/** The main video's row moved to row `target`: onto an empty row it goes there, else the rows between move by one. */
export function moveMainRow(s: Stack, target: number): Stack {
  const t = Math.max(0, Math.min(rowCount(s) - 1, Math.round(target)));
  if (t === s.mainRow) return s;
  if (!rowItems(s).some((x) => (x.row ?? 0) === t)) return settleRows({ ...s, mainRow: t });
  // The rows it passes move by one toward where it was.
  const m = s.mainRow, by = (r: number) => (t > m && r > m && r <= t ? r - 1 : t < m && r >= t && r < m ? r + 1 : r);
  return settleRows(withRows(s, new Map(rowItems(s).map((x) => [`${x.kind}:${x.id}`, by(x.row ?? 0)])), t));
}

/** The things that are seen (not music) during [a, b): under the main video and over it, lowest row first. */
export function seenRows(s: Stack, a = -Infinity, b = Infinity): { under: RowItem[]; over: RowItem[] } {
  const list = rowItems(s).filter((x) => x.kind !== 'music' && x.start < b && a < x.start + x.length).sort((x, y) => (x.row ?? 0) - (y.row ?? 0));
  return { under: list.filter((x) => (x.row ?? 0) < s.mainRow), over: list.filter((x) => (x.row ?? 0) > s.mainRow) };
}

/**
 * A reel saved before free rows: music under the main video, the stickers over it and the texts over them in their
 * old order (T1 …), as they were drawn before.
 */
export function oldRows(s: Stack): Stack {
  return compactRows({
    ...s, mainRow: 0,
    music: s.music.map((m) => ({ ...m, row: -1 })),
    stickers: s.stickers.map((k) => ({ ...k, row: 1 })),
    texts: s.texts.map((t) => ({ ...t, row: 2 + (t.row ?? 0) })),
    layers: s.layers.map((l) => (l.row === undefined ? { ...l, row: 1 } : l)),
  });
}
