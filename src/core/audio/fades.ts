// Fade in / fade out for the Audio tool: a length and a curve for each end.
// The five curves are the power curves FFmpeg's afade also has, so what you hear while playing is
// exactly what "Save with fades" writes.

export interface Fade {
  /** Seconds. */
  len: number;
  /** −2 … 2: below 0 starts slowly (x³, x²), 0 is a straight line, above 0 rises quickly (√x, ∛x). */
  curve: number;
}

export const NO_FADE: Fade = { len: 0, curve: 0 };

const POWERS = [3, 2, 1, 1 / 2, 1 / 3];
/** FFmpeg afade curve names for the same shapes (gain = x^power). */
export const AFADE_CURVES = ['cub', 'qua', 'tri', 'squ', 'cbr'];
export const CURVE_NAMES = ['Slow ×3', 'Slow', 'Linear', 'Fast', 'Fast ×3'];

export function clampCurve(c: number): number {
  return Math.max(-2, Math.min(2, Math.round(Number.isFinite(c) ? c : 0)));
}

/** Gain (0–1) of one fade, `x` = 0 at the silent end, 1 at full level. */
export function curveGain(x: number, curve: number): number {
  const v = Math.max(0, Math.min(1, x));
  return Math.pow(v, POWERS[clampCurve(curve) + 2]);
}

/** Gain at time `t` of a file `duration` seconds long with these fades. */
export function fadeGain(t: number, duration: number, fin: Fade, fout: Fade): number {
  let g = 1;
  if (fin.len > 0 && t < fin.len) g *= curveGain(t / fin.len, fin.curve);
  if (fout.len > 0 && t > duration - fout.len) g *= curveGain((duration - t) / fout.len, fout.curve);
  return t < 0 || t > duration ? 0 : g;
}

/** Keeps both fades inside the file without overlapping (the one being changed gives way last). */
export function fitFades(duration: number, fin: Fade, fout: Fade, changed: 'in' | 'out'): [Fade, Fade] {
  const d = Math.max(0, duration);
  const a = { len: Math.max(0, Math.min(d, fin.len)), curve: clampCurve(fin.curve) };
  const b = { len: Math.max(0, Math.min(d, fout.len)), curve: clampCurve(fout.curve) };
  if (a.len + b.len > d) {
    if (changed === 'in') a.len = d - b.len;
    else b.len = d - a.len;
  }
  return [a, b];
}
