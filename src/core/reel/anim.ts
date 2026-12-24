// Reel edit part animations: how a part comes in and goes out — Fade, Slide ×4,
// Zoom in / out, Jump, Flip, Squeeze, Stretch, Spin, Shake, Pop, Swing — each 0.3, 0.5, 1 or 1.5 s. Every
// animation is one formula (anim-expr.ts) for both the preview and the export, so they move the same. Pure.
import { abs, add, cos, fnum, max, mul, P, sin, sub, type X } from './anim-expr.js';

export type AnimKind = 'fade' | 'slideleft' | 'slideright' | 'slideup' | 'slidedown' | 'zoomin' | 'zoomout' | 'jump'
  | 'flip' | 'squeeze' | 'stretch' | 'spin' | 'shake' | 'pop' | 'swing';
export interface PartAnim { kind: AnimKind; dur: number }
/** A part's animations: coming in, going out. */
export interface PartAnims { animIn?: PartAnim; animOut?: PartAnim }

export const ANIMS: Array<[AnimKind, string]> = [
  ['fade', 'Fade'], ['slideleft', 'Slide left'], ['slideright', 'Slide right'], ['slideup', 'Slide up'], ['slidedown', 'Slide down'],
  ['zoomin', 'Zoom in'], ['zoomout', 'Zoom out'], ['jump', 'Jump'], ['flip', 'Flip'], ['squeeze', 'Squeeze'], ['stretch', 'Stretch'],
  ['spin', 'Spin'], ['shake', 'Shake'], ['pop', 'Pop'], ['swing', 'Swing'],
];
export const ANIM_DURS = [0.3, 0.5, 1, 1.5];
export const ANIM_DEFAULT = 0.5;

/**
 * Where the picture is: moved by dx, dy (parts of the frame's width / height), scaled by sx, sy about its centre,
 * turned by rot (radians, clockwise), and how much of it shows over black (alpha).
 */
export interface AnimState { dx: number; dy: number; sx: number; sy: number; rot: number; alpha: number }
export type AnimValue = keyof AnimState;
export const STILL: AnimState = { dx: 0, dy: 0, sx: 1, sy: 1, rot: 0, alpha: 1 };

const PI = Math.PI;

/**
 * The formulas of one animation. p runs 0 → 1 as a part comes in (0 = furthest away); going out it runs 1 → 0, so
 * an out animation is the in one played backwards — except that slides and spins leave the way they move.
 */
export function shape(kind: AnimKind, out: boolean, dur: number): Partial<Record<AnimValue, X>> {
  const u = sub(1, P), u2 = mul(u, u), e = sub(1, u2), sg = out ? -1 : 1;
  switch (kind) {
    case 'fade': return { alpha: P };
    case 'slideleft': return { dx: mul(sg, u2) };
    case 'slideright': return { dx: mul(-sg, u2) };
    case 'slideup': return { dy: mul(sg, u2) };
    case 'slidedown': return { dy: mul(-sg, u2) };
    case 'zoomin': case 'zoomout': {
      // Zoom in comes towards you (grows from nothing, or grows past the frame going out); Zoom out goes away.
      const s = (kind === 'zoomin') !== out ? max(0.02, e) : add(1, mul(0.6, u2));
      return { sx: s, sy: s };
    }
    case 'jump': return { dy: mul(-1, mul(u2, abs(cos(mul(2.5 * PI, P))))) };
    case 'flip': return { sx: max(0.02, sin(mul(PI / 2, P))) };
    case 'squeeze': return { sy: max(0.02, e) };
    case 'stretch': {
      const w = mul(mul(0.5, u), cos(mul(3 * PI, P)));
      return { sx: add(1, w), sy: max(0.02, sub(1, w)) };
    }
    case 'spin': { const s = max(0.02, e); return { rot: mul(-2 * PI * sg, u2), sx: s, sy: s }; }
    // Shaking about 10 times a second, whatever the length.
    case 'shake': return { dx: mul(mul(0.05, u), sin(mul(20 * PI * dur, P))), dy: mul(mul(0.03, u), sin(mul(26 * PI * dur, P))) };
    case 'pop': {
      // Grows a little past full size, then settles.
      const s = max(0.02, add(sub(1, mul(2.70158, mul(u2, u))), mul(1.70158, u2)));
      return { sx: s, sy: s };
    }
    case 'swing': return { rot: mul(mul(0.5, u), cos(mul(3 * PI, P))) };
  }
}

/** The state of an animation at progress p. */
export function stateOf(kind: AnimKind, out: boolean, dur: number, p: number): AnimState {
  const f = shape(kind, out, dur), s = { ...STILL };
  for (const key of Object.keys(f) as AnimValue[]) s[key] = f[key]!.v(Math.max(0, Math.min(1, p)));
  return s;
}

/** How long the in and out animations of something `length` seconds long really are (each at most half of it). */
export function animDurs(a: { animIn?: { dur: number }; animOut?: { dur: number } }, length: number): { din: number; dout: number } {
  const half = Math.max(0, length / 2);
  return { din: a.animIn ? Math.min(a.animIn.dur, half) : 0, dout: a.animOut ? Math.min(a.animOut.dur, half) : 0 };
}

/** The state `local` seconds after the start of something `length` long with animations `a`. */
export function animAt(a: PartAnims, local: number, length: number): AnimState {
  const { din, dout } = animDurs(a, length);
  if (a.animIn && din > 0 && local < din) return stateOf(a.animIn.kind, false, din, local / din);
  if (a.animOut && dout > 0 && local > length - dout) return stateOf(a.animOut.kind, true, dout, (length - local) / dout);
  return { ...STILL };
}

/** Does this value ever change for these animations? */
export const animMoves = (a: PartAnims, value: AnimValue): boolean =>
  [a.animIn && shape(a.animIn.kind, false, a.animIn.dur), a.animOut && shape(a.animOut.kind, true, a.animOut.dur)].some((f) => !!f && !!f[value]);

/**
 * The FFmpeg expression of one value over something `length` long (t = seconds since it started), or null when the
 * value never changes.
 */
export function animExpr(a: PartAnims, length: number, value: AnimValue): string | null {
  if (!animMoves(a, value)) return null;
  const { din, dout } = animDurs(a, length), rest = fnum(STILL[value]);
  const part = (anim: PartAnim | undefined, out: boolean, d: number, p: string) => {
    const f = anim && d > 0 ? shape(anim.kind, out, d)[value] : undefined;
    return f ? f.s(p) : rest;
  };
  let e = rest;
  if (a.animOut && dout > 0) e = `if(gt(t\\,${fnum(length - dout)})\\,${part(a.animOut, true, dout, `clip((${fnum(length)}-t)/${fnum(dout)}\\,0\\,1)`)}\\,${e})`;
  if (a.animIn && din > 0) e = `if(lt(t\\,${fnum(din)})\\,${part(a.animIn, false, din, `clip(t/${fnum(din)}\\,0\\,1)`)}\\,${e})`;
  return e;
}

const fin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** A saved animation checked (unknown kinds and lengths are dropped). */
export function animFromSaved(raw: unknown, kinds: ReadonlyArray<readonly [string, string]> = ANIMS): PartAnim | undefined {
  const a = raw as { kind?: unknown; dur?: unknown } | null;
  if (!a || !kinds.some(([k]) => k === a.kind) || !fin(a.dur) || !ANIM_DURS.includes(a.dur)) return undefined;
  return { kind: a.kind as AnimKind, dur: a.dur };
}
