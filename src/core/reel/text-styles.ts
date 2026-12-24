// Reel edit text styles: effects a text can have — a second colour for a gradient,
// an outline, a hard or soft shadow, a glow, a box or highlighter behind it, letter spacing, capitals, italic, a
// glitch split — and 24 ready styles made of them. Fonts are ones Windows has (with fallbacks). Pure; own code.
import type { TextStyle } from './reel-items.js';

export interface TextFx {
  /** Bottom colour of a top-to-bottom gradient (the text colour is the top). */
  fill2?: string;
  stroke?: string;
  /** Outline width in % of the letter height. */
  strokeW?: number;
  shadow?: string;
  /** Shadow offset and softness in % of the letter height. */
  shadowX?: number; shadowY?: number; shadowBlur?: number;
  glow?: string;
  /** Colour of the box (style 'box') and how round its corners are (0–1). */
  boxColor?: string; boxRadius?: number;
  /** Letter spacing in % of the letter height. */
  spacing?: number;
  caps?: boolean; italic?: boolean; glitch?: boolean;
  /** Font weight (100–900); `bold` is used when missing. */
  weight?: number;
}

export interface TextPreset { id: string; name: string; font: string; bold: boolean; color: string; style: TextStyle; fx: TextFx }

const P = (id: string, name: string, font: string, color: string, style: TextStyle, fx: TextFx, bold = true): TextPreset => ({ id, name, font, bold, color, style, fx });

export const TEXT_PRESETS: TextPreset[] = [
  P('classic', 'Classic', 'Segoe UI', '#FFFFFF', 'plain', { shadow: '#00000080', shadowY: 4, shadowBlur: 8 }),
  P('outline', 'Bold outline', 'Arial Black', '#FFFFFF', 'plain', { stroke: '#000000', strokeW: 12 }),
  P('subtitle', 'Subtitle box', 'Segoe UI', '#FFFFFF', 'box', { boxColor: '#000000B3', boxRadius: 0.3 }),
  P('neonpink', 'Neon pink', 'Segoe UI', '#FFE4F5', 'plain', { glow: '#FF2BD6', stroke: '#FF2BD6', strokeW: 3 }),
  P('neonblue', 'Neon blue', 'Bahnschrift', '#E0FBFF', 'plain', { glow: '#18D8FF', stroke: '#18D8FF', strokeW: 3 }),
  P('sunset', 'Sunset', 'Arial Black', '#FFD23F', 'plain', { fill2: '#FF3D7F', shadow: '#00000066', shadowY: 5, shadowBlur: 10 }),
  P('ocean', 'Ocean', 'Arial Black', '#7FFFEA', 'plain', { fill2: '#1E6BFF', shadow: '#00000066', shadowY: 5, shadowBlur: 10 }),
  P('gold', 'Gold', 'Georgia', '#FFF3B0', 'plain', { fill2: '#C8901E', stroke: '#6B4A0B', strokeW: 3, shadow: '#00000080', shadowY: 4, shadowBlur: 6 }),
  P('chrome', 'Chrome', 'Arial Black', '#FFFFFF', 'plain', { fill2: '#8A94A3', stroke: '#3B4250', strokeW: 4, shadow: '#000000AA', shadowY: 5, shadowBlur: 4 }),
  P('retro', 'Retro 80s', 'Impact', '#FF4FB8', 'plain', { shadow: '#2DE2FF', shadowX: 7, shadowY: 7, shadowBlur: 0, caps: true, italic: true }),
  P('comic', 'Comic', 'Impact', '#FFE14D', 'plain', { stroke: '#000000', strokeW: 10, shadow: '#000000', shadowX: 6, shadowY: 6, shadowBlur: 0, caps: true }),
  P('hand', 'Handwritten', 'Segoe Script', '#FFFFFF', 'plain', { shadow: '#00000099', shadowY: 3, shadowBlur: 6 }, false),
  P('elegant', 'Elegant serif', 'Georgia', '#F6E7C8', 'plain', { italic: true, spacing: 4, shadow: '#00000080', shadowY: 3, shadowBlur: 8 }, false),
  P('typewriter', 'Typewriter', 'Consolas', '#1E1E1E', 'box', { boxColor: '#F4EEDC', boxRadius: 0.05 }, false),
  P('highlight', 'Highlighter', 'Segoe UI', '#111111', 'box', { boxColor: '#FFE94A', boxRadius: 0.1 }),
  P('bubble', 'Bubble', 'Segoe UI', '#1B1B1B', 'box', { boxColor: '#FFFFFF', boxRadius: 1 }),
  P('longshadow', 'Long shadow', 'Arial Black', '#FFFFFF', 'plain', { shadow: '#00000099', shadowX: 10, shadowY: 10, shadowBlur: 0 }),
  P('glitch', 'Glitch', 'Bahnschrift', '#FFFFFF', 'plain', { glitch: true, caps: true }),
  P('stamp', 'Stamp', 'Impact', '#FF3B3B', 'plain', { stroke: '#FF3B3B', strokeW: 2, caps: true, spacing: 8, italic: false }),
  P('minimal', 'Minimal', 'Segoe UI', '#FFFFFF', 'plain', { weight: 300, spacing: 18, caps: true }, false),
  P('fire', 'Fire', 'Impact', '#FFF16A', 'plain', { fill2: '#FF3A00', glow: '#FF6A00', caps: true }),
  P('ice', 'Ice', 'Bahnschrift', '#FFFFFF', 'plain', { fill2: '#9FD8FF', glow: '#4FB3FF', stroke: '#2A7BC0', strokeW: 2 }),
  P('wedding', 'Wedding script', 'Segoe Script', '#FFFFFF', 'plain', { glow: '#FFD9E6', shadow: '#00000055', shadowY: 2, shadowBlur: 6 }, false),
  P('cinema', 'Cinema caption', 'Segoe UI', '#F2F2F2', 'plain', { weight: 600, spacing: 28, caps: true, shadow: '#000000CC', shadowY: 2, shadowBlur: 6 }),
  // Thunglish caption's first look: dark words on a teal box, like the sample it was made from.
  P('teal', 'Teal box', 'Segoe UI', '#0B1F24', 'box', { boxColor: '#3CC8B8', boxRadius: 0.22, weight: 800 }),
];

const hex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(v);
const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : undefined);

/** Text effects read back from saved marks (anything unknown or out of range is left out). */
export function fxFromSaved(raw: unknown): TextFx {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const fx: TextFx = {};
  for (const k of ['fill2', 'stroke', 'shadow', 'glow', 'boxColor'] as const) if (hex(r[k])) fx[k] = r[k] as string;
  const n = (k: 'strokeW' | 'shadowX' | 'shadowY' | 'shadowBlur' | 'spacing' | 'boxRadius' | 'weight', lo: number, hi: number) => { const v = num(r[k], lo, hi); if (v !== undefined) fx[k] = v; };
  n('strokeW', 0, 30); n('shadowX', -30, 30); n('shadowY', -30, 30); n('shadowBlur', 0, 40); n('spacing', 0, 60); n('boxRadius', 0, 1); n('weight', 100, 900);
  for (const k of ['caps', 'italic', 'glitch'] as const) if (r[k] === true) fx[k] = true;
  return fx;
}
