// Reel edit's stickers: Windows' own colour emoji and a few simple shapes in any
// colour, drawn by the app — the same drawing for the preview and for the pictures the export lays on the reel.
import { EMOJI, EMOJI_GROUPS, SHAPES, type ReelSticker } from '../../../core/reel/reel-items.js';
import { h } from '../../lib/dom.js';
import { icon } from '../../icons/icons.js';
import { syncRange } from '../../lib/range-fill.js';

/** The shapes as paths in a 100 × 100 box. */
function shapePath(name: string): Path2D {
  const p = new Path2D();
  if (name === 'rect') p.rect(6, 22, 88, 56);
  else if (name === 'circle') p.arc(50, 50, 44, 0, Math.PI * 2);
  else if (name === 'roundrect') p.roundRect(6, 22, 88, 56, 16);
  else if (name === 'ring') { p.arc(50, 50, 44, 0, Math.PI * 2); p.moveTo(76, 50); p.arc(50, 50, 26, 0, Math.PI * 2, true); }
  else if (name === 'triangle') { p.moveTo(50, 8); p.lineTo(94, 88); p.lineTo(6, 88); p.closePath(); }
  else if (name === 'diamond') { p.moveTo(50, 4); p.lineTo(94, 50); p.lineTo(50, 96); p.lineTo(6, 50); p.closePath(); }
  else if (name === 'hexagon') { for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3; if (i) p.lineTo(50 + 46 * Math.cos(a), 50 + 46 * Math.sin(a)); else p.moveTo(96, 50); } p.closePath(); }
  else if (name === 'burst') {
    for (let i = 0; i < 24; i++) { const r = i % 2 ? 34 : 48, a = -Math.PI / 2 + (i * Math.PI) / 12; if (i) p.lineTo(50 + r * Math.cos(a), 50 + r * Math.sin(a)); else p.moveTo(50 + r * Math.cos(a), 50 + r * Math.sin(a)); }
    p.closePath();
  }
  else if (name === 'bubble') { p.roundRect(6, 12, 88, 58, 18); p.moveTo(28, 68); p.lineTo(22, 92); p.lineTo(46, 70); p.closePath(); }
  else if (name === 'check') { p.moveTo(8, 52); p.lineTo(22, 38); p.lineTo(40, 56); p.lineTo(78, 16); p.lineTo(92, 30); p.lineTo(40, 84); p.closePath(); }
  else if (name === 'cross') { p.moveTo(20, 8); p.lineTo(50, 38); p.lineTo(80, 8); p.lineTo(92, 20); p.lineTo(62, 50); p.lineTo(92, 80); p.lineTo(80, 92); p.lineTo(50, 62); p.lineTo(20, 92); p.lineTo(8, 80); p.lineTo(38, 50); p.lineTo(8, 20); p.closePath(); }
  else if (name === 'plus') { p.rect(40, 8, 20, 84); p.rect(8, 40, 84, 20); }
  else if (name === 'chevron') { p.moveTo(18, 8); p.lineTo(46, 8); p.lineTo(88, 50); p.lineTo(46, 92); p.lineTo(18, 92); p.lineTo(60, 50); p.closePath(); }
  else if (name === 'line') p.rect(4, 44, 92, 12);
  else if (name === 'heart') { p.moveTo(50, 88); p.bezierCurveTo(10, 60, 2, 34, 20, 18); p.bezierCurveTo(34, 6, 48, 14, 50, 26); p.bezierCurveTo(52, 14, 66, 6, 80, 18); p.bezierCurveTo(98, 34, 90, 60, 50, 88); p.closePath(); }
  else if (name === 'star') {
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 20 : 46, a = -Math.PI / 2 + (i * Math.PI) / 5;
      if (i) p.lineTo(50 + r * Math.cos(a), 52 + r * Math.sin(a)); else p.moveTo(50 + r * Math.cos(a), 52 + r * Math.sin(a));
    }
    p.closePath();
  } else { p.moveTo(6, 40); p.lineTo(58, 40); p.lineTo(58, 18); p.lineTo(96, 50); p.lineTo(58, 82); p.lineTo(58, 60); p.lineTo(6, 60); p.closePath(); }
  return p;
}

/** Draws a sticker on a W × H picture; returns its box (before turning) for picking it with the mouse. */
export function drawSticker(ctx: CanvasRenderingContext2D, s: ReelSticker, W: number, H: number): { x: number; y: number; w: number; h: number } {
  const size = (s.size / 100) * W, cx = (s.x / 100) * W, cy = (s.y / 100) * H;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((s.rot * Math.PI) / 180);
  if (s.kind === 'emoji') {
    ctx.font = `${size * 0.86}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(s.value, 0, size * 0.04);
  } else {
    ctx.scale(size / 100, size / 100);
    ctx.translate(-50, -50);
    const path = shapePath(s.value);
    ctx.fillStyle = s.color;
    ctx.fill(path, 'nonzero');
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#00000055';
    ctx.stroke(path);
  }
  ctx.restore();
  return { x: cx - size / 2, y: cy - size / 2, w: size, h: size };
}

/** The picture the export lays over the reel for one sticker: full frame, see-through around it. */
export function stickerPicture(s: ReelSticker, W: number, H: number): string {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  drawSticker(c.getContext('2d')!, s, W, H);
  return c.toDataURL('image/png');
}

const COLOURS = ['#FFD43B', '#FFFFFF', '#000000', '#FF6B6B', '#45E397', '#4C9EFF', '#C77DFF', '#FF9F43'];

/** The tab shown last, and the stickers used last, kept on this computer (a convenience: never needed). */
let lastTab = 'love';
const RECENT_KEY = 'visai.recentStickers';
function recent(): string[] {
  try { const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && (EMOJI.includes(x) || SHAPES.some(([k]) => k === x))).slice(0, 24) : []; } catch { return []; }
}
function used(value: string): void {
  try { localStorage.setItem(RECENT_KEY, JSON.stringify([value, ...recent().filter((x) => x !== value)].slice(0, 24))); } catch { /* not kept */ }
}

export interface StickerActions { add(kind: 'emoji' | 'shape', value: string): void; set(change: Partial<ReelSticker>, done: boolean): void; remove(): void }

/**
 * The Sticker sheet: pick an emoji or shape (adds one at the playhead, or changes the selected one); size, turn, colour.
 * `chosen`: the one the Shapes tool puts down next, shown as picked when nothing is selected (audit 22 Nov 2026).
 */
export function stickerSheet(sel: ReelSticker | null, a: StickerActions, chosen?: string): HTMLElement {
  const now = sel?.value ?? chosen;
  const pick = (kind: 'emoji' | 'shape', value: string) => { used(value); if (sel) a.set({ kind, value }, true); else a.add(kind, value); };
  const slider = (label: string, key: 'size' | 'rot', min: number, max: number) => {
    const input = h('input', {
      type: 'range', min: String(min), max: String(max), step: '1', value: String(sel![key]), 'aria-label': label,
      onInput: (e: Event) => a.set({ [key]: Number((e.target as HTMLInputElement).value) }, false),
      onChange: (e: Event) => a.set({ [key]: Number((e.target as HTMLInputElement).value) }, true),
    }) as HTMLInputElement;
    syncRange(input);
    return h('label', { class: 'rp-slider' }, h('span', null, label), input);
  };
  const shapeIcon = (name: string) => {
    const c = h('canvas', { class: 'rp-shape-pic', width: 28, height: 28 }) as HTMLCanvasElement;
    const ctx = c.getContext('2d')!;
    ctx.scale(0.28, 0.28);
    ctx.fillStyle = sel?.kind === 'shape' ? sel.color : '#FFD43B';
    ctx.fill(shapePath(name));
    return c;
  };
  // The groups as tabs: Recent (when there are any), the emoji groups, Shapes.
  const emo = (e: string) => h('button', { class: 'rp-emo', 'aria-pressed': String(now === e), onClick: () => pick('emoji', e) }, e);
  const shp = (k: string, label: string) => h('button', { class: 'rp-emo', title: label, 'aria-label': label, 'aria-pressed': String(now === k), onClick: () => pick('shape', k) }, shapeIcon(k));
  const shapeName = (k: string) => SHAPES.find(([x]) => x === k)?.[1] ?? k;
  const tabs: Array<[string, string, () => HTMLElement[]]> = [
    ...(recent().length ? [['recent', 'Recent', () => recent().map((v) => (EMOJI.includes(v) ? emo(v) : shp(v, shapeName(v))))] as [string, string, () => HTMLElement[]]] : []),
    ...EMOJI_GROUPS.map(([id, name, list]) => [id, name, () => list.map(emo)] as [string, string, () => HTMLElement[]]),
    ['shapes', 'Shapes', () => SHAPES.map(([k, label]) => shp(k, label))],
  ];
  // The tab of the sticker selected now, else the one shown last.
  const own = now ? (SHAPES.some(([k]) => k === now) ? 'shapes' : EMOJI_GROUPS.find(([, , l]) => l.includes(now))?.[0]) : undefined;
  let tab = tabs.some(([id]) => id === (own ?? lastTab)) ? own ?? lastTab : tabs[0][0];
  const grid = h('div', { class: 'rp-emoji', role: 'group', 'aria-label': 'Stickers' });
  const bar = h('div', { class: 'rp-stk-tabs', role: 'tablist', 'aria-label': 'Sticker groups' });
  const show = () => {
    lastTab = tab;
    bar.replaceChildren(...tabs.map(([id, name]) => h('button', { role: 'tab', 'aria-selected': String(id === tab), class: id === tab ? 'on' : '', onClick: () => { tab = id; show(); } }, name)));
    grid.replaceChildren(...tabs.find(([id]) => id === tab)![2]());
  };
  show();
  return h('div', { class: 'rp-sheet-col' },
    bar, grid,
    sel ? h('div', { class: 'rp-text-row' },
      slider('Size', 'size', 4, 80), slider('Turn', 'rot', -180, 180),
      sel.kind === 'shape' ? h('div', { class: 'rp-swatches' }, COLOURS.map((c) => h('button', {
        class: 'rp-swatch', 'aria-pressed': String(sel.color.toUpperCase() === c), 'aria-label': `Colour ${c}`, style: { background: c }, onClick: () => a.set({ color: c }, true),
      }))) : null,
      h('button', { class: 'icon-btn sm', 'aria-label': 'Delete sticker', title: 'Delete (Delete)', onClick: () => a.remove() }, icon('trash', 15))) : null);
}
