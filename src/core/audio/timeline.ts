// Cut-out time for the Audio tool: Delete on a time selection removes that
// time from a sound file, so everything after it moves earlier. Cuts are kept in the original file's seconds;
// these functions turn times on screen ("current", after the cuts) into file times and back.

/** [start, end] in the original file's seconds. */
export type Cut = [number, number];

/** Sorted, with overlapping or touching cuts joined. */
export function mergeCuts(cuts: Cut[]): Cut[] {
  const s = cuts.filter(([a, b]) => b > a).map(([a, b]) => [a, b] as Cut).sort((x, y) => x[0] - y[0]);
  const out: Cut[] = [];
  for (const c of s) {
    const last = out[out.length - 1];
    if (last && c[0] <= last[1] + 1e-9) last[1] = Math.max(last[1], c[1]);
    else out.push(c);
  }
  return out;
}

/** The parts of 0 … `length` that are kept (the time between the cuts), in file seconds. */
export function keptRanges(cuts: Cut[], length: number): Cut[] {
  const out: Cut[] = [];
  let at = 0;
  for (const [a, b] of mergeCuts(cuts)) {
    if (a > at + 1e-6) out.push([at, Math.min(a, length)]);
    at = Math.max(at, b);
  }
  if (length > at + 1e-6) out.push([at, length]);
  return out.filter(([a, b]) => b - a > 1e-6);
}

export function cutTotal(cuts: Cut[]): number {
  return cuts.reduce((n, [a, b]) => n + (b - a), 0);
}

/** Time on screen → time in the file (a time exactly at a cut lands just after it). `cuts` must be merged. */
export function toOrig(t: number, cuts: Cut[]): number {
  let o = t;
  for (const [a, b] of cuts) if (a <= o + 1e-9) o += b - a; else break;
  return o;
}

/** Time in the file → time on screen (a time inside a cut lands where the cut is). `cuts` must be merged. */
export function toCur(o: number, cuts: Cut[]): number {
  let c = o;
  for (const [a, b] of cuts) {
    if (o >= b) c -= b - a;
    else if (o > a) c -= o - a;
  }
  return c;
}

/** The cut a file time falls in, if any. */
export function cutAt(o: number, cuts: Cut[]): Cut | null {
  for (const c of cuts) if (o >= c[0] && o < c[1]) return c;
  return null;
}

/**
 * Drops the cut-out samples from a stream of interleaved samples (file order), for saving.
 * `sampleRate` and `channels` describe the stream.
 */
export class CutFilter {
  private pos = 0;
  private readonly ranges: Array<[number, number]>;
  constructor(cuts: Cut[], sampleRate: number, private readonly channels: number) {
    this.ranges = mergeCuts(cuts).map(([a, b]) => [Math.round(a * sampleRate), Math.round(b * sampleRate)]);
  }

  push(chunk: Float32Array): Float32Array {
    const C = this.channels, frames = chunk.length / C, start = this.pos;
    this.pos += frames;
    if (!this.ranges.some(([a, b]) => a < start + frames && b > start)) return chunk;
    const keep: Float32Array[] = [];
    let i = 0;
    while (i < frames) {
      const s = start + i;
      const inside = this.ranges.find(([a, b]) => s >= a && s < b);
      if (inside) { i = Math.min(frames, inside[1] - start); continue; }
      const next = this.ranges.filter(([a]) => a > s).reduce((m, [a]) => Math.min(m, a), Infinity);
      const end = Math.min(frames, next - start);
      keep.push(chunk.subarray(i * C, end * C));
      i = end;
    }
    const out = new Float32Array(keep.reduce((n, k) => n + k.length, 0));
    let o = 0;
    for (const k of keep) { out.set(k, o); o += k.length; }
    return out;
  }
}
