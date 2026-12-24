// The real sound wave for the Audio tool's waveform when zoomed in close:
// between two samples the line is drawn as a smooth curve (Catmull-Rom), as audio editors do.

/** Value of the wave at a fractional sample position `pos` (smooth between samples). */
export function waveAt(data: ArrayLike<number>, pos: number): number {
  const n = data.length;
  if (!n) return 0;
  const i = Math.floor(pos), t = pos - i;
  const at = (k: number) => data[Math.max(0, Math.min(n - 1, k))];
  const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
  if (t === 0) return p1;
  return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t);
}

/** Lowest and highest sample in [i0, i1). */
export function minMax(data: ArrayLike<number>, i0: number, i1: number): [number, number] {
  let lo = Infinity, hi = -Infinity;
  for (let i = Math.max(0, i0); i < Math.min(data.length, i1); i++) { const v = data[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
  return lo === Infinity ? [0, 0] : [lo, hi];
}
