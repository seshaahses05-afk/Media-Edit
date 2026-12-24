// A tiny formula builder for Reel edit animations: each animation is written once
// and gives both a number (the preview, at progress p) and an FFmpeg expression (the export, with p as an
// expression of the time t). So the saved reel moves exactly as the preview. Pure.

/** A formula of the progress p (0 … 1). */
export interface X {
  v(p: number): number;
  /** The FFmpeg expression, with `p` standing for the progress expression (commas escaped for a filter graph). */
  s(p: string): string;
}

/** A number for FFmpeg: at most 6 decimals, never "1e-7". */
export const fnum = (n: number): string => {
  const r = Math.round(n * 1e6) / 1e6;
  return Object.is(r, -0) ? '0' : String(r);
};

export const k = (n: number): X => ({ v: () => n, s: () => (n < 0 ? `(${fnum(n)})` : fnum(n)) });
export const P: X = { v: (p) => p, s: (p) => p };

const wrap = (a: X | number): X => (typeof a === 'number' ? k(a) : a);

const bin = (op: string, f: (a: number, b: number) => number) => (a: X | number, b: X | number): X => {
  const A = wrap(a), B = wrap(b);
  return { v: (p) => f(A.v(p), B.v(p)), s: (p) => `(${A.s(p)}${op}${B.s(p)})` };
};

const fn = (name: string, f: (...a: number[]) => number) => (...args: Array<X | number>): X => {
  const A = args.map(wrap);
  return { v: (p) => f(...A.map((x) => x.v(p))), s: (p) => `${name}(${A.map((x) => x.s(p)).join('\\,')})` };
};

export const add = bin('+', (a, b) => a + b);
export const sub = bin('-', (a, b) => a - b);
export const mul = bin('*', (a, b) => a * b);
export const sin = fn('sin', Math.sin);
export const cos = fn('cos', Math.cos);
export const abs = fn('abs', Math.abs);
export const max = fn('max', Math.max);
export const min = fn('min', Math.min);
