// Video tool timeline (VIDEO_TAB_SPEC §3): time ruler · the ranges row under it (the In { and Out } handles and the
// numbered parts, for the whole timeline, not one clip) with a light band over every track between In and Out ·
// upper video track rows · V1's clips (thin, or thumbnails; ◆ keyframes) · white playhead · rows below
// (keyframes, sound tracks) · position slider · zoom.
import { onTlTool, tlTool, type TlTool } from './timeline-tools.js';
import { toast } from '../../components/modal.js';
import { onSnap, snapOn, toggleSnap } from './snap-state.js';
import { withKey } from '../../lib/shortcuts.js';
import { h, fill } from '../../lib/dom.js';
import { icon } from '../../icons/icons.js';
import { syncRange } from '../../lib/range-fill.js';
import type { ToolMode } from './vt-state.js';

export interface TimelineClip { num: number; name: string; color: string; on: boolean; inS: number; outS: number }

export interface TimelineModel {
  mode: ToolMode;
  duration: number;
  fps: number;
  inS: number;
  outS: number;
  fadeIn: number;
  fadeOut: number;
  /** Cut: the parts in the list. */
  clips: TimelineClip[];
  keys: number[];
  /** Reframe · Auto: stretches where nobody was found (shown so they can be checked). */
  gaps?: Array<{ from: number; to: number }>;
  /** Scene split: where each new shot starts (timeline seconds). */
  shots?: number[];
  /** Markers: where each one is (timeline seconds). */
  pins?: number[];
}

export interface TimelineEvents {
  seek(t: number): void;
  setIn(t: number): void;
  setOut(t: number): void;
  clipClick(index: number): void;
  /** A drag of the start / end handle finished (one Undo step). */
  dragEnd(): void;
  /** Razor on V1: split there; `all` (Shift) on every track. */
  razor?(t: number, all: boolean): void;
  /** A part's end dragged on the ranges row; `done` when let go. */
  partEdge?(index: number, edge: 'start' | 'end', t: number, done: boolean): void;
  /** Right-click on the ranges row: on part `part`, or (null) elsewhere on it. */
  rangesMenu?(e: MouseEvent, part: number | null, pin?: number): void;
  /** A box dragged over the tracks: the video and sound clips it touched; `add` (Shift / Ctrl) keeps the rest. */
  boxSelect?(video: number[], sound: number[], add: boolean): void;
  /** A click (no drag) on empty space in a track: which track and when, to pick the gap there. */
  emptyClick?(row: { kind: 'video' | 'sound'; track: number } | null, t: number): void;
  /** Zoomed out past 1×: show `times` the usual length, the room after the end growing. */
  stretch?(times: number): void;
}

/** Zoom steps: below 1× more empty time shows after the end; 1× is the whole sequence. */
const ZOOMS = [0.125, 0.25, 0.5, 1, 2, 4, 8, 16, 32];
const FIT = ZOOMS.indexOf(1);
const zoomText = (z: number) => (z >= 1 ? `${z}×` : z === 0.5 ? '½×' : z === 0.25 ? '¼×' : '⅛×');
/** Width of the track name column (px). Like a video editor, time starts to its right. */
export const HEAD_W = 92;

export class Timeline {
  readonly el: HTMLElement;
  private scroll = h('div', { class: 'tl-scroll' });
  private inner = h('div', { class: 'tl-inner' });
  private ruler = h('div', { class: 'tl-ruler mono', 'aria-hidden': 'true' });
  /** Under the ruler: In / Out and the parts, for the whole timeline; and the band over every track. */
  private ranges = h('div', { class: 'tl-ranges' });
  private band = h('div', { class: 'tl-band', 'aria-hidden': 'true' });
  private overlay = h('div', { class: 'tl-overlay' });
  /** One white playhead from the ruler down through every track, on top of the clips. */
  private head = h('span', { class: 'tl-head', 'aria-hidden': 'true' });
  /**
   * The track-name column's own solid panel: it stays at the left while the timeline scrolls, and
   * the ruler, the ranges row, the clips and the playhead slide under it, cut off cleanly at its edge.
   */
  private mask = h('div', { class: 'tl-mask', 'aria-hidden': 'true' }, h('span'));
  /** V1: its track name (sticky at the left) and the bar shown in the thin view. */
  private tracks = h('div', { class: 'tl-tracks' });
  private mainHead = h('div', { class: 'tl-mainhead' });
  private mainRow = h('div', { class: 'tl-mainrow' }, this.mainHead, this.tracks);
  /** V1's clips. */
  private lane: HTMLElement = h('div', { class: 'sr-lane vr-mainlane' });
  /** Upper video track rows, above the strip. */
  private above = h('div', { class: 'tl-rows' });
  /** Extra rows under the strip (keyframe rows, the sound row): they zoom and scroll with it. */
  private rows = h('div', { class: 'tl-rows' });
  private slider = h('input', { type: 'range', min: '0', max: '1', step: '0.001', value: '0', class: 'tl-slider', 'aria-label': 'Playhead position' });
  private zoomLabel = h('span', { class: 'mono muted' }, '1×');
  private snapBtn = h('button', { class: 'tl-zoom tl-snap', 'aria-label': 'Snapping', onClick: () => toggleSnap() }, icon('magnet', 14));
  private hints = h('span');
  private zoomIndex = FIT;
  private model: TimelineModel | null = null;
  private t = 0;

  constructor(private readonly ev: TimelineEvents) {
    this.tracks.append(this.lane, this.overlay);
    this.inner.append(this.mask, this.ruler, this.ranges, h('div', { class: 'tl-rows-wrap tl-above' }, this.above), this.mainRow,
      h('div', { class: 'tl-rows-wrap' }, this.rows), this.band, this.head);
    this.scroll.append(this.inner);
    this.el = h('section', { class: 'vt-box vt-timeline', 'aria-label': 'Timeline', style: { '--tl-head': `${HEAD_W}px` } },
      this.scroll,
      this.slider,
      h('div', { class: 'tl-foot' }, this.hints, h('span', { class: 'spacer' }), h('span', null, 'Zoom'),
        this.snapBtn,
        h('button', { class: 'tl-zoom', 'aria-label': 'Zoom out timeline', title: withKey('Zoom out', 'edit.zoomOut'), onClick: () => this.zoom(-1) }, '−'),
        this.zoomLabel,
        h('button', { class: 'tl-zoom', 'aria-label': 'Zoom in timeline', title: withKey('Zoom in', 'edit.zoomIn'), onClick: () => this.zoom(1) }, '+')));
    // Snapping on / off: the magnet shows it; S, or a click, turns it.
    const showSnap = (on: boolean) => { this.snapBtn.setAttribute('aria-pressed', String(on)); this.snapBtn.title = withKey(on ? 'Snapping on — click to turn off' : 'Snapping off — click to turn on', 'edit.snap'); };
    onSnap(showSnap);
    showSnap(snapOn());
    this.slider.addEventListener('input', () => this.ev.seek(Number(this.slider.value)));
    this.ranges.addEventListener('contextmenu', (e) => {
      const part = (e.target as HTMLElement).closest<HTMLElement>('[data-part]')?.dataset.part;
      e.preventDefault();
      const pin = (e.target as HTMLElement).closest<HTMLElement>('[data-pin]')?.dataset.pin;
      this.ev.rangesMenu?.(e, part === undefined ? null : Number(part), pin === undefined ? undefined : Number(pin));
    });
    this.wireDrag();
    // Alt + wheel or Ctrl + wheel: zoom around the mouse.
    this.scroll.addEventListener('wheel', (e) => {
      if (!e.altKey && !e.ctrlKey) return;
      e.preventDefault();
      if (e.deltaY) this.zoomAt(e.clientX, e.deltaY < 0 ? 1 : -1);
    }, { passive: false });
    // The pointer shows the tool.
    const showTool = (t: TlTool) => { this.el.dataset.tool = t; };
    onTlTool(showTool);
    showTool(tlTool());
  }

  /** Rows shown under the strip (empty: none). */
  setRows(rows: HTMLElement[]): void {
    fill(this.rows, rows);
  }

  /** Rows shown above the strip: the upper video tracks. */
  setAbove(rows: HTMLElement[]): void {
    fill(this.above, rows);
  }

  /** V1: its track name and its clips (the opened video is a clip like the others), thin or thumbnails. */
  setMain(label: HTMLElement, lane: HTMLElement, thin: boolean, hidden: boolean): void {
    fill(this.mainHead, label);
    this.lane.replaceWith(lane);
    this.lane = lane;
    this.tracks.classList.toggle('thin', thin);
    this.tracks.classList.toggle('off', hidden);
  }

  setModel(m: TimelineModel): void {
    const durChanged = !this.model || this.model.duration !== m.duration;
    this.model = m;
    if (durChanged) { this.renderRuler(); this.slider.max = String(m.duration || 1); this.slider.step = String(1 / Math.max(1, m.fps)); syncRange(this.slider); }
    this.renderOverlay();
    this.setTime(this.t);
  }

  /** Moves the playhead; keeps it in view when zoomed in. */
  setTime(t: number): void {
    this.t = t;
    const d = this.model?.duration || 1;
    this.head.style.left = `calc(var(--tl-head) + (100% - var(--tl-head)) * ${t / d})`;
    if (document.activeElement !== this.slider) { this.slider.value = String(t); syncRange(this.slider); }
    if (ZOOMS[this.zoomIndex] > 1) {
      const x = HEAD_W + (t / d) * (this.inner.clientWidth - HEAD_W);
      const s = this.scroll;
      if (x < s.scrollLeft + 20 || x > s.scrollLeft + s.clientWidth - 20) s.scrollLeft = Math.max(0, x - s.clientWidth / 3);
    }
  }

  /** Zoom tool: one step in (or out) keeping the time under the mouse where it is. */
  private zoomAt(x: number, dir: number): void {
    const s = this.scroll, d = this.model?.duration || 1;
    const r = this.tracks.getBoundingClientRect(), t = Math.max(0, Math.min(1, (x - r.left) / r.width)) * d;
    const off = x - s.getBoundingClientRect().left;
    this.zoom(dir);
    s.scrollLeft = Math.max(0, HEAD_W + (t / d) * (this.inner.clientWidth - HEAD_W) - off);
  }

  /** Zoom in (+1) or out (−1) one step: the = and - keys. */
  zoomBy(dir: number): void { this.zoom(dir); }

  /** The whole timeline in view: the \ key. */
  zoomFit(): void { this.zoom(FIT - this.zoomIndex); this.scroll.scrollLeft = 0; }

  private zoom(dir: number): void {
    const was = ZOOMS[this.zoomIndex];
    this.zoomIndex = Math.max(0, Math.min(ZOOMS.length - 1, this.zoomIndex + dir));
    const z = ZOOMS[this.zoomIndex];
    this.inner.style.width = `${Math.max(1, z) * 100}%`;
    this.zoomLabel.textContent = zoomText(z);
    if (z < 1 || was < 1) this.ev.stretch?.(1 / Math.min(1, z));
    this.renderRuler();
    this.setTime(this.t);
  }

  private renderRuler(): void {
    const d = this.model?.duration ?? 0;
    const n = Math.min(64, Math.max(8, 4 * ZOOMS[this.zoomIndex]));
    const label = (s: number) => {
      const t = Math.round(s), p = (x: number) => String(x).padStart(2, '0');
      return d >= 3600 ? `${Math.floor(t / 3600)}:${p(Math.floor((t % 3600) / 60))}:${p(t % 60)}` : `${p(Math.floor(t / 60))}:${p(t % 60)}`;
    };
    fill(this.ruler, Array.from({ length: n + 1 }, (_x, i) => h('span', {
      style: i === n ? { right: '0' } : { left: `${(i / n) * 100}%` },
    }, label((d * i) / n))));
  }

  private renderOverlay(): void {
    const m = this.model;
    if (!m) return;
    const d = m.duration || 1;
    const pct = (t: number) => `${(Math.max(0, Math.min(d, t)) / d) * 100}%`;
    // The ranges row: Cut's parts as numbered bars, and the In { and Out } handles of the range being marked.
    fill(this.ranges,
      m.mode === 'cut' ? m.clips.map((c, i) => this.block(c, i, pct, true)) : null,
      h('span', { class: 'tl-range', style: { left: pct(m.inS), width: pct(m.outS - m.inS) } }),
      h('span', { class: 'tl-handle in', 'data-handle': 'in', title: 'In — drag to move (I)', style: { left: pct(m.inS) } }, '{'),
      h('span', { class: 'tl-handle out', 'data-handle': 'out', title: 'Out — drag to move (O)', style: { left: pct(m.outS) } }, '}'),
      (m.shots ?? []).map((t, k) => h('span', { class: 'tl-shot', 'data-shot': String(t), title: `Shot ${k + 2} starts here — click to go there`, style: { left: pct(t) } })),
      (m.pins ?? []).map((t, k) => h('span', { class: 'tl-pin', 'data-pin': String(t), title: `Marker ${k + 1} — click to go there, right-click to remove`, style: { left: pct(t) } })));
    // The band over every track between In and Out, with Cut's fades at its ends.
    const span = Math.max(1e-6, m.outS - m.inS);
    Object.assign(this.band.style, { left: `calc(var(--tl-head) + (100% - var(--tl-head)) * ${m.inS / d})`, width: `calc((100% - var(--tl-head)) * ${span / d})` });
    fill(this.band,
      m.mode === 'cut' && m.fadeIn > 0 ? h('span', { class: 'tl-fade in', style: { left: '0', width: `max(6px, ${Math.min(100, (m.fadeIn / span) * 100)}%)` } }) : null,
      m.mode === 'cut' && m.fadeOut > 0 ? h('span', { class: 'tl-fade out', style: { right: '0', width: `max(6px, ${Math.min(100, (m.fadeOut / span) * 100)}%)` } }) : null);
    const parts: HTMLElement[] = [...(m.shots ?? []).map((t) => h('span', { class: 'tl-shotline', style: { left: pct(t) } })), ...(m.pins ?? []).map((t) => h('span', { class: 'tl-pinline', style: { left: pct(t) } }))];
    if (m.mode === 'reframe') {
      for (const g of m.gaps ?? []) parts.push(h('span', { class: 'tl-gap', title: 'Nobody found here', style: { left: pct(g.from), width: pct(g.to - g.from) } }));
      for (const k of m.keys) parts.push(h('span', { class: 'tl-key', style: { left: pct(k) } }));
    }
    fill(this.overlay, parts);
  }

  /** A numbered bar for a part on the ranges row: click to jump to it, drag its ends to change it. */
  private block(c: TimelineClip, i: number, pct: (t: number) => string, filled: boolean): HTMLElement {
    const edge = (which: 'start' | 'end') => h('span', { class: `tl-pedge ${which}`, 'data-pedge': `${i}:${which}`, title: which === 'start' ? 'Drag to move this part’s start' : 'Drag to move this part’s end' });
    return h('button', {
      class: 'tl-clip' + (filled ? '' : ' part'), 'data-part': String(i), 'aria-label': `Part ${c.num} ${c.name}`, title: `${c.num} · ${c.name} — click to jump`,
      style: { left: pct(c.inS), width: pct(c.outS - c.inS), borderColor: c.color, background: filled && c.on ? c.color + '55' : 'transparent' },
      onMousedown: (e: MouseEvent) => { if (!(e.target as HTMLElement).closest('[data-pedge]')) e.stopPropagation(); },
      onClick: (e: MouseEvent) => { if (!(e.target as HTMLElement).closest('[data-pedge]')) this.ev.clipClick(i); },
    }, h('span', { style: { background: c.color } }, String(c.num)), edge('start'), edge('end'));
  }

  /** A part's end dragged on the ranges row. */
  private partDrag(e: MouseEvent, i: number, edge: 'start' | 'end'): void {
    e.preventDefault();
    e.stopPropagation();
    const at = (x: number) => { const r = this.ranges.getBoundingClientRect(); return Math.max(0, Math.min(1, (x - r.left) / r.width)) * (this.model?.duration ?? 0); };
    const move = (m: MouseEvent) => this.ev.partEdge?.(i, edge, at(m.clientX), false);
    const up = (m: MouseEvent) => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); this.ev.partEdge?.(i, edge, at(m.clientX), true); };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }

  /** Hand tool: the timeline follows the mouse left and right. */
  private handDrag(e: MouseEvent): void {
    e.preventDefault();
    const s = this.scroll, x0 = e.clientX, left0 = s.scrollLeft;
    // The whole timeline is in view: nothing to slide; say how to get there instead of doing nothing.
    if (s.scrollWidth <= s.clientWidth + 1) { toast('The whole timeline is shown.', 2800); return; }
    this.el.classList.add('grabbing');
    const move = (m: MouseEvent) => { s.scrollLeft = left0 - (m.clientX - x0); };
    const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); this.el.classList.remove('grabbing'); };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }

  /**
   * The selection box:
   * drawn from where the mouse went down; each clip it touches is marked while dragging and selected when let go.
   * Under 4 px of movement it is a click (`click`).
   */
  private boxDrag(e: MouseEvent, click: () => void): void {
    e.preventDefault();
    const x0 = e.clientX, y0 = e.clientY, add = e.shiftKey || e.ctrlKey;
    const box = h('div', { class: 'tl-box', 'aria-hidden': 'true' });
    let moved = false;
    // Every track's clips: V1 is in the main row, the other video and sound tracks in their own rows.
    const blocks = () => [...this.inner.querySelectorAll<HTMLElement>('[data-vclip], [data-aclip]')];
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
      if (!moved) { click(); return; }
      const hit = touched(rect(m));
      const ids = (key: 'vclip' | 'aclip') => hit.map((el) => el.dataset[key]).filter((x): x is string => x !== undefined).map(Number);
      this.ev.boxSelect?.(ids('vclip'), ids('aclip'), add);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }

  /**
   * Click or drag on the ruler or the ranges row seeks; dragging a green handle moves the start or end. In the track
   * rows the tools act (the Selection tool's box); the playhead does not move there.
   */
  private wireDrag(): void {
    const tracks = this.inner;
    tracks.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || !this.model) return;
      // The timeline tools: Hand slides the timeline, Zoom zooms where clicked, Razor splits V1's part.
      const tool = tlTool();
      if (tool === 'hand') { this.handDrag(e); return; }
      if (tool === 'zoom') { e.preventDefault(); this.zoomAt(e.clientX, e.altKey ? -1 : 1); return; }
      const handle = (e.target as HTMLElement).closest<HTMLElement>('[data-handle]')?.dataset.handle as 'in' | 'out' | undefined;
      // A shot's mark: straight to where the shot starts.
      const shot = (e.target as HTMLElement).closest<HTMLElement>('[data-shot]')?.dataset.shot;
      if (shot !== undefined && !handle) { e.preventDefault(); this.ev.seek(Number(shot)); return; }
      // A marker: straight to it; right-click is its menu.
      const pin = (e.target as HTMLElement).closest<HTMLElement>('[data-pin]')?.dataset.pin;
      if (pin !== undefined && !handle) { e.preventDefault(); this.ev.seek(Number(pin)); return; }
      // A part's end on the ranges row.
      const pedge = (e.target as HTMLElement).closest<HTMLElement>('[data-pedge]')?.dataset.pedge;
      if (pedge) { this.partDrag(e, Number(pedge.split(':')[0]), pedge.split(':')[1] as 'start' | 'end'); return; }
      if (tool === 'razor' && !handle && this.tracks.contains(e.target as Node)) {
        const r = this.tracks.getBoundingClientRect();
        e.preventDefault();
        this.ev.razor?.(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * this.model.duration, e.shiftKey);
        return;
      }
      const timeAt = (x: number) => {
        const r = this.tracks.getBoundingClientRect();
        return Math.max(0, Math.min(1, (x - r.left) / r.width)) * (this.model?.duration ?? 0);
      };
      // The track rows: the
      // playhead moves only from the ruler and the ranges row above them. Empty space in any video or sound track
      // (V1's marks layer included) is the Selection tool's box; a click there without a drag clears the
      // selection. Track names, buttons and the clips themselves keep their own clicks.
      const target = e.target as HTMLElement;
      const inTracks = !handle && (this.above.contains(target) || this.mainRow.contains(target) || this.rows.contains(target));
      if (inTracks) {
        if (target.closest('.tl-mainhead, .sr-label, .kr-label, button, input, select, [data-vclip], [data-aclip], .sr-edge')) return;
        const vrow = target.closest<HTMLElement>('[data-vtrack]'), arow = target.closest<HTMLElement>('[data-atrack]');
        const row = vrow ? { kind: 'video' as const, track: Number(vrow.dataset.vtrack) } : arow ? { kind: 'sound' as const, track: Number(arow.dataset.atrack) } : this.mainRow.contains(target) ? { kind: 'video' as const, track: 0 } : null;
        const at = timeAt(e.clientX);
        if (tool === 'select' && this.ev.boxSelect) this.boxDrag(e, () => { this.ev.boxSelect?.([], [], false); this.ev.emptyClick?.(row, at); });
        else e.preventDefault();
        return;
      }
      const act = (x: number) => {
        const t = timeAt(x);
        if (handle === 'in') this.ev.setIn(t);
        else if (handle === 'out') this.ev.setOut(t);
        else this.ev.seek(t);
      };
      act(e.clientX);
      const move = (m: MouseEvent) => act(m.clientX);
      const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); if (handle) this.ev.dragEnd(); };
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
      e.preventDefault();
    });
  }
}
