// Video track rows above the Video tool timeline strip: V8 … V2, top track first,
// each with an eye (hide) and a lock. Rows are thin; click a track name to show that track's thumbnails. Drag a clip
// to move it in time or to another track; drag its ends to trim it. Zooms and scrolls with the timeline.
import { penLine } from './pen-line.js';
import type { PenPt } from '../../../core/edit/pen-points.js';
import type { ClipToolOps } from './clip-tools.js';
import { MAX_VTRACKS, type VideoClip, type VideoTrack } from '../../../core/edit/video-tracks.js';
import { fill, h } from '../../lib/dom.js';
import { icon } from '../../icons/icons.js';
import { clipDrag } from './clip-drag.js';
import { tlTool } from './timeline-tools.js';

export interface VideoRowsEvents {
  select(id: number): void;
  /** Ctrl+click adds or takes away a clip, Shift+click selects a range. */
  selectMore?(id: number, how: 'toggle' | 'range'): void;
  move(id: number, dt: number, track: number, done: boolean): void;
  trim(id: number, edge: 'start' | 'end', dt: number, done: boolean): void;
  toggle(track: number, what: 'hidden' | 'locked' | 'thumbs'): void;
  addTrack(): void;
  removeTrack(track: number): void;
  /** The timeline tools' edits on a clip. */
  tools?(id: number): ClipToolOps;
  /** Snapping: the times a clip's ends snap to, other than its own. */
  snapPoints?(id: number): number[];
  /** Pen points: the clip's opacity line changed (`done` when let go). */
  setPts?(id: number, pts: PenPt[] | undefined, done: boolean): void;
  /** Right-click on a clip: its menu. */
  menu?(id: number, e: MouseEvent): void;
  /** Track select: mouse down on clip `id` with the Track select tool (`all`: Shift, every track). */
  trackPick?(id: number, all: boolean): void;
}

export interface VideoRowsView {
  clips: VideoClip[]; tracks: VideoTrack[]; pick: number | null; picks?: ReadonlySet<number>; duration: number; fps: number;
  /** Small pictures along a clip (null while they are being made). */
  thumbs(c: VideoClip): string[] | null;
}

/** The eye and lock buttons of a video track (also used for V1 in the timeline strip). */
export function trackButtons(t: VideoTrack, i: number, toggle: (what: 'hidden' | 'locked') => void, lock = true): HTMLElement[] {
  const stop = (e: MouseEvent) => e.stopPropagation();
  const b = (what: 'hidden' | 'locked', glyph: 'eye' | 'eyeOff' | 'lock' | 'unlock', title: string) => h('button', {
    // Not 'hidden': that class name hides elements everywhere in the app.
    class: 'vr-ib ' + (what === 'hidden' ? 'eye' : 'lock'), 'aria-pressed': String(t[what]), title, 'aria-label': `${title} V${i + 1}`, onMousedown: stop,
    onClick: (e: MouseEvent) => { stop(e); toggle(what); },
  }, icon(glyph, 11, { stroke: 2 }));
  return [
    b('hidden', t.hidden ? 'eyeOff' : 'eye', t.hidden ? 'Show this track' : 'Hide this track'),
    ...(lock ? [b('locked', t.locked ? 'lock' : 'unlock', t.locked ? 'Unlock this track' : 'Lock this track')] : []),
  ];
}

export class VideoRows {
  readonly el = h('div', { class: 'vr' });

  constructor(private readonly ev: VideoRowsEvents) {}

  render(v: VideoRowsView): void {
    const d = v.duration || 1;
    const pct = (t: number) => `${(Math.max(0, Math.min(d, t)) / d) * 100}%`;
    const stop = (e: MouseEvent) => e.stopPropagation();
    const rows: HTMLElement[] = [];
    for (let i = v.tracks.length - 1; i >= 1; i--) {
      const t = v.tracks[i];
      const empty = !v.clips.some((c) => c.track === i);
      rows.push(h('div', { class: 'vr-row' + (t.thumbs ? ' big' : '') + (t.hidden ? ' off' : '') + (t.locked ? ' locked' : ''), 'data-vtrack': String(i) },
        h('span', { class: 'sr-label vr-label', title: t.thumbs ? 'Thin view' : 'Show thumbnails', onMousedown: (e: MouseEvent) => { stop(e); this.ev.toggle(i, 'thumbs'); } },
          h('b', null, `V${i + 1}`), trackButtons(t, i, (what) => this.ev.toggle(i, what)),
          empty && v.tracks.length > 2
            ? h('button', { class: 'sr-x', title: 'Remove this empty track…', 'aria-label': `Remove track V${i + 1}`, onMousedown: stop, onClick: () => this.ev.removeTrack(i) }, '×')
            : null),
        h('div', { class: 'sr-lane' }, v.clips.filter((c) => c.track === i).map((c) => this.block(c, t, v, pct, d)))));
    }
    const add = v.tracks.length < MAX_VTRACKS
      ? h('div', { class: 'vr-row vr-addrow' }, h('span', { class: 'sr-label' },
        h('button', { class: 'kr-add', title: 'Add a video track', onMousedown: stop, onClick: () => this.ev.addTrack() }, '+ Track')))
      : null;
    fill(this.el, add, rows);
  }

  /** V1's clips (the opened video is a clip like the others), for the timeline's main row. */
  mainLane(v: VideoRowsView): HTMLElement {
    const d = v.duration || 1;
    const pct = (t: number) => `${(Math.max(0, Math.min(d, t)) / d) * 100}%`;
    return h('div', { class: 'sr-lane vr-mainlane', 'data-vtrack': '0' }, v.clips.filter((c) => c.track === 0).map((c) => this.block(c, v.tracks[0], v, pct, d)));
  }

  private block(c: VideoClip, t: VideoTrack, v: VideoRowsView, pct: (t: number) => string, d: number): HTMLElement {
    const grab = (edge: 'start' | 'end' | null) => (e: MouseEvent) => {
      if (t.locked) { e.stopPropagation(); this.ev.select(c.id); return; }
      // Several clips: Ctrl+click and Shift+click with the Selection tool select, they do not drag.
      if (e.button === 0 && edge === null && tlTool() === 'select' && this.ev.selectMore && (e.ctrlKey || e.metaKey || e.shiftKey)) {
        e.stopPropagation(); e.preventDefault();
        this.ev.selectMore(c.id, e.shiftKey ? 'range' : 'toggle');
        return;
      }
      const inGroup = !!v.picks && v.picks.size > 1 && v.picks.has(c.id);
      // Track select: this clip and every clip after it are selected (and shown so).
      const track = edge === null && tlTool() === 'track' && !!this.ev.trackPick, all = e.shiftKey;
      clipDrag(e, {
        duration: d, fps: v.fps, track: c.track, down: -1, edge,
        // A clip of the selected group keeps the group, so they are dragged together.
        pick: () => { if (track) this.ev.trackPick!(c.id, all); else if (!inGroup || edge !== null) this.ev.select(c.id); },
        clicked: () => { if (!track && inGroup && edge === null) this.ev.select(c.id); },
        move: (dt, track, done) => this.ev.move(c.id, dt, track, done),
        trim: (which, dt, done) => this.ev.trim(c.id, which, dt, done),
        tools: this.ev.tools?.(c.id), slipRoom: !c.image && c.fileDur - c.length > 1e-3,
        snap: this.ev.snapPoints ? { start: c.start, length: c.length, points: () => this.ev.snapPoints!(c.id) } : undefined,
      });
    };
    const pics = t.thumbs ? v.thumbs(c) : null;
    return h('span', {
      class: 'vr-block' + (c.text ? ' text' : c.image ? ' image' : '') + (v.pick === c.id || v.picks?.has(c.id) ? ' on' : '') + (c.link !== undefined ? ' linked' : ''),
      style: { left: pct(c.start), width: pct(c.length) }, title: c.name, 'data-vclip': String(c.id), onMousedown: grab(null),
      onContextmenu: (e: MouseEvent) => { e.preventDefault(); e.stopPropagation(); if (!v.picks?.has(c.id)) this.ev.select(c.id); this.ev.menu?.(c.id, e); },
    },
    pics ? h('span', { class: 'vr-pics' }, pics.map((u) => h('span', { style: { backgroundImage: u ? `url("${u}")` : '' } }))) : null,
    h('span', { class: 'sr-edge start', onMousedown: grab('start') }),
    h('span', { class: 'sr-text' }, c.text ? [h('b', { class: 'vr-t' }, 'T'), ' ', c.text.text] : c.name),
    t.locked ? null : penLine(c, 100, c.opacity, (pts, done) => this.ev.setPts?.(c.id, pts, done)),
    h('span', { class: 'sr-edge end', onMousedown: grab('end') }));
  }
}
