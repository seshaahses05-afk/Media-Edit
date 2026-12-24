// Reframe keyframe rows under the timeline: one row each for Position, Scale and
// Rotation. Click a ◆ to select it (Shift adds to the selection), drag to move the selected keyframes in time,
// ◆+ adds a keyframe for that row at the playhead. Lives inside the timeline, so it zooms and scrolls with it.
import type { Motion, MotionProp } from '../../../core/edit/motion.js';
import { h, fill } from '../../lib/dom.js';

export interface KeyRowsEvents {
  select(ids: Set<number>): void;
  /** Selected keyframes dragged by `dt` seconds (`done` when the mouse is let go, for one Undo step). */
  move(dt: number, done: boolean): void;
  seek(t: number): void;
  add(prop: MotionProp): void;
}

const ROWS: Array<[MotionProp, string]> = [['pos', 'Position'], ['scale', 'Scale'], ['rot', 'Rotation']];

export class KeyRows {
  readonly el = h('div', { class: 'kr' });

  constructor(private readonly ev: KeyRowsEvents) {}

  render(m: Motion, selected: ReadonlySet<number>, duration: number, fps: number): void {
    const d = duration || 1;
    const pct = (t: number) => `${(Math.max(0, Math.min(d, t)) / d) * 100}%`;
    fill(this.el, ROWS.map(([prop, label]) => {
      const keys = m[prop] as Array<{ id: number; t: number }>;
      return h('div', { class: 'kr-row' },
        h('span', { class: 'kr-label' }, label,
          h('button', { class: 'kr-add', title: `Add a ${label.toLowerCase()} keyframe at the playhead`, 'aria-label': `Add ${label} keyframe`,
            onMousedown: (e: MouseEvent) => e.stopPropagation(), onClick: () => this.ev.add(prop) }, '◆+')),
        h('div', { class: 'kr-track' }, keys.map((k) => h('span', {
          class: 'kr-key' + (selected.has(k.id) ? ' on' : ''), style: { left: pct(k.t) }, title: `${label} · ${k.t.toFixed(2)} s`,
          onMousedown: (e: MouseEvent) => this.grab(e, k.id, k.t, selected, d, fps),
        }))));
    }));
  }

  /** Mouse down on a ◆: select it (Shift: add / remove), then a drag moves every selected keyframe. */
  private grab(e: MouseEvent, id: number, t: number, selected: ReadonlySet<number>, duration: number, fps: number): void {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    // Measured first: selecting redraws the rows.
    const width = Math.max(1, ((e.target as HTMLElement).parentElement?.getBoundingClientRect().width ?? 1));
    let sel = new Set(selected);
    if (e.shiftKey) { if (sel.has(id)) sel.delete(id); else sel.add(id); }
    else if (!sel.has(id)) sel = new Set([id]);
    this.ev.select(sel);
    if (!sel.has(id)) return;
    const x0 = e.clientX;
    let moved = false, dt = 0;
    const step = (x: number) => Math.round((((x - x0) / width) * duration) * fps) / fps;
    const move = (m: MouseEvent) => {
      if (!moved && Math.abs(m.clientX - x0) < 3) return;
      moved = true;
      dt = step(m.clientX);
      this.ev.move(dt, false);
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      if (moved) this.ev.move(dt, true);
      else this.ev.seek(t);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }
}
