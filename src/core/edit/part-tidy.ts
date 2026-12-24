// In / Out clips tidy-up: "there are multiple in and out in the single clip" — a
// video's list had Clip 1 and Part 1 over the same footage and parts named Part 1, 5, 6, 3, 4 in time order (a new
// part was named by how many there were, then sorted in by time). Now the names the app gives follow time order, always;
// parts that share footage are found, for a tag and for Tidy up (join them, or keep one). Names typed by hand are
// never changed. Pure; tested.

/** What the tidy-up needs of a part (Cut's parts and the saved clips have it). */
export interface TidyPart { id: number; name: string; inS: number; outS: number; on: boolean; edit?: unknown }

/** A name the app gave: "Part 3", "Clip 1", "Shot 12", "Smooth 2", and Split's "Part 3 (2)". */
const AUTO_NAME = /^(Part|Clip|Shot|Smooth) \d+(?: \(\d+\))*$/;

/** The word of a name the app gave ("Part"), or null for a name typed by hand. */
export function autoWord(name: string): string | null {
  const m = AUTO_NAME.exec(name.trim());
  return m ? m[1] : null;
}

/**
 * The same parts in the same order, the names the app gave numbered again by time: each word counts on its own
 * ("Clip 1, Part 1, Part 2…"). A part whose name changes is a new object; the others are the same objects.
 */
export function renumber<T extends { name: string; inS: number; outS?: number }>(parts: readonly T[]): T[] {
  const order = parts.map((p, i) => i).sort((a, b) => parts[a].inS - parts[b].inS || (parts[a].outS ?? 0) - (parts[b].outS ?? 0) || a - b);
  const count = new Map<string, number>(), names = new Map<number, string>();
  for (const i of order) {
    const w = autoWord(parts[i].name);
    if (!w) continue;
    const n = (count.get(w) ?? 0) + 1;
    count.set(w, n);
    names.set(i, `${w} ${n}`);
  }
  return parts.map((p, i) => (names.has(i) && names.get(i) !== p.name ? { ...p, name: names.get(i)! } : p));
}

/** Footage two parts share (s), 0 when none. */
function shared(a: { inS: number; outS: number }, b: { inS: number; outS: number }): number {
  return Math.max(0, Math.min(a.outS, b.outS) - Math.max(a.inS, b.inS));
}

/**
 * For each part (same order), the indexes of the other parts it shares footage with — more than `tol` s, so parts
 * that only touch (one's Out is the next one's In) do not count.
 */
export function overlapsOf(parts: ReadonlyArray<{ inS: number; outS: number }>, tol = 0.02): number[][] {
  return parts.map((p, i) => parts.flatMap((q, j) => (j !== i && shared(p, q) > tol ? [j] : [])));
}

/** One group of parts that share footage (each with at least one other in the group). */
export interface TidyGroup {
  /** Indexes in the list, by time. */
  parts: number[];
  /** All the same In and Out (within half a frame). */
  same: boolean;
  /** Some have their own edits (captions, a Reel shape…): never joined, only one kept or all. */
  edited: boolean;
}

/** The groups of parts that share footage, in time order; empty when nothing overlaps. */
export function tidyGroups(parts: readonly TidyPart[], frame = 1 / 30): TidyGroup[] {
  const over = overlapsOf(parts, Math.max(0.001, frame / 2));
  const seen = new Set<number>(), groups: TidyGroup[] = [];
  const byTime = parts.map((_, i) => i).sort((a, b) => parts[a].inS - parts[b].inS || a - b);
  for (const start of byTime) {
    if (seen.has(start) || !over[start].length) continue;
    const g: number[] = [], todo = [start];
    seen.add(start);
    while (todo.length) {
      const i = todo.pop()!;
      g.push(i);
      for (const j of over[i]) if (!seen.has(j)) { seen.add(j); todo.push(j); }
    }
    g.sort((a, b) => parts[a].inS - parts[b].inS || a - b);
    const first = parts[g[0]];
    groups.push({
      parts: g,
      same: g.every((i) => Math.abs(parts[i].inS - first.inS) < frame / 2 && Math.abs(parts[i].outS - first.outS) < frame / 2),
      edited: g.some((i) => !!parts[i].edit),
    });
  }
  return groups;
}

/**
 * What to do with one group: `join` — one part from the first In to the last Out (only for a group without own
 * edits; the first part's name and tick); `keep` — only the part with this id stays; `all` — leave them as they are.
 */
export type TidyChoice = { kind: 'join' } | { kind: 'keep'; id: number } | { kind: 'all' };

/** The choice offered first: the same parts are kept once, others joined; parts with own edits stay as they are. */
export function defaultChoice(parts: readonly TidyPart[], g: TidyGroup): TidyChoice {
  if (g.edited) return { kind: 'all' };
  return g.same ? { kind: 'keep', id: parts[g.parts[0]].id } : { kind: 'join' };
}

/** The list after the choices (one per group, in order; a missing one leaves its group), names numbered again. */
export function applyTidy<T extends TidyPart>(parts: readonly T[], groups: readonly TidyGroup[], choices: ReadonlyArray<TidyChoice | undefined>): T[] {
  const drop = new Set<number>(), replace = new Map<number, T>();
  groups.forEach((g, k) => {
    const c = choices[k];
    if (!c || c.kind === 'all') return;
    if (c.kind === 'keep') {
      if (!g.parts.some((i) => parts[i].id === c.id)) return;
      for (const i of g.parts) if (parts[i].id !== c.id) drop.add(i);
      return;
    }
    if (g.edited) return;
    const first = parts[g.parts[0]];
    const inS = Math.min(...g.parts.map((i) => parts[i].inS)), outS = Math.max(...g.parts.map((i) => parts[i].outS));
    replace.set(g.parts[0], { ...first, inS, outS, on: g.parts.some((i) => parts[i].on) });
    for (const i of g.parts.slice(1)) drop.add(i);
  });
  const out = parts.flatMap((p, i) => (drop.has(i) ? [] : [replace.get(i) ?? p]));
  return renumber(out.sort((a, b) => a.inS - b.inS));
}
