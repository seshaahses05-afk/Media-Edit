// The editor's track rows: video tracks V2 … (top first), sound tracks
// A1 … (A1 holds the video's own sound) and Reframe's keyframes, under the parts on the editor's timeline. Only rows
// with something in them show, each labelled at its own start. Clips
// live on the video's clock, so each is drawn where its footage plays in the reel (core/reel/source-map.ts); a drag
// is turned back into video seconds by the part's speed. The track editors do the moving, trimming and toggles.
import type { ReelPart } from '../../../core/reel/reel.js';
import { reelSpans, type ReelSpan } from '../../../core/reel/source-map.js';
import type { VideoClip, VideoTrack } from '../../../core/edit/video-tracks.js';
import type { SoundClip, SoundTrack } from '../../../core/edit/sound-tracks.js';
import { h } from '../../lib/dom.js';
import { waveStrip } from './wave-strip.js';
import { icon } from '../../icons/icons.js';
import type { SoundPick } from './sound-rows.js';

export interface TrackLanesHost {
  parts(): ReelPart[];
  video(): { clips: VideoClip[]; tracks: VideoTrack[]; pick: number | null };
  sound(): { clips: SoundClip[]; tracks: SoundTrack[]; detached: boolean; linkedMute: boolean; pick: SoundPick };
  /** The opened video's file (its own sound's waveform). */
  videoPath(): string;
  /** Video seconds of Reframe's keyframes (every property). */
  keys(): number[];
  selectVideo(id: number): void;
  /** `dRow`: rows up (+) or down (−): another layer, higher = on top. */
  moveVideo(id: number, dt: number, dRow: number, done: boolean): void;
  trimVideo(id: number, edge: 'start' | 'end', dt: number, done: boolean): void;
  toggleVideo(track: number, what: 'hidden' | 'locked'): void;
  selectSound(pick: SoundPick): void;
  moveSound(id: number, dt: number, done: boolean): void;
  trimSound(id: number, edge: 'start' | 'end', dt: number, done: boolean): void;
  toggleSound(track: number, what: 'mute' | 'solo'): void;
  /** A keyframe was clicked: show the picture there (video seconds). */
  seekVideo(t: number): void;
  addKey(): void;
}

export interface Lane { tag: HTMLElement; track: HTMLElement; cls: string }
type Drag = (dt: number, done: boolean, dRow: number) => void;

export class TrackLanes {
  constructor(private readonly host: TrackLanesHost) {}

  /** The rows for one drawing at `pps` pixels per reel second. */
  lanes(pps: number): Lane[] {
    const parts = this.host.parts(), v = this.host.video(), s = this.host.sound();
    const px = (x: number) => `${x * pps}px`;
    // One block per place the clip shows; trimming ends only on its first and last place.
    // `wave`: the sound's waveform for one place.
    const blocks = (spans: ReelSpan[], label: Array<Element | string>, on: boolean, cls: string, select: () => void, move: Drag | null, trim: ((edge: 'start' | 'end') => Drag) | null,
      wave?: (sp: ReelSpan) => HTMLCanvasElement | null) =>
      spans.map((sp, i) => h('div', {
        class: `rt-item ${cls}` + (on ? ' on' : ''), style: { left: px(sp.at), width: px(sp.len) },
        onMousedown: (e: MouseEvent) => { select(); if (move) drag(e, pps, sp.speed, move); else e.stopPropagation(); },
      }, wave?.(sp) ?? null, h('span', { class: 'rt-label' }, ...label),
      on && trim && i === 0 ? h('span', { class: 'rt-handle start', onMousedown: (e: MouseEvent) => drag(e, pps, sp.speed, trim('start')) }) : null,
      on && trim && i === spans.length - 1 ? h('span', { class: 'rt-handle end', onMousedown: (e: MouseEvent) => drag(e, pps, sp.speed, trim('end')) }) : null));
    const tagBtn = (text: Element | string, pressed: boolean, label: string, run: () => void) =>
      h('button', { class: 'rt-tagbtn', 'aria-pressed': String(pressed), 'aria-label': label, title: label, onMousedown: (e: MouseEvent) => e.stopPropagation(), onClick: run }, text);
    const out: Lane[] = [];
    for (let t = v.tracks.length - 1; t >= 1; t--) {
      const tr = v.tracks[t];
      if (!v.clips.some((c) => c.track === t)) continue;
      out.push({
        cls: 'rt-vlane' + (tr.hidden ? ' off' : ''),
        tag: h('span', { class: 'rt-lanetag' }, `V${t + 1}`,
          tagBtn(icon(tr.hidden ? 'eyeOff' : 'eye', 11), !tr.hidden, tr.hidden ? `Show V${t + 1}` : `Hide V${t + 1}`, () => this.host.toggleVideo(t, 'hidden')),
          tagBtn(icon(tr.locked ? 'lock' : 'unlock', 11), tr.locked, tr.locked ? `Unlock V${t + 1}` : `Lock V${t + 1}`, () => this.host.toggleVideo(t, 'locked'))),
        track: h('div', { class: 'rt-track' }, v.clips.filter((c) => c.track === t).flatMap((c) => blocks(
          reelSpans(parts, c.start, c.start + c.length), c.text ? [icon('typeT', 12), c.text.text] : [icon(c.image ? 'image' : 'video', 12), c.path.split(/[\\/]/).pop() ?? ''], v.pick === c.id, 'vclip',
          () => this.host.selectVideo(c.id), tr.locked ? null : (dt, done, dRow) => this.host.moveVideo(c.id, dt, dRow, done),
          tr.locked ? null : (edge) => (dt, done) => this.host.trimVideo(c.id, edge, dt, done)))),
      });
    }
    s.tracks.forEach((tr, t) => {
      const own = t === 0 && !s.detached && !s.linkedMute
        ? parts.flatMap((p) => (p.src ? [] : reelSpans(parts, p.start, p.end).filter((sp) => sp.part === parts.indexOf(p))))
        : [];
      if (!own.length && !s.clips.some((c) => c.track === t)) return;
      out.push({
        cls: 'rt-alane',
        tag: h('span', { class: 'rt-lanetag' }, `A${t + 1}`,
          tagBtn('M', tr.mute, tr.mute ? `Unmute A${t + 1}` : `Mute A${t + 1}`, () => this.host.toggleSound(t, 'mute')),
          tagBtn('S', tr.solo, `Solo A${t + 1}`, () => this.host.toggleSound(t, 'solo'))),
        track: h('div', { class: 'rt-track' },
          blocks(own, ['Video sound'], s.pick === 'orig', 'aclip own', () => this.host.selectSound('orig'), null, null,
            (sp) => waveStrip(this.host.videoPath(), sp.src, sp.len * sp.speed, 100, sp.len * pps, 'rt-wave')),
          s.clips.filter((c) => c.track === t).flatMap((c) => blocks(
            reelSpans(parts, c.start, c.start + c.length), [icon('audio', 12), c.orig ? 'Video sound' : c.name], s.pick === c.id, 'aclip',
            () => this.host.selectSound(c.id), (dt, done) => this.host.moveSound(c.id, dt, done), (edge) => (dt, done) => this.host.trimSound(c.id, edge, dt, done),
            // The clip's file seconds at this place: from its offset, at its own speed.
            (sp) => waveStrip(c.path, c.offset + (sp.src - c.start) * (c.speed ?? 1), sp.len * sp.speed * (c.speed ?? 1), c.volume, sp.len * pps, 'rt-wave')))),
      });
    });
    if (!this.host.keys().length) return out;
    out.push({
      cls: 'rt-klane',
      tag: h('span', { class: 'rt-lanetag' }, '◆', tagBtn('◆+', false, 'Add a Reframe keyframe at the playhead', () => this.host.addKey())),
      track: h('div', { class: 'rt-track' }, this.host.keys().flatMap((k) => reelSpans(parts, k, k + 1e-3).map((sp) =>
        h('button', { class: 'rt-key', style: { left: px(sp.at) }, title: 'Reframe keyframe', 'aria-label': 'Reframe keyframe',
          onMousedown: (e: MouseEvent) => { e.stopPropagation(); this.host.seekVideo(k); } }, '◆')))),
    });
    return out;
  }
}

/** One row and its gap, in pixels (a drag this far up or down goes one row). */
const ROW_PX = 30;

/**
 * A drag along a row in reel seconds, given to `run` in video seconds (× the part's speed), and how many rows up or
 * down it went (layers change place); a click only selects.
 */
function drag(e: MouseEvent, pps: number, speed: number, run: Drag): void {
  if (e.button !== 0) return;
  e.stopPropagation();
  e.preventDefault();
  const x0 = e.clientX, y0 = e.clientY;
  let dt = 0, dRow = 0, moved = false;
  const move = (m: MouseEvent) => {
    if (!moved && Math.abs(m.clientX - x0) < 3 && Math.abs(m.clientY - y0) < 12) return;
    moved = true;
    dt = ((m.clientX - x0) / pps) * speed;
    dRow = Math.round((y0 - m.clientY) / ROW_PX);
    run(dt, false, dRow);
  };
  const up = () => {
    window.removeEventListener('mousemove', move);
    window.removeEventListener('mouseup', up);
    if (moved) run(dt, true, dRow);
  };
  window.addEventListener('mousemove', move);
  window.addEventListener('mouseup', up);
}
