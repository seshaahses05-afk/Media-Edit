// One part of a reel as a reel of its own: the editor's Export "Each part as its own file". The
// part keeps its speed, look and way in / out; texts, stickers and music that play during it come along, cut to it
// and moved to start at 0; no transition, no cover. Pure.
import { partLength, partStart } from './reel.js';
import type { ReelState } from './part-edit.js';

/** The part at `index` alone, with what plays during it. */
export function partSlice(r: ReelState, index: number): ReelState {
  const p = r.parts[index];
  if (!p) return { ...r, parts: [], music: [], texts: [], stickers: [], layers: [], cover: null };
  const from = partStart(r.parts, index), len = partLength(p), to = from + len;
  // A timed item (start, length on the reel's clock) cut to the part; null when it is not seen during it.
  const cut = <T extends { start: number; length: number }>(x: T): T | null => {
    const a = Math.max(x.start, from), b = Math.min(x.start + x.length, to);
    return b - a > 0.01 ? { ...x, start: a - from, length: b - a } : null;
  };
  const { trans: _t, ...part } = p;
  return {
    ...r,
    parts: [part],
    texts: r.texts.map(cut).filter((x): x is NonNullable<typeof x> => !!x),
    stickers: r.stickers.map(cut).filter((x): x is NonNullable<typeof x> => !!x),
    // Music also moves its place in the file by what is cut off its start.
    music: r.music.map((m) => { const c = cut(m); return c ? { ...c, offset: m.offset + (c.start + from - m.start) } : null; })
      .filter((x): x is NonNullable<typeof x> => !!x),
    layers: r.layers.map((l) => { const c = cut(l); return c ? { ...c, offset: l.offset + (c.start + from - l.start) } : null; })
      .filter((x): x is NonNullable<typeof x> => !!x),
    cover: null,
  };
}
