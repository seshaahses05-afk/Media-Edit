// Dragging a clip on the track rows (sound, video): move it in time and to another track, or drag one end
// to trim it. Times snap to frames; tracks follow the mouse row by row. The timeline tools change what a drag
// does: Razor splits where clicked, Slip and Ripple edit drag the file or the end, Track select moves the clips
// after along; Hand and Zoom are left to the timeline itself.

import { snapOn } from './snap-state.js';
import type { ClipToolOps } from './clip-tools.js';
import { tlTool } from './timeline-tools.js';
import { toast } from '../../components/modal.js';

export interface ClipDragOpts {
  duration: number;
  fps: number;
  /** The clip's track now, and +1 when rows below are higher tracks (sound), −1 when rows above are (video). */
  track: number;
  down: 1 | -1;
  /** null = the clip itself (move), else the end being trimmed. */
  edge: 'start' | 'end' | null;
  move(dt: number, track: number, done: boolean): void;
  trim(edge: 'start' | 'end', dt: number, done: boolean): void;
  /** Called first, before anything is redrawn (select the clip). */
  pick(): void;
  /** Let go without moving (a clip of a selected group is then selected alone). */
  clicked?(): void;
  /** The tools' edits on this clip; none: only Selection's move and trim. */
  tools?: ClipToolOps;
  /** For Slip: whether the clip's file has more than the clip shows (else Slip says why it cannot). */
  slipRoom?: boolean;
  /**
   * Snapping: the clip's place now, and the times its ends snap to (the playhead, In / Out, the other clips'
   * ends) when they come within a few pixels. Alt while dragging: no snapping.
   */
  snap?: { start: number; length: number; points(): number[] };
}

/** How near (px) an end must come to a point to snap to it. */
const SNAP_PX = 8;

/** `dt` changed so the moved end(s) land on the nearest point within reach; unchanged when none is near. */
function snapped(dt: number, ends: number[], points: number[], reach: number): number {
  let best = 0, gap = reach;
  for (const e of ends) for (const p of points) { const d = p - (e + dt); if (Math.abs(d) < gap) { gap = Math.abs(d); best = d; } }
  return dt + best;
}

export function clipDrag(e: MouseEvent, o: ClipDragOpts): void {
  const tool = tlTool();
  // Hand and Zoom are the timeline's; Pen works on the clip's line (pen-line.ts).
  if (e.button !== 0 || tool === 'hand' || tool === 'zoom' || tool === 'pen') return;
  e.stopPropagation();
  e.preventDefault();
  // Measured first: selecting redraws the rows.
  const block = (e.target as HTMLElement).closest('.sr-block, .vr-block') as HTMLElement | null;
  const row = (block?.parentElement ?? (e.target as HTMLElement)).getBoundingClientRect();
  const width = Math.max(1, row.width), rowH = Math.max(1, row.height);
  const tools = o.tools;
  if (tool === 'razor' && tools) { o.pick(); tools.split(((e.clientX - row.left) / width) * o.duration, e.shiftKey); return; }
  const all = e.shiftKey;
  o.pick();
  // Slip needs more of the file than the clip shows; say so instead of doing nothing.
  if (tool === 'slip' && o.slipRoom === false) { toast('Nothing to slip: the clip shows all of its file.', 3000); return; }
  const x0 = e.clientX, y0 = e.clientY;
  let moved = false, dt = 0, track = o.track, points: number[] | undefined;
  const move = (m: MouseEvent) => {
    if (!moved && Math.abs(m.clientX - x0) < 3 && Math.abs(m.clientY - y0) < 6) return;
    moved = true;
    dt = Math.round((((m.clientX - x0) / width) * o.duration) * o.fps) / o.fps;
    if (o.snap && !m.altKey && snapOn() && tool !== 'slip') {
      const s = o.snap, ends = o.edge === 'start' ? [s.start] : o.edge === 'end' ? [s.start + s.length] : [s.start, s.start + s.length];
      dt = snapped(dt, ends, points ??= s.points(), (SNAP_PX / width) * o.duration);
    }
    if (tools && tool === 'slip') { tools.slip(dt, false); return; }
    if (o.edge) { if (tools && tool === 'ripple') tools.ripple(o.edge, dt, false); else o.trim(o.edge, dt, false); return; }
    if (tools && tool === 'track') { tools.forward(dt, all, false); return; }
    track = Math.max(0, o.track + o.down * Math.round((m.clientY - y0) / rowH));
    o.move(dt, track, false);
  };
  const up = () => {
    window.removeEventListener('mousemove', move);
    window.removeEventListener('mouseup', up);
    if (!moved) { o.clicked?.(); return; }
    if (tools && tool === 'slip') tools.slip(dt, true);
    else if (o.edge) { if (tools && tool === 'ripple') tools.ripple(o.edge, dt, true); else o.trim(o.edge, dt, true); }
    else if (tools && tool === 'track') tools.forward(dt, all, true);
    else o.move(dt, track, true);
  };
  window.addEventListener('mousemove', move);
  window.addEventListener('mouseup', up);
}
