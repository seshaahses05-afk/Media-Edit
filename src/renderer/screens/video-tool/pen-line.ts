// Pen points on a clip block: the clip's volume or opacity line drawn over it —
// with the Pen tool, a click adds a point there (higher = louder / more seen) and drags it, a point is dragged to move
// it, Alt-click takes it out. With other tools the line only shows when the clip has points.
import { addPt, movePt, removePt, valueAt, type PenPt } from '../../../core/edit/pen-points.js';
import { fileSpan } from '../../../core/edit/clip-speed.js';
import { tlTool } from './timeline-tools.js';

const SVG = 'http://www.w3.org/2000/svg';

export interface PenClip { start: number; offset: number; length: number; pts?: PenPt[]; speed?: number }

/**
 * The line over a clip block, or null when there is nothing to show. `max` is the top of the block (volume 200,
 * opacity 100), `base` the clip's own value without points; `set` gets the new points (`done` when let go).
 */
export function penLine(c: PenClip, max: number, base: number, set: (pts: PenPt[] | undefined, done: boolean) => void): SVGSVGElement | null {
  const on = tlTool() === 'pen', pts = c.pts ?? [];
  if (!on && !pts.length) return null;
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'pen-line' + (on ? ' on' : ''));
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('preserveAspectRatio', 'none');
  const x = (t: number) => ((t - c.offset) / Math.max(0.01, fileSpan(c))) * 100, y = (v: number) => 100 - (v / max) * 100;
  const line = document.createElementNS(SVG, 'polyline');
  const at = (t: number) => `${x(t)},${y(valueAt(pts, t, base))}`;
  line.setAttribute('points', [at(c.offset), ...pts.filter((p) => p.t > c.offset && p.t < c.offset + fileSpan(c)).map((p) => at(p.t)), at(c.offset + fileSpan(c))].join(' '));
  line.setAttribute('vector-effect', 'non-scaling-stroke');
  svg.append(line);
  // Each point is a zero-length line with a wide square end, so it keeps its size when the block stretches.
  pts.forEach((p, i) => {
    if (p.t < c.offset - 1e-6 || p.t > c.offset + fileSpan(c) + 1e-6) return;
    const dot = document.createElementNS(SVG, 'line');
    dot.setAttribute('x1', String(x(p.t))); dot.setAttribute('x2', String(x(p.t)));
    dot.setAttribute('y1', String(y(p.v))); dot.setAttribute('y2', String(y(p.v)));
    dot.setAttribute('class', 'pen-pt');
    dot.setAttribute('vector-effect', 'non-scaling-stroke');
    dot.dataset.i = String(i);
    svg.append(dot);
  });
  if (!on) return svg;
  svg.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const r = svg.getBoundingClientRect();
    const tAt = (cx: number) => c.offset + Math.max(0, Math.min(1, (cx - r.left) / Math.max(1, r.width))) * fileSpan(c);
    const vAt = (cy: number) => (1 - Math.max(0, Math.min(1, (cy - r.top) / Math.max(1, r.height)))) * max;
    // The nearest point within 6 px is the one grabbed; otherwise a new one.
    const near = pts.findIndex((p) => Math.abs(r.left + (x(p.t) / 100) * r.width - e.clientX) < 6 && Math.abs(r.top + (y(p.v) / 100) * r.height - e.clientY) < 8);
    if (near >= 0 && e.altKey) { const rest = removePt(pts, near); set(rest.length ? rest : undefined, true); return; }
    let list = pts, i = near;
    if (i < 0) { const a = addPt(pts, tAt(e.clientX), vAt(e.clientY), max); list = a.pts; i = a.index; set(list, false); }
    const move = (m: MouseEvent) => { list = movePt(list, i, tAt(m.clientX), vAt(m.clientY), max); set(list, false); };
    const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); set(list, true); };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  });
  return svg;
}
