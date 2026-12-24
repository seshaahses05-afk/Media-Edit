// The Captions row on the Video edit timeline: the current reel's captions as blocks on the video's own clock, between
// the video tracks and
// the sound tracks, so each one is seen over the speech it belongs to. Click a block to select it (the panel shows
// its words), drag it to move it, drag an end to trim it, Delete takes it out. Lives inside the timeline, so it
// zooms and scrolls with it. Shown only when there are captions.
import type { CaptionBlock } from '../../../core/reel/caption-edit.js';
import { h, fill } from '../../lib/dom.js';

export interface CaptionRowEvents {
  select(id: number): void;
  /** The caption dragged by `dt` seconds of the video's clock (`edge`: trimming that end); `done` when let go. */
  move(id: number, dt: number, edge: 'start' | 'end' | null, done: boolean): void;
  /** Let go without moving: go to the caption's start. */
  seek(from: number): void;
}

/** How near (px) an end a press must be to trim instead of move. */
const EDGE_PX = 7;

export class CaptionRow {
  readonly el: HTMLElement;

  /** `label`: CC for captions; T for the text layers row. */
  constructor(private readonly ev: CaptionRowEvents, private readonly label = 'CC', kind = '') {
    this.el = h('div', { class: `cap-row${kind ? ` ${kind}` : ''}` });
  }

  render(blocks: readonly CaptionBlock[], selected: number | null, duration: number, fps: number): void {
    const d = duration || 1, pct = (t: number) => `${(Math.max(0, Math.min(d, t)) / d) * 100}%`;
    fill(this.el,
      h('span', { class: 'cap-label' }, h('b', null, this.label), ` ${blocks.length}`),
      h('div', { class: 'cap-track' }, blocks.map((b) => h('div', {
        class: 'cap-block' + (b.id === selected ? ' on' : ''), style: { left: pct(b.from), width: pct(b.to - b.from) }, title: `${b.text}\n${b.from.toFixed(2)} – ${b.to.toFixed(2)} s`,
        onMousedown: (e: MouseEvent) => this.grab(e, b, d, fps),
        onMousemove: (e: MouseEvent) => { (e.currentTarget as HTMLElement).style.cursor = this.edgeAt(e) ? 'ew-resize' : 'move'; },
      }, h('span', { class: 'cap-text' }, b.text)))));
  }

  /** Which end of the block the mouse is near, or null (the middle: a move). */
  private edgeAt(e: MouseEvent): 'start' | 'end' | null {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    if (e.clientX - r.left <= EDGE_PX) return 'start';
    if (r.right - e.clientX <= EDGE_PX) return 'end';
    return null;
  }

  /** Mouse down on a block: selected; then a drag moves it (or trims the end pressed), to frames; let go: seek. */
  private grab(e: MouseEvent, b: CaptionBlock, duration: number, fps: number): void {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const edge = this.edgeAt(e);
    // Measured first: selecting redraws the row.
    const width = Math.max(1, (e.currentTarget as HTMLElement).parentElement?.getBoundingClientRect().width ?? 1);
    this.ev.select(b.id);
    const x0 = e.clientX;
    let moved = false, dt = 0;
    const step = (x: number) => Math.round((((x - x0) / width) * duration) * fps) / fps;
    const move = (m: MouseEvent) => {
      if (!moved && Math.abs(m.clientX - x0) < 3) return;
      moved = true;
      dt = step(m.clientX);
      this.ev.move(b.id, dt, edge, false);
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      if (moved) this.ev.move(b.id, dt, edge, true);
      else this.ev.seek(b.from);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }
}
