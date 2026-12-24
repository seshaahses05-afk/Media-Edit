// Reel edit's music and text: both run on the reel's own clock (after the parts'
// order and speeds), each on its own row under the video track. Music: a sound file from a point in it, with
// volume and fades; music clips never overlap. Text: words drawn on the picture for a while. Pure; tested.
import { fxFromSaved, type TextFx } from './text-styles.js';
import { textAnimFromSaved, type TextAnim } from './text-anim.js';
import { fixFromSaved, type SoundFix } from '../audio/sound-fix.js';

export interface ReelMusic {
  id: number; path: string; name: string;
  /** Its row among Reel's free rows. */
  row?: number;
  /** Where it starts in the reel (s), from where in its file, how long; volume %, fades s. */
  start: number; offset: number; length: number; fileDur: number; volume: number; fadeIn: number; fadeOut: number;
  /** Fixed in the Audio tool: `path` is then the fixed sound, `fix.orig` the file it came from. */
  fix?: SoundFix;
}

export type TextStyle = 'plain' | 'box' | 'outline';

export interface ReelText {
  id: number; text: string; font: string; bold: boolean;
  /** Letter height in % of the picture's width; colour "#RRGGBB"; centre in % of the picture. */
  size: number; color: string; style: TextStyle; x: number; y: number;
  start: number; length: number;
  /** Effects: gradient, outline, shadow, glow, box, spacing…; and the style preset they came from. */
  fx?: TextFx; preset?: string;
  /** How it comes in and goes out. */
  animIn?: TextAnim; animOut?: TextAnim;
  /** Its row among Reel's free rows (before, a text row T1 …); a higher row is drawn on top. */
  row?: number;
  /** Made by Auto captions: all captions share one look. */
  caption?: boolean;
  /** Thunglish caption: each word heard, with its own time on the reel, so captions can be grouped again. */
  capWords?: Array<{ s: number; e: number; w: string }>;
  /** A part's own number text, made by itself for each In / Out part ("Part 1"), renumbered while unchanged. */
  partNo?: boolean;
  /** The number text still follows the numbering pattern ("Part {part} of {total}"); typed over, it is the part's own. */
  auto?: boolean;
  /** The top text, the same on every part. */
  partTitle?: boolean;
}

export const MIN_ITEM = 0.2;
let nextId = 1;
export const newItemId = () => nextId++;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Does [start, end) touch another music clip? */
export function musicFree(list: readonly ReelMusic[], start: number, end: number, except?: number): boolean {
  return !list.some((m) => m.id !== except && m.start < end - 1e-6 && start < m.start + m.length - 1e-6);
}

/** A sound file at reel time `t`, as long as fits before the next clip and the reel's end; null when no room. */
export function addMusic(list: readonly ReelMusic[], file: { path: string; fileDur: number }, t: number, total: number): ReelMusic | null {
  const next = list.filter((m) => m.start > t).reduce((a, m) => Math.min(a, m.start), total);
  const length = Math.min(file.fileDur, next - t, total - t);
  if (length < MIN_ITEM || !musicFree(list, t, t + length)) return null;
  return { id: newItemId(), path: file.path, name: file.path.split(/[\\/]/).pop() ?? file.path, start: t, offset: 0, length, fileDur: file.fileDur, volume: 100, fadeIn: 0, fadeOut: 0 };
}

/** Moves an item by `dt` (kept inside the reel). */
export function moveItem<T extends { start: number; length: number }>(it: T, dt: number, total: number): T {
  return { ...it, start: clamp(it.start + dt, 0, Math.max(0, total - MIN_ITEM)) };
}

/** Drags one end of a music clip (the left end moves the point in the file too) or of a text. */
export function trimItem<T extends { start: number; length: number; offset?: number; fileDur?: number }>(it: T, edge: 'start' | 'end', dt: number, total: number): T {
  if (edge === 'start') {
    const lo = -Math.min(it.start, it.offset ?? Infinity);
    const d = clamp(dt, lo, it.length - MIN_ITEM);
    return { ...it, start: it.start + d, length: it.length - d, ...(it.offset !== undefined ? { offset: it.offset + d } : {}) };
  }
  const max = Math.min(total - it.start, it.fileDur !== undefined ? it.fileDur - (it.offset ?? 0) : Infinity);
  return { ...it, length: clamp(it.length + dt, MIN_ITEM, Math.max(MIN_ITEM, max)) };
}

export function newText(t: number, total: number, font: string): ReelText {
  return { id: newItemId(), text: 'Your text', font, bold: true, size: 9, color: '#FFFFFF', style: 'plain', x: 50, y: 50, start: t, length: Math.max(MIN_ITEM, Math.min(3, total - t)) };
}

/** Texts showing at reel time `t`. */
export const textsAt = (list: readonly ReelText[], t: number) => list.filter((x) => t >= x.start && t < x.start + x.length);

const fin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

export function musicFromSaved(raw: unknown): ReelMusic[] {
  return (Array.isArray(raw) ? raw.slice(0, 20) : []).filter((m) => m && typeof m.path === 'string' && fin(m.start) && fin(m.length) && m.length > 0)
    .map((m) => ({
      id: newItemId(), path: m.path, name: m.path.split(/[\\/]/).pop() ?? m.path, start: Math.max(0, m.start), offset: fin(m.offset) ? Math.max(0, m.offset) : 0,
      length: m.length, fileDur: fin(m.fileDur) ? m.fileDur : (m.offset ?? 0) + m.length, volume: fin(m.volume) ? clamp(m.volume, 0, 200) : 100,
      fadeIn: fin(m.fadeIn) ? clamp(m.fadeIn, 0, 10) : 0, fadeOut: fin(m.fadeOut) ? clamp(m.fadeOut, 0, 10) : 0, ...row(m.row),
      ...(fixFromSaved(m.fix) ? { fix: fixFromSaved(m.fix) } : {}),
    }));
}

const anims = (i?: TextAnim, o?: TextAnim) => ({ ...(i ? { animIn: i } : {}), ...(o ? { animOut: o } : {}) });

/** A saved row, whole and not under 0; rows that overlap are made right by core/reel/rows.ts. */
const row = (r: unknown) => (fin(r) ? { row: Math.max(0, Math.round(r)) } : {});

/** A Thunglish caption's words, when they are all right. */
function capWordsFromSaved(raw: unknown): Array<{ s: number; e: number; w: string }> | undefined {
  if (!Array.isArray(raw) || !raw.length || raw.length > 40) return undefined;
  const ok = raw.every((w) => w && fin(w.s) && fin(w.e) && typeof w.w === 'string');
  return ok ? raw.map((w) => ({ s: w.s, e: w.e, w: String(w.w).slice(0, 60) })) : undefined;
}

/** Saved texts (their rows are made right with the others' by core/reel/rows.ts). */
export function textsFromSaved(raw: unknown): ReelText[] {
  // Room for one-word captions over a long video (before, 500).
  return (Array.isArray(raw) ? raw.slice(0, 5000) : []).filter((t) => t && typeof t.text === 'string' && fin(t.start) && fin(t.length) && t.length > 0)
    .map((t) => ({
      id: newItemId(), text: t.text.slice(0, 200), font: typeof t.font === 'string' ? t.font.slice(0, 80) : 'Segoe UI', bold: t.bold !== false,
      size: fin(t.size) ? clamp(t.size, 2, 30) : 9, color: /^#[0-9a-f]{6}$/i.test(t.color) ? t.color : '#FFFFFF',
      style: (['plain', 'box', 'outline'] as const).includes(t.style) ? t.style : 'plain',
      x: fin(t.x) ? clamp(t.x, 0, 100) : 50, y: fin(t.y) ? clamp(t.y, 0, 100) : 50, start: Math.max(0, t.start), length: t.length,
      fx: fxFromSaved(t.fx), ...(typeof t.preset === 'string' ? { preset: t.preset.slice(0, 40) } : {}),
      ...anims(textAnimFromSaved(t.animIn), textAnimFromSaved(t.animOut)), ...row(t.row),
      ...(t.caption === true ? { caption: true } : {}),
      ...(t.partNo === true ? { partNo: true } : {}),
      ...(t.auto === true ? { auto: true } : t.auto === false ? { auto: false } : {}),
      ...(t.partTitle === true ? { partTitle: true } : {}),
      ...(capWordsFromSaved(t.capWords) ? { capWords: capWordsFromSaved(t.capWords) } : {}),
    }));
}

/** A sticker: a Windows colour emoji, or a simple shape in any colour. */
export type ShapeName = 'rect' | 'arrow' | 'circle' | 'heart' | 'star' | 'roundrect' | 'triangle' | 'diamond' | 'hexagon' | 'ring' | 'bubble'
  | 'burst' | 'check' | 'cross' | 'plus' | 'chevron' | 'line';
export interface ReelSticker {
  id: number; kind: 'emoji' | 'shape'; value: string; color: string;
  /** Size in % of the picture's width, turn in degrees, centre in % of the picture. */
  size: number; rot: number; x: number; y: number;
  start: number; length: number;
  /** Its row among Reel's free rows. */
  row?: number;
}

/** The stickers in groups, each group a tab; the first 30 are kept. */
export const EMOJI_GROUPS: Array<[id: string, name: string, emoji: string[]]> = [
  ['love', 'Love', ['❤️', '🧡', '💛', '💚', '💙', '💜', '🤍', '🖤', '🤎', '💖', '💗', '💓', '💞', '💕', '💘', '💝', '💟', '❣️', '💌', '💋', '😘', '😍', '🥰', '💑', '💏', '😻']],
  ['faces', 'Faces', ['😀', '😃', '😄', '😁', '😆', '😅', '😂', '🤣', '😊', '😇', '🙂', '😉', '😌', '😋', '😜', '🤪', '😎', '🤩', '🥳', '😏', '🤔', '🤗', '🤭', '😮', '😲', '😱', '😢', '😭', '😡', '🥺', '😴', '🤯', '😬', '🙄', '🥹', '😤']],
  ['hands', 'Hands', ['👍', '👎', '👏', '🙌', '🙏', '👌', '✌️', '🤞', '🤟', '🤘', '👋', '💪', '✋', '👉', '👈', '👆', '👇', '☝️', '🤝', '✍️', '🫡']],
  ['party', 'Party', ['🎉', '🎊', '🎈', '🎂', '🍰', '🧁', '🎁', '🥂', '🍾', '🎆', '🎇', '✨', '🎶', '🎵', '🎤', '🎧', '🕺', '💃', '🪅', '🎀']],
  ['wedding', 'Wedding', ['💍', '👰', '🤵', '💐', '🌸', '🌹', '🌺', '🌷', '🕊️', '💒', '👑', '💎', '🔔', '🪔', '🛕', '🕌', '⛪', '🥻', '👗', '🤴', '👸']],
  ['nature', 'Nature', ['☀️', '🌙', '⭐', '🌟', '💫', '🌈', '☁️', '⛅', '🌧️', '❄️', '🔥', '💧', '🌊', '🌴', '🌳', '🍀', '🌻', '🌼', '🍁', '🦋', '🐾', '🌍', '🐶', '🐱', '🦚', '🐘']],
  ['food', 'Food', ['☕', '🍵', '🍕', '🍔', '🍟', '🌮', '🍩', '🍪', '🍫', '🍦', '🍓', '🍉', '🍎', '🥭', '🍌', '🍿', '🥤', '🍹', '🍛', '🍚', '🥥']],
  ['travel', 'Travel & sport', ['📍', '✈️', '🚗', '🏍️', '🚀', '🏖️', '🏔️', '🏕️', '🗺️', '🧳', '🚆', '⛵', '⚽', '🏏', '🏀', '🏸', '🏆', '🥇', '🎯', '🏋️', '🚴', '🏃']],
  ['symbols', 'Symbols', ['💯', '✅', '❌', '❗', '❓', '⚡', '💥', '💢', '💬', '💭', '📢', '📣', '🆕', '🆒', '🔝', '▶️', '⏩', '📸', '🎬', '🎥', '📱', '💰', '💡', '🔒', '⏰', '👀', '🎮', '📚']],
];
export const EMOJI = EMOJI_GROUPS.flatMap(([, , list]) => list);
/** Rectangle added with the timeline's Shapes tool; more shapes, each in any colour. */
export const SHAPES: Array<[ShapeName, string]> = [
  ['rect', 'Rectangle'], ['roundrect', 'Rounded box'], ['circle', 'Circle'], ['ring', 'Ring'], ['triangle', 'Triangle'], ['diamond', 'Diamond'],
  ['hexagon', 'Hexagon'], ['star', 'Star'], ['heart', 'Heart'], ['burst', 'Burst'], ['bubble', 'Speech bubble'], ['arrow', 'Arrow'],
  ['chevron', 'Chevron'], ['check', 'Tick'], ['cross', 'Cross'], ['plus', 'Plus'], ['line', 'Line'],
];

export function newSticker(t: number, total: number, kind: 'emoji' | 'shape', value: string): ReelSticker {
  return { id: newItemId(), kind, value, color: '#FFD43B', size: 22, rot: 0, x: 50, y: 35, start: t, length: Math.max(MIN_ITEM, Math.min(3, total - t)) };
}

export const stickersAt = (list: readonly ReelSticker[], t: number) => list.filter((x) => t >= x.start && t < x.start + x.length);

export function stickersFromSaved(raw: unknown): ReelSticker[] {
  return (Array.isArray(raw) ? raw.slice(0, 50) : []).filter((s) => s && (s.kind === 'emoji' || s.kind === 'shape') && typeof s.value === 'string' && fin(s.start) && fin(s.length) && s.length > 0)
    .filter((s) => s.kind === 'emoji' ? EMOJI.includes(s.value) : SHAPES.some(([k]) => k === s.value))
    .map((s) => ({
      id: newItemId(), kind: s.kind, value: s.value, color: /^#[0-9a-f]{6}$/i.test(s.color) ? s.color : '#FFD43B',
      size: fin(s.size) ? clamp(s.size, 4, 80) : 22, rot: fin(s.rot) ? clamp(s.rot, -180, 180) : 0,
      x: fin(s.x) ? clamp(s.x, 0, 100) : 50, y: fin(s.y) ? clamp(s.y, 0, 100) : 50, start: Math.max(0, s.start), length: s.length, ...row(s.row),
    }));
}
