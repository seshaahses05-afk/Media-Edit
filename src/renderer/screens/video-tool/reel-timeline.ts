// Reel edit's timeline: a seconds ruler and the rows. It stays still and the
// playhead moves along it, like Video edit's:
// click or drag on the ruler (or the empty track rows under the reel's rows) to move the playhead; while playing it
// turns the page when it reaches the right edge. The scroll bar or the mouse wheel moves along a zoomed-in reel; Ctrl
// or Alt + wheel zooms around the mouse. The rows are plain (no names): the main video's parts are
// one row, and any other row holds music, texts, stickers and layers; the top row is drawn on top.
// Click a part or item to select it; drag an item to move it in
// time or to another row (above the top or under the bottom: a new row); drag the video row up or down to move it;
// drag the white ends of the selected one to trim it. A drag on empty space in the rows draws a box that selects every
// part and item it touches; Shift or Ctrl+click adds one; dragging one of them moves the selected items together.
// A part dragged sideways moves the playhead.
import { SHAPES } from '../../../core/reel/reel-items.js';
import type { Lane } from './reel-tracks.js';
import { partLength, partStart, reelLength, transDur, type ReelPart } from '../../../core/reel/reel.js';
import { animDurs } from '../../../core/reel/anim.js';
import { rowCount, rowItems, type RowKind, type Stack } from '../../../core/reel/rows.js';
import { fill, h } from '../../lib/dom.js';
import { icon } from '../../icons/icons.js';
import { pickKey, type Pick } from '../../../core/reel/reel-multi.js';
import { waveStrip } from './wave-strip.js';

export type ReelSel = { kind: 'part' | 'trans' | RowKind; id: number } | null;

export interface ReelTimelineEvents {
  scrub(t: number): void;
  select(sel: ReelSel): void;
  /**
   * Drag of an end (part: source seconds; others: reel seconds), or of a whole item (`edge` null); `row`: the row it
   * is over (rowCount = a new top row, −1 = a new bottom row), given only when it was dragged up or down.
   */
  drag(sel: NonNullable<ReelSel>, edge: 'start' | 'end' | null, dt: number, done: boolean, row?: number): void;
  /** The main video's row dropped on row `row`. */
  moveMain(row: number): void;
  /** An added clip dragged off the video's row onto row `row` (rowCount: a new top row; −1: a new bottom row). */
  partToRow?(id: number, row: number): void;
  /** The one editor's track rows: video and sound tracks and keyframes, drawn at `pps` pixels per second. */
  lanes?(pps: number): Lane[];
  /** Right-click on a part or an item. */
  menu?(sel: NonNullable<ReelSel>, e: MouseEvent): void;
  /** A box over the rows, or Shift / Ctrl+click: these parts and items picked; `add` keeps the others. */
  pick?(picks: Pick[], add: boolean): void;
  /** The picked row items dragged together by `dt` reel seconds (`done` when let go). */
  dragPicked?(dt: number, done: boolean): void;
}

export interface ReelTimelineView extends Stack {
  parts: ReelPart[]; sel: ReelSel; thumbs: string[]; duration: number;
  /** Several picked together, as "kind:id". */
  picks?: ReadonlySet<string>;
}

/** How far up or down (px) a drag goes before it is a move to another row (was 12). */
const ROW_SLOP = 6;
/** While moving to another row, sideways moves under this (px) leave the time as it was. */
const KEEP_TIME = 16;
/** Rows shown at least: empty ones above the top until there are this many; + Track adds more. */
const MIN_ROWS = 3;
/** Space (px) before the reel's start and after its end. */
const PAD = 12;

export class ReelTimeline {
  readonly el = h('div', { class: 'rt' });
  private ruler = h('div', { class: 'rt-ruler mono' });
  private rulerTrack = h('div', { class: 'rt-track' });
  /** The rows, top (drawn on top) first; each knows its row number. */
  private rowBox = h('div', { class: 'rt-rows' });
  private rowEls: Array<{ row: number; el: HTMLElement }> = [];
  private tracks: HTMLElement[] = [];
  /** The track rows under Reel's rows. */
  private laneBox = h('div', { class: 'rt-lanes' });
  private laneTracks: HTMLElement[] = [];
  private head = h('span', { class: 'rt-head', 'aria-hidden': 'true' });
  /** The scroll bar under the rows: as wide as the whole reel at this zoom. */
  private spacer = h('div', { class: 'rt-spacer' });
  private scroller = h('div', { class: 'rt-scroll', 'aria-label': 'Move along the reel' }, this.spacer);
  /** Reel seconds at the left edge of the view. */
  private off = 0;
  /** Rows that hold something (the rest shown are empty), and the empty rows added with + Track. */
  private usedRows = 1;
  private extraRows = 0;
  private addRow = h('button', {
    class: 'btn sm rt-addrow', title: 'Add an empty track on top',
    onMousedown: (e: MouseEvent) => e.stopPropagation(),
    onClick: () => { this.extraRows++; this.redraw(); },
  }, '+ Track');
  /** Pixels per reel second (the zoom); null = fit the reel at the next drawing. */
  private pps: number | null = null;
  private t = 0;
  private total = 1;
  private view: ReelTimelineView | null = null;

  constructor(private readonly ev: ReelTimelineEvents) {
    this.ruler.append(this.rulerTrack);
    this.el.append(this.ruler, this.rowBox, this.addRow, this.laneBox, this.scroller, this.head);
    this.el.addEventListener('mousedown', (e) => { if (!this.scroller.contains(e.target as Node)) this.scrubDrag(e); });
    // Ctrl or Alt + wheel: zoom around the mouse (as in Video edit); the wheel alone moves along the reel.
    this.el.addEventListener('wheel', (e) => {
      if (e.ctrlKey || e.altKey) {
        if (!e.deltaY) return;
        e.preventDefault();
        this.zoomAt(e.clientX, e.deltaY < 0 ? 1.15 : 1 / 1.15);
        return;
      }
      const d = e.deltaX || e.deltaY;
      if (!d || this.maxOff() <= 0) return;
      e.preventDefault();
      this.scroller.scrollLeft += d;
    }, { passive: false });
    this.scroller.addEventListener('scroll', () => { this.off = this.scroller.scrollLeft / this.scale(); this.place(); });
    new ResizeObserver(() => this.redraw()).observe(this.el);
  }

  private scale(): number {
    if (this.pps === null) this.pps = Math.max(8, Math.min(600, (this.el.clientWidth - 2 * PAD) / Math.max(0.5, this.total)));
    return this.pps;
  }

  /** The furthest the view can move right (reel seconds). */
  private maxOff(): number { return Math.max(0, this.total - (this.el.clientWidth - 2 * PAD) / this.scale()); }

  /** Reel time under a mouse position. */
  private timeAt(clientX: number): number {
    const r = this.el.getBoundingClientRect();
    return Math.max(0, Math.min(this.total, this.off + (clientX - r.left - PAD) / this.scale()));
  }

  /** The view starts at `off` seconds (kept within the reel), the scroll bar following. */
  private moveView(off: number): void {
    this.off = Math.max(0, Math.min(this.maxOff(), off));
    const left = Math.round(this.off * this.scale());
    if (this.scroller.scrollLeft !== left) this.scroller.scrollLeft = left;
    this.place();
  }

  /** Told after each drawing (the zoom shown beside the play button). */
  onZoom: (() => void) | null = null;

  /** One step in (+1) or out (−1) around the playhead (or the middle when it is out of view): − / + and the keys. */
  zoomBy(dir: number): void {
    const w = this.el.clientWidth, hx = PAD + (this.t - this.off) * this.scale();
    this.zoomAt(this.el.getBoundingClientRect().left + (hx >= 0 && hx <= w ? hx : w / 2), dir > 0 ? 1.5 : 1 / 1.5);
  }

  /** How far in: 1 = the whole reel in view. */
  zoomLevel(): number { return this.scale() / Math.max(1e-6, (this.el.clientWidth - 2 * PAD) / Math.max(0.5, this.total)); }

  /** Zoom by `k`, the time under the mouse staying where it is. */
  private zoomAt(clientX: number, k: number): void {
    const t = this.timeAt(clientX), x = clientX - this.el.getBoundingClientRect().left - PAD;
    this.pps = Math.max(8, Math.min(600, this.scale() * k));
    this.redraw();
    this.moveView(t - x / this.scale());
  }

  render(v: ReelTimelineView): void {
    this.view = v;
    this.total = Math.max(0.01, reelLength(v.parts));
    this.redraw();
  }

  /** Moves the playhead to reel time `t`; past the edge of the view, the view turns the page. */
  setTime(t: number): void {
    this.t = t;
    const w = this.el.clientWidth, x = PAD + (t - this.off) * this.scale();
    if (w > 0 && (x < 0 || x > w - 16)) this.moveView(t - (w / 3) / this.scale());
    else this.place();
  }

  private place(): void {
    const pps = this.scale(), x = PAD - this.off * pps, hx = PAD + (this.t - this.off) * pps;
    for (const tr of [this.rulerTrack, ...this.tracks, ...this.laneTracks]) tr.style.transform = `translateX(${x}px)`;
    this.head.style.left = `${hx}px`;
    this.head.style.display = hx < -1 || hx > this.el.clientWidth + 1 ? 'none' : '';
  }

  private redraw(): void {
    const v = this.view;
    if (!v) return;
    const pps = this.scale(), px = (s: number) => `${s * pps}px`;
    this.rulerTrack.style.width = px(this.total);
    // Ruler: a label every 1, 2, 5 or 10 s, a dot between.
    const step = [1, 2, 5, 10, 30, 60].find((s) => s * pps >= 56) ?? 120;
    const marks: HTMLElement[] = [];
    for (let s = 0; s <= this.total + 1e-6; s += step / 2) {
      const major = Math.abs(s / step - Math.round(s / step)) < 1e-6;
      marks.push(h('span', { class: major ? 'rt-tick' : 'rt-dot', style: { left: px(s) } }, major ? `${Math.round(s)}s` : '·'));
    }
    fill(this.rulerTrack, marks);
    const items = rowItems(v), used = rowCount(v), n = Math.max(used, MIN_ROWS + this.extraRows);
    this.usedRows = used;
    this.rowEls = Array.from({ length: n }, (_x, k) => {
      const row = n - 1 - k, track = h('div', { class: 'rt-track', style: { width: px(this.total) } });
      // An empty track: something dropped on it stays there.
      if (row !== v.mainRow && !items.some((x) => x.row === row)) return { row, el: h('div', { class: 'rt-row rt-free rt-empty-row' }, track) };
      if (row === v.mainRow) {
        // Each part from where it starts in the reel to where the next one starts; a mark at each join for its transition.
        fill(track,
          v.parts.map((p, i) => this.partBlock(p, partStart(v.parts, i), partLength(p) - transDur(v.parts, i), v)),
          v.parts.slice(0, -1).map((p, i) => this.transMark(p, partStart(v.parts, i + 1), v)));
      } else fill(track, items.filter((x) => x.row === row).map((x) => this.itemBlock(x.kind, x.id, x.start, x.length, this.label(x.kind, x.id, v), v)));
      const names = row === v.mainRow ? ['Video'] : [...new Set(items.filter((x) => x.row === row).map((x) =>
        x.kind === 'layer' ? (v.layers.find((l) => l.id === x.id)?.image ? 'Image' : 'Video layer') : ({ text: 'Text', sticker: 'Sticker', music: 'Music' } as Record<string, string>)[x.kind] ?? ''))];
      return { row, el: h('div', { class: 'rt-row ' + (row === v.mainRow ? 'rt-video' : 'rt-free') }, track, h('span', { class: 'rt-rowname', 'aria-hidden': 'true' }, names.join(' · '))) };
    });
    this.tracks = this.rowEls.map((r) => r.el.firstElementChild as HTMLElement);
    fill(this.rowBox, this.rowEls.map((r) => r.el));
    const lanes = this.ev.lanes?.(pps) ?? [];
    this.laneTracks = lanes.map((l) => { l.track.style.width = px(this.total); return l.track; });
    fill(this.laneBox, lanes.map((l) => { l.track.prepend(l.tag); return h('div', { class: `rt-row rt-lane ${l.cls}` }, l.track); }));
    this.spacer.style.width = `${this.total * pps + 2 * PAD}px`;
    this.scroller.classList.toggle('none', this.maxOff() <= 0);
    this.moveView(this.off);
    this.onZoom?.();
  }

  /** What an item shows: music its file, a text its words, a sticker itself, a layer its file. */
  private label(kind: RowKind, id: number, v: ReelTimelineView): HTMLElement {
    const file = (p: string) => p.split(/[\\/]/).pop() ?? p;
    let body: Array<Element | string> = [];
    if (kind === 'music') { const m = v.music.find((x) => x.id === id); body = [icon('audio', 12), m?.name ?? '']; }
    else if (kind === 'text') { const t = v.texts.find((x) => x.id === id); body = [h('b', null, t?.caption ? 'CC' : 'Aa'), t?.text.split('\n')[0] ?? '']; }
    else if (kind === 'sticker') { const k = v.stickers.find((x) => x.id === id); body = [k?.kind === 'shape' ? SHAPES.find(([n]) => n === k.value)?.[1] ?? k.value : k?.value ?? '']; }
    else { const l = v.layers.find((x) => x.id === id); body = [icon(l?.image ? 'image' : 'video', 12), file(l?.path ?? '')]; }
    return h('span', { class: 'rt-label' }, ...body);
  }

  /** The join between a part and the next: click to choose its transition. */
  private transMark(p: ReelPart, at: number, v: ReelTimelineView): HTMLElement {
    const on = v.sel?.kind === 'trans' && v.sel.id === p.id;
    return h('button', {
      class: 'rt-trans' + (p.trans ? ' set' : '') + (on ? ' on' : ''), style: { left: `${at * this.scale()}px` },
      title: p.trans ? 'Transition' : 'Add a transition', 'aria-label': p.trans ? 'Transition' : 'Add a transition',
      onMousedown: (e: MouseEvent) => { e.stopPropagation(); this.ev.select({ kind: 'trans', id: p.id }); },
    }, p.trans ? '⧓' : '+');
  }

  private partBlock(p: ReelPart, at: number, len: number, v: ReelTimelineView): HTMLElement {
    const pps = this.scale(), w = len * pps;
    const n = Math.max(1, Math.min(40, Math.round(w / 40)));
    const pic = (k: number) => {
      if (p.src) return '';
      const t = p.start + ((k + 0.5) / n) * (p.end - p.start);
      return v.thumbs.length ? v.thumbs[Math.min(v.thumbs.length - 1, Math.floor((t / Math.max(0.01, v.duration)) * v.thumbs.length))] : '';
    };
    const on = v.sel?.kind === 'part' && v.sel.id === p.id, { din, dout } = animDurs(p, partLength(p));
    const picked = !!v.picks?.has(pickKey({ kind: 'part', id: p.id }));
    return h('div', {
      class: 'rt-part' + (on || picked ? ' on' : '') + (p.src ? ' clip' : ''), style: { left: `${at * pps}px`, width: `${w}px` },
      'data-rpick': pickKey({ kind: 'part', id: p.id }),
      onMousedown: (e: MouseEvent) => this.dragMain(e, p.id),
      onContextmenu: (e: MouseEvent) => { e.preventDefault(); this.ev.menu?.({ kind: 'part', id: p.id }, e); },
    },
    h('span', { class: 'rt-pics' }, Array.from({ length: n }, (_x, k) => h('span', { style: { backgroundImage: pic(k) ? `url("${pic(k)}")` : '' } }))),
    p.src ? h('span', { class: 'rt-clipname' }, icon(p.image ? 'image' : 'video', 12), p.src.split(/[\\/]/).pop()) : null,
    p.speed !== 1 ? h('span', { class: 'rt-speed' }, `${p.speed}×`) : null,
    // Its way in and out: shaded ends as long as they last.
    din > 0 ? h('span', { class: 'rt-anim in', title: 'Animation in', style: { width: `${din * pps}px` } }) : null,
    dout > 0 ? h('span', { class: 'rt-anim out', title: 'Animation out', style: { width: `${dout * pps}px` } }) : null,
    on ? [this.handle({ kind: 'part', id: p.id }, 'start', p.speed), this.handle({ kind: 'part', id: p.id }, 'end', p.speed)] : null);
  }

  private itemBlock(kind: RowKind, id: number, start: number, length: number, label: HTMLElement, v: ReelTimelineView): HTMLElement {
    const pps = this.scale(), sel = { kind, id } as const;
    const on = v.sel?.kind === kind && v.sel.id === id, picked = !!v.picks?.has(pickKey(sel));
    // Music shows its sound's waveform.
    const m = kind === 'music' ? v.music.find((x) => x.id === id) : undefined;
    return h('div', {
      class: `rt-item ${kind}` + (on || picked ? ' on' : ''), style: { left: `${start * pps}px`, width: `${length * pps}px` },
      'data-rpick': pickKey(sel),
      onMousedown: (e: MouseEvent) => this.dragItem(e, sel, null, 1),
      onContextmenu: (e: MouseEvent) => { e.preventDefault(); this.ev.menu?.(sel, e); },
    }, m ? waveStrip(m.path, m.offset, m.length, m.volume, length * pps, 'rt-wave') : null, label, on ? [this.handle(sel, 'start', 1), this.handle(sel, 'end', 1)] : null);
  }

  private handle(sel: NonNullable<ReelSel>, edge: 'start' | 'end', speed: number): HTMLElement {
    return h('span', { class: `rt-handle ${edge}`, onMousedown: (e: MouseEvent) => this.dragItem(e, sel, edge, speed) });
  }

  /** The row under the mouse as shown (an empty track counts as its own row): −1 under the bottom one. */
  private shownRowAt(y: number): number {
    const els = this.rowEls;
    if (!els.length) return 0;
    if (y < els[0].el.getBoundingClientRect().top) return els.length;
    if (y > els[els.length - 1].el.getBoundingClientRect().bottom) return -1;
    let best = els[0], dist = Infinity;
    for (const r of els) {
      const b = r.el.getBoundingClientRect(), d = y < b.top ? b.top - y : y > b.bottom ? y - b.bottom : 0;
      if (d < dist) { dist = d; best = r; }
    }
    return best.row;
  }

  /** The row an item would go to: an empty track on top is a row of its own; −1 under the bottom one. */
  private rowAt(y: number): number { return this.shownRowAt(y); }

  /** While dragging to another row, the item rides with the mouse: lifted, `dy` px up or down. */
  private lift(key: string | null, dy = 0): void {
    for (const el of this.rowBox.querySelectorAll<HTMLElement>('.rt-lift')) { el.classList.remove('rt-lift'); el.style.translate = ''; }
    if (!key) return;
    const el = this.rowBox.querySelector<HTMLElement>(`[data-rpick="${key}"]`);
    if (el) { el.classList.add('rt-lift'); el.style.translate = `0 ${dy}px`; }
  }

  /** While dragging up or down: the row it would go to is marked (a line above or under for a new row). */
  private markDrop(row: number | undefined, shown = row): void {
    const n = this.rowEls.length;
    for (const r of this.rowEls) r.el.classList.toggle('rt-drop', r.row === shown);
    this.rowBox.classList.toggle('rt-drop-top', shown === n);
    this.rowBox.classList.toggle('rt-drop-bottom', row === -1);
  }

  /** Drags an item or one of its ends; a click without moving only selects. */
  private dragItem(e: MouseEvent, sel: NonNullable<ReelSel>, edge: 'start' | 'end' | null, speed: number): void {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    // Shift / Ctrl+click adds it to the picked ones.
    if (!edge && (e.shiftKey || e.ctrlKey) && sel.kind !== 'trans' && this.ev.pick) { this.ev.pick([{ kind: sel.kind, id: sel.id }], true); return; }
    // One of several picked: they all move together (sideways only).
    if (!edge && sel.kind !== 'trans' && sel.kind !== 'part' && (this.view?.picks?.size ?? 0) > 1 && this.view?.picks?.has(pickKey({ kind: sel.kind, id: sel.id })) && this.ev.dragPicked) {
      this.groupDrag(e);
      return;
    }
    this.ev.select(sel);
    const x0 = e.clientX, y0 = e.clientY, pps = this.scale();
    let dt = 0, row: number | undefined, moved = false, rows = false;
    const key = sel.kind === 'trans' ? null : pickKey({ kind: sel.kind, id: sel.id });
    const move = (m: MouseEvent) => {
      const dx = m.clientX - x0, dy = m.clientY - y0;
      // Once it has gone up or down, it is a move to another row; a small sideways move then keeps its time.
      if (!edge && Math.abs(dy) >= ROW_SLOP) rows = true;
      if (!moved && Math.abs(dx) < 3 && !rows) return;
      moved = true;
      dt = rows && Math.abs(dx) < KEEP_TIME ? 0 : (dx / pps) * speed;
      row = rows ? this.rowAt(m.clientY) : undefined;
      // The drag draws the rows again: the mark and the lifted item go on after it.
      this.ev.drag(sel, edge, dt, false);
      this.markDrop(row, rows ? this.shownRowAt(m.clientY) : undefined);
      this.lift(rows ? key : null, dy);
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      this.markDrop(undefined);
      this.lift(null);
      if (moved) this.ev.drag(sel, edge, dt, true, row);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }

  /** The picked items dragged sideways together; a click without moving keeps them picked. */
  private groupDrag(e: MouseEvent): void {
    const x0 = e.clientX, pps = this.scale();
    let dt = 0, moved = false;
    const move = (m: MouseEvent) => {
      if (!moved && Math.abs(m.clientX - x0) < 3) return;
      moved = true;
      dt = (m.clientX - x0) / pps;
      this.ev.dragPicked?.(dt, false);
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      if (moved) this.ev.dragPicked?.(dt, true);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }

  /**
   * The selection box: from empty space in the rows, every part and item it touches is marked while dragging
   * and picked when let go (Shift / Ctrl: added). Under 4 px it is a click, as before.
   */
  private boxDrag(e: MouseEvent): void {
    const x0 = e.clientX, y0 = e.clientY, add = e.shiftKey || e.ctrlKey;
    const box = h('div', { class: 'tl-box', 'aria-hidden': 'true' });
    let moved = false;
    const blocks = () => [...this.rowBox.querySelectorAll<HTMLElement>('[data-rpick]')];
    const rect = (m: MouseEvent) => ({ l: Math.min(x0, m.clientX), r: Math.max(x0, m.clientX), t: Math.min(y0, m.clientY), b: Math.max(y0, m.clientY) });
    const touched = (b: { l: number; r: number; t: number; b: number }) => blocks().filter((el) => {
      const r = el.getBoundingClientRect();
      return r.right > b.l && r.left < b.r && r.bottom > b.t && r.top < b.b;
    });
    const move = (m: MouseEvent) => {
      if (!moved && Math.abs(m.clientX - x0) < 4 && Math.abs(m.clientY - y0) < 4) return;
      if (!moved) { moved = true; document.body.append(box); }
      const b = rect(m);
      Object.assign(box.style, { left: `${b.l}px`, top: `${b.t}px`, width: `${b.r - b.l}px`, height: `${b.b - b.t}px` });
      const hit = new Set(touched(b));
      for (const el of blocks()) el.classList.toggle('in-box', hit.has(el));
    };
    const up = (m: MouseEvent) => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      box.remove();
      for (const el of blocks()) el.classList.remove('in-box');
      if (!moved) return;
      const picks = touched(rect(m)).map((el) => el.dataset.rpick!.split(':')).map(([kind, id]) => ({ kind, id: Number(id) }) as Pick);
      this.ev.pick?.(picks, add);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }

  /**
   * A part: a click selects it; dragging sideways moves through the reel. Up or down: an added clip (a photo or video
   * added after a part) goes onto the row it is dropped on, or a new track above the top or under the bottom;
   * the video's own part moves the video's row.
   */
  private dragMain(e: MouseEvent, id: number): void {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    if ((e.shiftKey || e.ctrlKey) && this.ev.pick) { this.ev.pick([{ kind: 'part', id }], true); return; }
    this.ev.select({ kind: 'part', id });
    const x0 = e.clientX, y0 = e.clientY;
    let mode: 'scrub' | 'row' | null = null, row: number | undefined;
    const added = !!this.view?.parts.find((p) => p.id === id)?.src && !!this.ev.partToRow && (this.view?.parts.length ?? 0) > 1;
    const move = (m: MouseEvent) => {
      mode ??= Math.abs(m.clientY - y0) >= ROW_SLOP ? 'row' : Math.abs(m.clientX - x0) >= 3 ? 'scrub' : null;
      if (mode === 'scrub') this.ev.scrub(this.timeAt(m.clientX));
      if (mode === 'row') {
        row = added ? this.rowAt(m.clientY) : Math.max(0, Math.min(this.usedRows - 1, this.rowAt(m.clientY)));
        this.markDrop(row);
        this.lift(pickKey({ kind: 'part', id }), m.clientY - y0);
      }
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      this.markDrop(undefined);
      this.lift(null);
      if (mode !== 'row' || row === undefined || row === this.view?.mainRow) return;
      if (added) this.ev.partToRow!(id, row); else this.ev.moveMain(row);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }

  /** The ruler or the empty track rows: the playhead goes to the mouse and follows it. */
  private scrubDrag(e: MouseEvent): void {
    if (e.button !== 0) return;
    e.preventDefault();
    // Empty space in the rows (not the ruler, not the track rows under them): the selection box.
    const target = e.target as HTMLElement;
    if (this.ev.pick && this.rowBox.contains(target) && !target.closest('[data-rpick], .rt-trans, .rt-handle')) { this.boxDrag(e); return; }
    this.ev.scrub(this.timeAt(e.clientX));
    const move = (m: MouseEvent) => this.ev.scrub(this.timeAt(m.clientX));
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }

  /** Back to showing the whole reel (after big changes). */
  fit(): void { this.pps = null; this.off = 0; this.redraw(); }

  /** The video's small pictures as they are made (before, ones made after the last drawing stayed blank). */
  setThumbs(thumbs: string[]): void {
    if (!this.view) return;
    this.view = { ...this.view, thumbs };
    this.redraw();
  }
}
