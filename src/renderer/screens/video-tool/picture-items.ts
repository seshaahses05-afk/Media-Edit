// Type and Shapes on the Advanced picture: with the Type tool a click on the picture
// puts a text there, with the Shapes tool the chosen shape; a click on one already there selects it. The panel then
// shows Reel's own text or sticker options and its place. They go where the captions go: Reframe the video's
// reel (Reel's too, on the output preview), Cut the part at the playhead's own reel (over the video).
import type { ReelState } from '../../../core/reel/part-edit.js';
import { MIN_ITEM, newSticker, newText, type ReelSticker, type ReelText } from '../../../core/reel/reel-items.js';
import { reelLength } from '../../../core/reel/reel.js';
import { seenRows } from '../../../core/reel/rows.js';
import type { ReelLayer } from '../../../core/reel/reel-layer.js';
import { h } from '../../lib/dom.js';
import { syncRange } from '../../lib/range-fill.js';
import { rowItemAt, type Media } from './reel-draw.js';
import { stickerSheet } from './reel-sticker.js';
import { textSheet, type TextTab } from './reel-text.js';
import type { AnimSide } from './reel-anim-sheet.js';
import { tlTool } from './timeline-tools.js';

export interface PictureHost {
  /** The reel things are added to now (Cut: the part at the playhead's, made when needed); null when none. */
  reel(make: boolean): ReelState | null;
  setReel(r: ReelState, record: boolean): void;
  /** The playhead on that reel's clock, or null outside it. */
  reelTime(): number | null;
  /** The canvas the picture's things are drawn on now (Cut: over the video; Reframe: the output preview). */
  canvas(): HTMLCanvasElement;
  fonts(): string[];
  media(l: ReelLayer): Media | null;
  /** The panel shows the selection (or not). */
  render(): void;
  /** The Type tool's click: a text clip there selected, or a new one put down at x / y (% of the picture). */
  typeAt?(e: MouseEvent, x: number, y: number): void;
}

type Sel = { kind: 'text' | 'sticker'; id: number } | null;

export class PictureItems {
  sel: Sel = null;
  /** The shape the Shapes tool puts down. */
  private shape: [kind: 'emoji' | 'shape', value: string] = ['shape', 'rect'];
  private tab: TextTab = 'style';
  private side: AnimSide = 'in';

  constructor(private readonly host: PictureHost) {}

  /** A click on the picture: true when the Type or Shapes tool used it. */
  click(e: MouseEvent): boolean {
    const tool = tlTool();
    if (e.button !== 0 || (tool !== 'type' && tool !== 'shape')) return false;
    e.preventDefault();
    e.stopPropagation();
    // Text is a clip on a video track now Pro's.
    if (tool === 'type' && this.host.typeAt) {
      const r = this.host.canvas().getBoundingClientRect();
      this.host.typeAt(e, Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100)), Math.max(0, Math.min(100, ((e.clientY - r.top) / r.height) * 100)));
      return true;
    }
    const at = this.host.reelTime(), canvas = this.host.canvas();
    const hitReel = this.host.reel(false);
    if (hitReel && at !== null) {
      const { over } = seenRows(hitReel, at, at + 1e-3);
      const hit = rowItemAt(canvas, hitReel, over.filter((x) => x.kind === 'text' || x.kind === 'sticker'), at, e.clientX, e.clientY, (l) => this.host.media(l));
      if (hit && (hit.kind === 'text' || hit.kind === 'sticker')) { this.sel = { kind: hit.kind, id: hit.id }; this.host.render(); return true; }
    }
    const reel = this.host.reel(true), t = this.host.reelTime();
    if (!reel || t === null) return true;
    const r = canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100)), y = Math.max(0, Math.min(100, ((e.clientY - r.top) / r.height) * 100));
    const total = reelLength(reel.parts), start = Math.min(t, Math.max(0, total - MIN_ITEM));
    if (tool === 'type') {
      const fonts = this.host.fonts(), text = { ...newText(start, total, fonts.includes('Segoe UI') ? 'Segoe UI' : fonts[0]), x, y };
      this.host.setReel({ ...reel, texts: [...reel.texts, text] }, true);
      this.sel = { kind: 'text', id: text.id };
    } else {
      const k = { ...newSticker(start, total, this.shape[0], this.shape[1]), x, y };
      this.host.setReel({ ...reel, stickers: [...reel.stickers, k] }, true);
      this.sel = { kind: 'sticker', id: k.id };
    }
    this.host.render();
    return true;
  }

  private change<K extends 'texts' | 'stickers'>(key: K, id: number, ch: object, done: boolean): void {
    const reel = this.host.reel(false);
    if (reel) this.host.setReel({ ...reel, [key]: (reel[key] as Array<{ id: number }>).map((x) => (x.id === id ? { ...x, ...ch } : x)) }, done);
  }

  private remove(): void {
    const reel = this.host.reel(false), sel = this.sel;
    if (!reel || !sel) return;
    this.host.setReel(sel.kind === 'text' ? { ...reel, texts: reel.texts.filter((x) => x.id !== sel.id) } : { ...reel, stickers: reel.stickers.filter((x) => x.id !== sel.id) }, true);
    this.sel = null;
    this.host.render();
  }

  /** Left / right and up / down sliders for the selected thing's place. */
  private place(item: { x: number; y: number }, key: 'texts' | 'stickers', id: number): HTMLElement[] {
    return (['x', 'y'] as const).map((f) => {
      const input = h('input', {
        type: 'range', min: '0', max: '100', step: '1', value: String(Math.round(item[f])), 'aria-label': f === 'x' ? 'Left / right' : 'Up / down',
        onInput: (e: Event) => this.change(key, id, { [f]: Number((e.target as HTMLInputElement).value) }, false),
        onChange: (e: Event) => this.change(key, id, { [f]: Number((e.target as HTMLInputElement).value) }, true),
      }) as HTMLInputElement;
      syncRange(input);
      return h('label', { class: 'rp-slider' }, h('span', null, f === 'x' ? 'Left / right' : 'Up / down'), input);
    });
  }

  /** The panel's section: the selected text's or shape's options, or (Shapes tool) the shape to put down. */
  section(): HTMLElement | null {
    const reel = this.host.reel(false), sel = this.sel, tool = tlTool();
    const t: ReelText | undefined = sel?.kind === 'text' ? reel?.texts.find((x) => x.id === sel.id) : undefined;
    const k: ReelSticker | undefined = sel?.kind === 'sticker' ? reel?.stickers.find((x) => x.id === sel.id) : undefined;
    if (!t && !k && tool !== 'shape') return null;
    const body = t
      ? [textSheet(t, this.host.fonts(), { set: (ch, done) => this.change('texts', t.id, ch, done), remove: () => this.remove() },
        { tab: this.tab, side: this.side, setTab: (x) => { this.tab = x; this.host.render(); }, setSide: (x) => { this.side = x; this.host.render(); }, showAnim: () => undefined }),
        ...this.place(t, 'texts', t.id)]
      : [stickerSheet(k ?? null, {
        add: (kind, value) => { this.shape = [kind, value]; this.host.render(); },
        set: (ch, done) => { if (k) this.change('stickers', k.id, ch, done); },
        remove: () => this.remove(),
      }, this.shape[1]), ...(k ? this.place(k, 'stickers', k.id) : [])];
    return h('section', { class: 'vt-sec vt-picitems' },
      h('div', { class: 'section-label' }, t ? 'Text' : k ? 'Shape' : 'Shapes'),
      ...body,
      t || k ? h('button', { class: 'btn sm', onClick: () => { this.sel = null; this.host.render(); } }, 'Done') : null);
  }
}
