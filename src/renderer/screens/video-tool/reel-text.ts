// Reel edit's text panel: a Style tab — 24 ready styles, the words, a font
// installed on this PC, bold, Plain / Box / Outline, size and colour — and an Animation tab (reel-anim-sheet.ts).
// The drawing is in text-draw.ts.
import type { ReelText, TextStyle } from '../../../core/reel/reel-items.js';
import { TEXT_PRESETS, type TextPreset } from '../../../core/reel/text-styles.js';
import { drawReelText } from './text-draw.js';
import { textAnimPanel, type AnimSide } from './reel-anim-sheet.js';
import { h } from '../../lib/dom.js';
import { icon } from '../../icons/icons.js';
import { syncRange } from '../../lib/range-fill.js';

export { drawReelText, textFrames, textPicture } from './text-draw.js';

let fontList: string[] | null = null;
const FALLBACK = ['Segoe UI', 'Arial', 'Arial Black', 'Bahnschrift', 'Calibri', 'Cambria', 'Comic Sans MS', 'Consolas', 'Georgia', 'Impact', 'Segoe Print', 'Segoe Script', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana'];

/** Font names installed on this PC (the system's own list; a short list of Windows fonts if it cannot be read). */
export async function pcFonts(): Promise<string[]> {
  if (fontList) return fontList;
  try {
    const q = (window as unknown as { queryLocalFonts?: () => Promise<Array<{ family: string }>> }).queryLocalFonts;
    const all = q ? await q() : [];
    fontList = [...new Set(all.map((f) => f.family))].sort((a, b) => a.localeCompare(b));
  } catch { fontList = []; }
  if (!fontList.length) fontList = FALLBACK;
  return fontList;
}

const COLOURS = ['#FFFFFF', '#000000', '#FFD43B', '#FF6B6B', '#45E397', '#4C9EFF', '#C77DFF', '#FF9F43'];
const STYLES: Array<[TextStyle, string]> = [['plain', 'Plain'], ['box', 'Box'], ['outline', 'Outline']];

export interface TextActions { set(change: Partial<ReelText>, done: boolean): void; remove(): void }
export type TextTab = 'style' | 'anim';
export interface TextView { tab: TextTab; side: AnimSide; setTab(tab: TextTab): void; setSide(side: AnimSide): void; showAnim(): void }

/** A small sample of a style ("Aa" drawn with it). */
function styleTile(p: TextPreset): HTMLCanvasElement {
  const c = h('canvas', { class: 'rp-style-pic', width: 132, height: 72 }) as HTMLCanvasElement;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#2C3A47';
  ctx.fillRect(0, 0, c.width, c.height);
  drawReelText(ctx, { id: 0, text: 'Aa', font: p.font, bold: p.bold, size: 28, color: p.color, style: p.style, fx: p.fx, x: 50, y: 52, start: 0, length: 1 }, c.width, c.height);
  return c;
}

/** Applies a style: font, weight, colour, Plain / Box / Outline and the effects; the words, size and place stay. */
export function applyPreset(p: TextPreset): Partial<ReelText> {
  return { font: p.font, bold: p.bold, color: p.color, style: p.style, fx: { ...p.fx }, preset: p.id };
}

/** The Text sheet for the selected text: Style (styles, words, font, size, colour) or Animation. */
export function textSheet(t: ReelText, fonts: string[], a: TextActions, v: TextView): HTMLElement {
  const tabs = h('div', { class: 'seg dark rp-tabs', role: 'group', 'aria-label': 'Text panel' },
    ([['style', 'Style'], ['anim', 'Animation']] as const).map(([id, label]) => h('button', { 'aria-pressed': String(v.tab === id), onClick: () => v.setTab(id) }, label)));
  if (v.tab === 'anim') {
    return h('div', { class: 'rp-text' }, tabs, ...textAnimPanel(t, v.side, {
      side: v.setSide,
      set: (anim) => { a.set(v.side === 'in' ? { animIn: anim ?? undefined } : { animOut: anim ?? undefined }, true); if (anim) v.showAnim(); },
    }));
  }
  const styles = h('div', { class: 'rp-styles', role: 'group', 'aria-label': 'Text styles' }, TEXT_PRESETS.map((p) => h('button', {
    class: 'rp-style', 'aria-pressed': String(t.preset === p.id), title: p.name, onClick: () => a.set(applyPreset(p), true),
  }, styleTile(p), h('span', null, p.name))));
  const size = h('input', {
    type: 'range', min: '3', max: '24', step: '0.5', value: String(t.size), 'aria-label': 'Text size',
    onInput: (e: Event) => a.set({ size: Number((e.target as HTMLInputElement).value) }, false),
    onChange: (e: Event) => a.set({ size: Number((e.target as HTMLInputElement).value) }, true),
  }) as HTMLInputElement;
  syncRange(size);
  return h('div', { class: 'rp-text' }, tabs,
    h('div', { class: 'section-label' }, 'Styles'), styles,
    h('textarea', {
      class: 'rp-text-input', rows: 2, value: t.text, 'aria-label': 'Text', maxLength: 200,
      onInput: (e: Event) => a.set({ text: (e.target as HTMLTextAreaElement).value }, false),
      onChange: (e: Event) => a.set({ text: (e.target as HTMLTextAreaElement).value }, true),
    }),
    h('div', { class: 'rp-text-row' },
      h('select', { class: 'select sm dark rp-font', 'aria-label': 'Font', onChange: (e: Event) => a.set({ font: (e.target as HTMLSelectElement).value }, true) },
        (fonts.includes(t.font) ? fonts : [t.font, ...fonts]).map((f) => h('option', { value: f, selected: f === t.font, style: { fontFamily: `"${f}"` } }, f))),
      h('button', { class: 'rp-chip rp-bold', 'aria-pressed': String(t.bold), title: 'Bold', onClick: () => a.set({ bold: !t.bold }, true) }, 'B'),
      STYLES.map(([s, label]) => h('button', { class: 'rp-chip', 'aria-pressed': String(t.style === s), onClick: () => a.set({ style: s }, true) }, label)),
      h('label', { class: 'rp-slider rp-size' }, h('span', null, 'Size'), size),
      h('button', { class: 'icon-btn sm', 'aria-label': 'Delete text', title: 'Delete (Delete)', onClick: () => a.remove() }, icon('trash', 15))),
    h('div', { class: 'rp-swatches', role: 'group', 'aria-label': 'Colour' }, COLOURS.map((c) => h('button', {
      class: 'rp-swatch', 'aria-pressed': String(t.color.toUpperCase() === c), 'aria-label': `Colour ${c}`, style: { background: c }, onClick: () => a.set({ color: c }, true),
    }))));
}
