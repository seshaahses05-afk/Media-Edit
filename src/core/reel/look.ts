// Reel edit colour looks: a ready look plus brightness, contrast and saturation.
// The same numbers drive the preview (an SVG colour matrix and CSS filters) and the export (FFmpeg's
// colorchannelmixer and lutrgb), in the same order, so the saved reel looks like the preview. Own maths; pure.

export type LookPreset = 'none' | 'warm' | 'cool' | 'bw' | 'vivid' | 'fade' | 'film'
  | 'sepia' | 'golden' | 'tealorange' | 'moody' | 'matte' | 'noir' | 'pastel' | 'vintage' | 'bright' | 'dramatic' | 'cold' | 'rose';

export interface ReelLook {
  preset: LookPreset;
  /** −50 … 50 (0 = unchanged). */
  brightness: number;
  contrast: number;
  /** −100 … 100. */
  saturation: number;
}

export const NO_LOOK: ReelLook = { preset: 'none', brightness: 0, contrast: 0, saturation: 0 };
export const LOOKS: Array<[LookPreset, string]> = [['none', 'Original'], ['warm', 'Warm'], ['cool', 'Cool'], ['bw', 'B&W'], ['vivid', 'Vivid'], ['fade', 'Fade'], ['film', 'Film'],
  // More looks.
  ['sepia', 'Sepia'], ['golden', 'Golden hour'], ['tealorange', 'Teal & orange'], ['moody', 'Moody'], ['matte', 'Matte'], ['noir', 'Noir'],
  ['pastel', 'Pastel'], ['vintage', 'Vintage'], ['bright', 'Bright'], ['dramatic', 'Dramatic'], ['cold', 'Cold'], ['rose', 'Rose']];

type M3 = number[];
const I3: M3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const diag = (r: number, g: number, b: number): M3 => [r, 0, 0, 0, g, 0, 0, 0, b];
const LUMA: M3 = [0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722];
const SEPIA: M3 = [0.393, 0.769, 0.189, 0.349, 0.686, 0.168, 0.272, 0.534, 0.131];
const mix = (a: M3, b: M3, k: number): M3 => a.map((v, i) => v * (1 - k) + b[i] * k);

/** Each look: a colour matrix, then saturation, contrast and brightness factors. */
const PRESETS: Record<LookPreset, { m: M3; sat: number; con: number; bri: number }> = {
  none: { m: I3, sat: 1, con: 1, bri: 1 },
  warm: { m: diag(1.08, 1, 0.86), sat: 1.05, con: 1, bri: 1 },
  cool: { m: diag(0.9, 1, 1.12), sat: 1, con: 1, bri: 1 },
  bw: { m: LUMA, sat: 1, con: 1.08, bri: 1 },
  vivid: { m: I3, sat: 1.35, con: 1.12, bri: 1 },
  fade: { m: I3, sat: 0.8, con: 0.82, bri: 1.05 },
  film: { m: mix(I3, SEPIA, 0.35), sat: 1, con: 1.06, bri: 1 },
  sepia: { m: SEPIA, sat: 1, con: 1, bri: 1 },
  golden: { m: diag(1.12, 1.02, 0.8), sat: 1.1, con: 1.05, bri: 1.03 },
  // Warm skin and reds, cool blues and greens.
  tealorange: { m: [1.12, 0.02, -0.08, -0.04, 1.02, 0.06, -0.06, 0.08, 1.1], sat: 1.15, con: 1.08, bri: 1 },
  moody: { m: diag(0.95, 1, 1.05), sat: 0.75, con: 1.15, bri: 0.9 },
  matte: { m: I3, sat: 0.9, con: 0.85, bri: 1.05 },
  noir: { m: LUMA, sat: 1, con: 1.35, bri: 0.95 },
  pastel: { m: diag(1.04, 1.02, 1.06), sat: 0.7, con: 0.85, bri: 1.12 },
  vintage: { m: mix(I3, SEPIA, 0.5), sat: 0.85, con: 0.9, bri: 1.05 },
  bright: { m: I3, sat: 1.1, con: 1.05, bri: 1.15 },
  dramatic: { m: I3, sat: 1.2, con: 1.3, bri: 0.95 },
  cold: { m: diag(0.85, 0.98, 1.18), sat: 1, con: 1.02, bri: 1 },
  rose: { m: diag(1.1, 0.96, 1.02), sat: 1.05, con: 1, bri: 1.03 },
};

/** Saturation matrix (as CSS saturate()). */
function satMatrix(s: number): M3 {
  return [0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s,
    0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s,
    0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s];
}

function mul(a: M3, b: M3): M3 {
  const out = new Array(9).fill(0);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) for (let k = 0; k < 3; k++) out[r * 3 + c] += a[r * 3 + k] * b[k * 3 + c];
  return out;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** The look as numbers: the colour matrix (look × saturation), and the contrast and brightness factors. */
export function lookParts(l: ReelLook): { matrix: M3; contrast: number; brightness: number } {
  const p = PRESETS[l.preset] ?? PRESETS.none;
  const sat = p.sat * (1 + clamp(l.saturation, -100, 100) / 100);
  return {
    matrix: mul(satMatrix(sat), p.m),
    contrast: p.con * (1 + clamp(l.contrast, -50, 50) / 100),
    brightness: p.bri * (1 + clamp(l.brightness, -50, 50) / 100),
  };
}

const same = (a: M3, b: M3) => a.every((v, i) => Math.abs(v - b[i]) < 1e-6);

export function isPlainLook(l: ReelLook): boolean {
  const p = lookParts(l);
  return same(p.matrix, I3) && Math.abs(p.contrast - 1) < 1e-6 && Math.abs(p.brightness - 1) < 1e-6;
}

const n4 = (v: number) => String(Math.round(v * 10000) / 10000);

/** FFmpeg filters for the look ('' when it changes nothing). Works on 8-bit RGB, like the preview. */
export function lookFilter(l: ReelLook): string {
  if (isPlainLook(l)) return '';
  const { matrix: m, contrast: c, brightness: b } = lookParts(l);
  const names = ['rr', 'rg', 'rb', 'gr', 'gg', 'gb', 'br', 'bg', 'bb'];
  const out = ['format=rgb24'];
  if (!same(m, I3)) out.push('colorchannelmixer=' + names.map((k, i) => `${k}=${n4(m[i])}`).join(':'));
  if (Math.abs(c - 1) > 1e-6 || Math.abs(b - 1) > 1e-6) {
    // Contrast around the middle grey, then brightness; each step kept inside 0 … 255 (as the preview does).
    const e = `clip(clip(val*${n4(c)}+${n4(127.5 * (1 - c))}\\,0\\,255)*${n4(b)}\\,0\\,255)`;
    out.push(`lutrgb=r='${e}':g='${e}':b='${e}'`);
  }
  return out.join(',');
}

/**
 * The preview as an SVG filter (in sRGB, like the export): the colour matrix, then contrast around the middle grey,
 * then brightness, each step kept inside 0 … 1.
 */
export function lookSvgFilter(id: string, l: ReelLook): string {
  const { matrix: m, contrast: c, brightness: b } = lookParts(l);
  const row = (r: number) => `${n4(m[r * 3])} ${n4(m[r * 3 + 1])} ${n4(m[r * 3 + 2])} 0 0`;
  const lin = (slope: number, icpt: number) => ['R', 'G', 'B'].map((ch) => `<feFunc${ch} type="linear" slope="${n4(slope)}" intercept="${n4(icpt)}"/>`).join('');
  return `<filter id="${id}" color-interpolation-filters="sRGB" x="0" y="0" width="100%" height="100%">` +
    `<feColorMatrix type="matrix" values="${row(0)} ${row(1)} ${row(2)} 0 0 0 1 0"/>` +
    `<feComponentTransfer>${lin(c, 0.5 * (1 - c))}</feComponentTransfer>` +
    `<feComponentTransfer>${lin(b, 0)}</feComponentTransfer></filter>`;
}

export function lookFromSaved(raw: unknown): ReelLook {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const fin = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : 0);
  const preset = LOOKS.some(([k]) => k === r.preset) ? (r.preset as LookPreset) : 'none';
  return { preset, brightness: fin(r.brightness, -50, 50), contrast: fin(r.contrast, -50, 50), saturation: fin(r.saturation, -100, 100) };
}
