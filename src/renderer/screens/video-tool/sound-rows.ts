// Sound track rows under the Video tool timeline: A1 … A8, each with M (mute)
// and S (solo). Click a track name to choose where Insert puts a sound. Drag a clip to move it in time or to another
// track; drag its ends to trim it. Lives inside the timeline, so it zooms and scrolls with it.
import { penLine } from './pen-line.js';
import { fileSpan } from '../../../core/edit/clip-speed.js';
import { waveStrip } from './wave-strip.js';
import type { PenPt } from '../../../core/edit/pen-points.js';
import type { ClipToolOps } from './clip-tools.js';
import { MAX_TRACKS, type SoundClip, type SoundTrack } from '../../../core/edit/sound-tracks.js';
import { fill, h } from '../../lib/dom.js';
import { clipDrag } from './clip-drag.js';
import { tlTool } from './timeline-tools.js';

/** 'orig' = the video's linked sound on A1; a number = a clip's id. */
export type SoundPick = 'orig' | number | null;

export interface SoundRowsEvents {
  select(pick: SoundPick): void;
  selectTrack(i: number): void;
  /** A clip dragged by `dt` seconds onto `track` (`done` when let go). */
  move(id: number, dt: number, track: number, done: boolean): void;
  trim(id: number, edge: 'start' | 'end', dt: number, done: boolean): void;
  toggle(track: number, what: 'mute' | 'solo'): void;
  /** The track's name clicked: tall with waveforms, or thin again. */
  toggleWave?(track: number): void;
  addTrack(): void;
  removeTrack(track: number): void;
  /** The timeline tools' edits on a clip. */
  tools?(id: number): ClipToolOps;
  /** Snapping: the times a clip's ends snap to, other than its own. */
  snapPoints?(id: number): number[];
  /** Pen points: the clip's volume line changed (`done` when let go). */
  setPts?(id: number, pts: PenPt[] | undefined, done: boolean): void;
  /** Right-click on a clip: its menu. */
  menu?(id: number, e: MouseEvent): void;
  /** Right-click on a track's name: its menu (Track volume…). */
  trackMenu?(track: number, e: MouseEvent): void;
  /** Track select: mouse down on clip `id` with the Track select tool (`all`: Shift, every track). */
  trackPick?(id: number, all: boolean): void;
}

export interface SoundRowsView {
  clips: SoundClip[]; tracks: SoundTrack[]; detached: boolean; linkedMute: boolean;
  pick: SoundPick; selTrack: number; duration: number; fps: number;
  /** Clips shown selected with the pick (Track select). */
  picks?: ReadonlySet<number>;
}

export class SoundRows {
  readonly el = h('div', { class: 'sr' });

  constructor(private readonly ev: SoundRowsEvents) {}

  render(v: SoundRowsView): void {
    const d = v.duration || 1;
    const pct = (t: number) => `${(Math.max(0, Math.min(d, t)) / d) * 100}%`;
    const stop = (e: MouseEvent) => e.stopPropagation();
    const rows = v.tracks.map((t, i) => {
      const empty = !v.clips.some((c) => c.track === i) && (i > 0 || v.detached);
      const toggle = (what: 'mute' | 'solo', text: string, title: string) => h('button', {
        class: 'sr-ms ' + what, 'aria-pressed': String(t[what]), title, onMousedown: stop, onClick: () => this.ev.toggle(i, what),
      }, text);
      return h('div', { class: 'sr-row' + (i === v.selTrack ? ' sel' : '') + (t.mute ? ' muted' : '') + (t.wave ? ' big' : ''), 'data-atrack': String(i) },
        h('span', { class: 'sr-label', title: t.wave ? `Track A${i + 1} — thin view` : `Track A${i + 1} — show the waveform`, onMousedown: (e: MouseEvent) => { if (e.button !== 0) return; stop(e); this.ev.selectTrack(i); this.ev.toggleWave?.(i); },
          onContextmenu: (e: MouseEvent) => { stop(e); this.ev.trackMenu?.(i, e); } },
          h('b', null, `A${i + 1}`), toggle('mute', 'M', 'Mute this track'), toggle('solo', 'S', 'Solo: hear only this track'),
          empty && i > 0 && v.tracks.length > 2
            ? h('button', { class: 'sr-x', title: 'Remove this empty track…', 'aria-label': `Remove track A${i + 1}`, onMousedown: stop, onClick: () => this.ev.removeTrack(i) }, '×')
            : null),
        h('div', { class: 'sr-lane' }, i === 0 && !v.detached ? h('span', {
          class: 'sr-block orig' + (v.linkedMute ? ' gone' : '') + (v.pick === 'orig' ? ' on' : ''), style: { left: '0', width: '100%' },
          title: v.linkedMute ? 'The video’s sound is deleted' : 'The video’s own sound (linked)',
          onMousedown: (e: MouseEvent) => { stop(e); this.ev.select('orig'); },
        }, v.linkedMute ? 'Deleted' : 'Video sound') : null,
        v.clips.filter((c) => c.track === i).map((c) => this.block(c, v, pct, d))));
    });
    const add = v.tracks.length < MAX_TRACKS
      ? h('div', { class: 'sr-row sr-addrow' }, h('span', { class: 'sr-label' },
        h('button', { class: 'kr-add', title: 'Add a sound track', onMousedown: stop, onClick: () => this.ev.addTrack() }, '+ Track')))
      : null;
    fill(this.el, rows, add);
  }

  private block(c: SoundClip, v: SoundRowsView, pct: (t: number) => string, d: number): HTMLElement {
    const edge = (which: 'start' | 'end') => h('span', {
      class: `sr-edge ${which}`, onMousedown: (e: MouseEvent) => this.grab(e, c, d, v.fps, which),
    });
    return h('span', {
      class: 'sr-block add' + (c.orig ? ' detached' : '') + (v.pick === c.id || v.picks?.has(c.id) ? ' on' : ''),
      style: { left: pct(c.start), width: pct(c.length) }, title: c.name, 'data-aclip': String(c.id),
      onMousedown: (e: MouseEvent) => this.grab(e, c, d, v.fps, null),
      onContextmenu: (e: MouseEvent) => { e.preventDefault(); e.stopPropagation(); this.ev.select(c.id); this.ev.menu?.(c.id, e); },
    }, v.tracks[c.track]?.wave ? waveStrip(c.path, c.offset, fileSpan(c), c.volume) : null,
    edge('start'), h('span', { class: 'sr-text' }, c.orig ? 'Video sound' : c.name),
    penLine(c, 200, c.volume, (pts, done) => this.ev.setPts?.(c.id, pts, done)), edge('end'));
  }

  /** Mouse down on a clip (move, also to another track) or on one of its ends (trim). */
  private grab(e: MouseEvent, c: SoundClip, duration: number, fps: number, edge: 'start' | 'end' | null): void {
    clipDrag(e, {
      duration, fps, track: c.track, down: 1, edge,
      pick: () => { if (edge === null && tlTool() === 'track' && this.ev.trackPick) this.ev.trackPick(c.id, e.shiftKey); else this.ev.select(c.id); },
      move: (dt, track, done) => this.ev.move(c.id, dt, track, done),
      trim: (which, dt, done) => this.ev.trim(c.id, which, dt, done),
      tools: this.ev.tools?.(c.id), slipRoom: c.fileDur - c.length > 1e-3,
      snap: this.ev.snapPoints ? { start: c.start, length: c.length, points: () => this.ev.snapPoints!(c.id) } : undefined,
    });
  }
}
