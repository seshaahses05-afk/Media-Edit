// The move / scale / turn box on a picture, as in Multicam's split screen: drag
// inside to move, drag a corner to scale, drag the round handle to turn ([Shift]: steps of 15°), the wheel scales,
// a double-click puts it back. It sits over a canvas that shows a W × H frame (Reframe's Output preview, Reel edit's
// picture); the host says where the picture is in that frame and turns a drag into its own settings. The box is cut
// off at the canvas (a picture zoomed past the frame would otherwise cover the screen); handles that would fall
// outside stay at its edge, still grabbable — scaling and turning go by the picture's centre, not the handle.
import { h } from '../../lib/dom.js';

/** The picture in the frame's own pixels: centre, size, turn (degrees) and the host's scale value (e.g. 100 %). */
export interface Placed { cx: number; cy: number; w: number; h: number; r: number; s: number }

export interface PoseBoxHost {
  /** The frame's size in its own pixels; null hides the box. */
  frame(): { w: number; h: number } | null;
  placed(): Placed | null;
  /** A drag (or wheel step): where the centre goes, the new scale value and turn; `done` at the end. */
  change(to: { cx: number; cy: number; s: number; r: number }, from: Placed, done: boolean): void;
  reset(): void;
}

type Kind = 'move' | 'scale' | 'turn';
/** The corners, as signs of half the width and height. */
const CORNERS: Array<[number, number]> = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
const WHEEL_STEP = 1.1;
/** Room around the canvas for the handles (screen pixels); the turn handle sits this far above the box. */
const MARGIN = 10, TURN_GAP = 26;

export class PoseBox {
  /** The canvas's area (plus a margin), cutting off the box; the outline turns, the handles are placed one by one. */
  private clip = h('div', { class: 'pose-clip hidden', 'aria-hidden': 'true' });
  private el = h('div', { class: 'pose-box' });
  private body = h('div', { class: 'pose-body' });
  private corners = CORNERS.map(() => h('span', { class: 'pose-corner', title: 'Drag to scale' }));
  private turn = h('span', { class: 'pose-turn', title: 'Drag to turn (Shift: 15° steps)' });
  private visible = false;

  /**
   * `moveInside`: dragging inside the box moves the picture; `canvasEvents`: the wheel and a double-click on the
   * canvas work too. Both are off where the canvas already moves and zooms the picture itself.
   */
  constructor(private readonly holder: HTMLElement, private readonly canvas: HTMLCanvasElement, private readonly host: PoseBoxHost,
    opts: { moveInside: boolean; canvasEvents: boolean }) {
    const moveInside = opts.moveInside;
    this.body.classList.toggle('pose-move', moveInside);
    this.el.append(this.body, h('span', { class: 'pose-stem' }));
    this.clip.append(this.el, ...this.corners, this.turn);
    holder.append(this.clip);
    if (moveInside) this.body.addEventListener('mousedown', (e) => this.start(e, 'move'));
    this.turn.addEventListener('mousedown', (e) => this.start(e, 'turn'));
    for (const c of this.corners) c.addEventListener('mousedown', (e) => this.start(e, 'scale'));
    for (const target of opts.canvasEvents ? [this.clip, canvas] : [this.clip]) {
      target.addEventListener('wheel', (e) => this.wheel(e as WheelEvent), { passive: false });
      target.addEventListener('dblclick', () => { if (this.visible) this.host.reset(); });
    }
  }

  /**
   * Frame pixels per screen pixel; the canvas's corner and size within the holder (screen pixels, as it shows); and
   * its turn on screen (Cut's rotation turns the whole picture) with its centre, so the box follows it.
   */
  private scale(): { k: number; ox: number; oy: number; cw: number; ch: number; a: number; mx: number; my: number; f: { w: number; h: number } } | null {
    const f = this.host.frame();
    const c = this.canvas.getBoundingClientRect(), hr = this.holder.getBoundingClientRect();
    if (!f || !c.width) return null;
    const t = getComputedStyle(this.canvas).transform, m = t && t !== 'none' ? new DOMMatrixReadOnly(t) : null;
    const sigma = m ? Math.hypot(m.a, m.b) : 1, a = m ? Math.atan2(m.b, m.a) : 0;
    const shown = m ? this.canvas.offsetWidth * sigma : c.width;
    return { k: f.w / Math.max(1, shown), ox: c.left - hr.left, oy: c.top - hr.top, cw: c.width, ch: c.height, a, mx: c.left + c.width / 2 - hr.left, my: c.top + c.height / 2 - hr.top, f };
  }

  /** A point of the frame (its own pixels) in the holder (screen pixels), the picture's turn on screen included. */
  private toHolder(m: NonNullable<ReturnType<PoseBox['scale']>>, fx: number, fy: number): { x: number; y: number } {
    const dx = (fx - m.f.w / 2) / m.k, dy = (fy - m.f.h / 2) / m.k, cos = Math.cos(m.a), sin = Math.sin(m.a);
    return { x: m.mx + dx * cos - dy * sin, y: m.my + dx * sin + dy * cos };
  }

  /** Puts the box where the picture is now (call after each drawing). */
  refresh(show = true): void {
    const p = show ? this.host.placed() : null, m = this.scale();
    this.visible = !!p && !!m;
    this.clip.classList.toggle('hidden', !this.visible);
    if (!p || !m) return;
    const W = m.cw + 2 * MARGIN, H = m.ch + 2 * MARGIN;
    Object.assign(this.clip.style, { left: `${m.ox - MARGIN}px`, top: `${m.oy - MARGIN}px`, width: `${W}px`, height: `${H}px` });
    const w = p.w / m.k, ht = p.h / m.k, at = this.toHolder(m, p.cx, p.cy);
    const cx = at.x - (m.ox - MARGIN), cy = at.y - (m.oy - MARGIN), turn = p.r + (m.a * 180) / Math.PI;
    Object.assign(this.el.style, { left: `${cx - w / 2}px`, top: `${cy - ht / 2}px`, width: `${w}px`, height: `${ht}px`, transform: `rotate(${turn}deg)` });
    // A point of the turned box (offset from its centre), kept inside the clip so its handle can be grabbed.
    const a = (turn * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
    const put = (el: HTMLElement, dx: number, dy: number) => {
      const x = cx + dx * cos - dy * sin, y = cy + dx * sin + dy * cos;
      el.style.left = `${Math.min(W - 6, Math.max(6, x))}px`;
      el.style.top = `${Math.min(H - 6, Math.max(6, y))}px`;
    };
    this.corners.forEach((el, i) => put(el, (CORNERS[i][0] * w) / 2, (CORNERS[i][1] * ht) / 2));
    put(this.turn, 0, -ht / 2 - TURN_GAP);
  }

  /** Back to how it was at first (the host's reset). */
  reset(): void { this.host.reset(); }

  /**
   * Fill the frame (the picture covers it, edges cut off) or Fit the frame (all of it shows), centred and upright
   *: the picture's own shape stays, only its scale changes.
   */
  fit(mode: 'fill' | 'fit'): void {
    const f = this.host.frame(), p = this.host.placed();
    if (!f || !p || !p.w || !p.h) return;
    const aspect = p.w / p.h, wide = aspect >= f.w / f.h;
    const w = mode === 'fill' ? (wide ? f.h * aspect : f.w) : (wide ? f.w : f.h * aspect);
    this.host.change({ cx: f.w / 2, cy: f.h / 2, s: p.s * (w / p.w), r: 0 }, p, true);
  }

  /** Starts a move from a mouse-down elsewhere (the thing was just clicked on the picture). */
  grab(e: MouseEvent): void { this.start(e, 'move'); }

  private start(e: MouseEvent, kind: Kind): void {
    const from = this.host.placed(), m = this.scale();
    if (e.button !== 0 || !from || !m) return;
    e.preventDefault();
    e.stopPropagation();
    const hr = this.holder.getBoundingClientRect(), at = this.toHolder(m, from.cx, from.cy);
    // The picture's centre on screen, for scaling and turning around it.
    const sx = hr.left + at.x, sy = hr.top + at.y, cos = Math.cos(-m.a), sin = Math.sin(-m.a);
    const d0 = Math.max(1, Math.hypot(e.clientX - sx, e.clientY - sy));
    const a0 = Math.atan2(e.clientY - sy, e.clientX - sx);
    let to = { cx: from.cx, cy: from.cy, s: from.s, r: from.r };
    this.clip.classList.add('dragging');
    const move = (ev: MouseEvent) => {
      // A move on screen, turned back into the frame's own directions (the picture may be turned).
      const dx = ev.clientX - e.clientX, dy = ev.clientY - e.clientY;
      if (kind === 'move') to = { ...to, cx: from.cx + (dx * cos - dy * sin) * m.k, cy: from.cy + (dx * sin + dy * cos) * m.k };
      else if (kind === 'scale') to = { ...to, s: from.s * (Math.hypot(ev.clientX - sx, ev.clientY - sy) / d0) };
      else {
        const turn = from.r + ((Math.atan2(ev.clientY - sy, ev.clientX - sx) - a0) * 180) / Math.PI;
        const r = ((turn + 540) % 360) - 180;
        to = { ...to, r: ev.shiftKey ? Math.round(r / 15) * 15 : Math.round(r * 10) / 10 };
      }
      this.host.change(to, from, false);
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      this.clip.classList.remove('dragging');
      this.host.change(to, from, true);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }

  private wheel(e: WheelEvent): void {
    const from = this.host.placed();
    if (!this.visible || !from || !e.deltaY) return;
    e.preventDefault();
    e.stopPropagation();
    this.host.change({ cx: from.cx, cy: from.cy, s: from.s * (e.deltaY < 0 ? WHEEL_STEP : 1 / WHEEL_STEP), r: from.r }, from, true);
  }
}
