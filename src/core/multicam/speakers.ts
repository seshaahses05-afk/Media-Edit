// Multicam Auto edit: who is speaking, moment by moment, from each person's
// loudness curve (the one Multicam reads for syncing). Each person's own quiet level is found first, so room noise
// is not talking; a person speaks when clearly above it and clearly louder than the others (camera mics hear
// everyone, the nearest louder). Pure.

/** A person's sound: loudness samples per second and where its file starts on the shared clock. */
export interface Voice { values: ArrayLike<number>; rate: number; offset: number }

/** Every this many seconds, one decision. */
export const STEP = 0.1;

const quantile = (sorted: number[], q: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(q * (sorted.length - 1))))] : 0);

/** The loudest sample around shared time t (±0.15 s), 0 outside the file. */
function levelAt(v: Voice, t: number): number {
  const i0 = Math.floor((t - 0.15 - v.offset) * v.rate), i1 = Math.ceil((t + 0.15 - v.offset) * v.rate);
  let m = 0;
  for (let i = Math.max(0, i0); i <= Math.min(v.values.length - 1, i1); i++) m = Math.max(m, v.values[i]);
  return m;
}

/**
 * Who speaks every STEP seconds from `from` to `to`: for each moment, the indexes of the people speaking (empty =
 * nobody). `dominance`: how much louder one person must be to count as the only speaker when others are heard too;
 * `hold`: a pause between words that still counts as talking (s).
 */
export function whoSpeaks(voices: Voice[], from: number, to: number, opts: { threshold?: number; dominance?: number; hold?: number } = {}): number[][] {
  const threshold = opts.threshold ?? 0.22, dominance = opts.dominance ?? 2;
  const n = Math.max(0, Math.round((to - from) / STEP));
  const levels = voices.map((v) => Array.from({ length: n }, (_x, k) => levelAt(v, from + (k + 0.5) * STEP)));
  // Each person's quiet level (their quietest moments) and loud level (top twentieth), over this stretch. Someone
  // who hardly ever pauses has no real quiet level: then silence (0) is the floor. A person's range is never taken
  // as less than a quarter of the loudest person's, so a silent mic's room noise is not scaled up into talking.
  const sorted = levels.map((l) => [...l].sort((a, b) => a - b)), loudest = Math.max(1e-4, ...sorted.map((s) => quantile(s, 0.95)));
  const scale = sorted.map((s) => {
    const peak = quantile(s, 0.95);
    let floor = quantile(s, 0.05);
    if (peak - floor < peak * 0.3) floor = 0;
    return { floor, span: Math.max(loudest * 0.25, peak - floor) };
  });
  const raw: number[][] = [];
  for (let k = 0; k < n; k++) {
    const heard = levels.map((l, p) => ({ p, v: (l[k] - scale[p].floor) / scale[p].span })).filter((x) => x.v > threshold).sort((a, b) => b.v - a.v);
    // Someone much louder than the next is the only speaker (the others' mics only hear them).
    raw.push(heard.filter((x) => x.v * dominance >= heard[0].v).map((x) => x.p));
  }
  // The gaps between words (under about 0.3 s each side) still count as talking, so two people talking at once stay
  // "both" instead of flickering between them.
  const hold = Math.round((opts.hold ?? 0.3) / STEP);
  return raw.map((_x, k) => voices.map((_v, p) => p).filter((p) => {
    for (let j = Math.max(0, k - hold); j <= Math.min(n - 1, k + hold); j++) if (raw[j].includes(p)) return true;
    return false;
  }));
}
