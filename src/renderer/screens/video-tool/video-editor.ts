// The Video tool's video tracks: holds the clips and the tracks, answers the track
// rows, the preview layer and the panel, and gives the export what to lay over. In the sequence V1 is a track
// like the others: the opened video is its first clip and moves, trims and changes track like any clip.
import { ClipTools, type ClipToolOps } from './clip-tools.js';
import { fileSpan } from '../../../core/edit/clip-speed.js';
import { light } from '../../lib/perf.js';
import {
  MAX_VTRACKS, newTextClip, newVideoTrack, overlayList, PHOTO_MAX, PHOTO_SECONDS, startVideoTracks, TEXT_SECONDS, vIsFree, vPlaceTrack,
  type VideoClip, type VideoTrack,
} from '../../../core/edit/video-tracks.js';
import { newLink } from '../../../core/edit/sequence.js';
import { freeSpan, movedClip, trimmedClip } from '../../../core/edit/sound-tracks.js';
import { kindOf } from '../../../shared/media-types.js';
import type { VideoMarks } from '../../../shared/types.js';
import type { ReelText } from '../../../core/reel/reel-items.js';
import type { SeqClock } from './seq-clock.js';
import { api } from '../../api.js';
import { confirmDialog, toast } from '../../components/modal.js';
import { h } from '../../lib/dom.js';
import { OverlayView } from './overlay-view.js';
import type { Preview } from './preview.js';
import { timelineThumbs } from './thumbs.js';
import { videoSection } from './video-panel.js';
import { trackButtons, VideoRows } from './video-rows.js';

export interface VideoState { clips: VideoClip[]; tracks: VideoTrack[] }

export interface VideoHost {
  /** Right-click on a video clip. */
  clipMenu?(id: number, e: MouseEvent): void;
  duration(): number;
  fps(): number;
  playhead(): number;
  tc(t: number): string;
  changed(opts?: { aside?: boolean; record?: boolean }): void;
  redraw(): void;
  /** A clip was selected: the tool clears the other selections and redraws. */
  picked(): void;
  /** Track select: clip `id` and every clip after it selected (`all`: on every track). */
  trackPick?(id: number, all: boolean): void;
  /** The sound of an inserted video goes on a free sound track, linked to its picture (`link`). */
  /** `onV1`: the clip is on V1, so its sound goes to A1 when that is free there. */
  addSound(path: string, start: number, length: number, fileDur: number, link: number, onV1?: boolean): boolean;
  /** Reframe mode (the only one with keyframes). */
  reframe(): boolean;
  /** Shift with Razor or Track select: every track, video and sound. */
  allTracks(): { razor(t: number): void; moveAfter(t: number, dt: number, done: boolean): void };
  /** Snapping: the playhead, In / Out, the parts' and every other clip's ends (not clip `except`'s). */
  snapPoints(except: number): number[];
  /** Add text: a text clip at the playhead. */
  addText?(): void;
  /** A selected text clip's own settings for the panel. */
  textPanel?(c: VideoClip): HTMLElement[];
}

let nextId = 1;
/** A new video clip id (the sequence's first clip is made by the tool). */
export const newVideoId = (): number => nextId++;
const copy = (s: VideoState): VideoState => ({ clips: s.clips.map((c) => ({ ...c })), tracks: s.tracks.map((t) => ({ ...t })) });
const name = (p: string) => p.split(/[\\/]/).pop() ?? p;

export class VideoEditor {
  private s: VideoState = { clips: [], tracks: startVideoTracks() };
  private primary: number | null = null;
  /**
   * Several clips selected: Ctrl+click adds or takes one away, Shift+click a range, Ctrl+A all. `pick` is the
   * one clicked last (the panel shows it); setting `pick` selects that clip alone.
   */
  private group = new Set<number>();
  get pick(): number | null { return this.primary; }
  set pick(id: number | null) { this.primary = id; this.group = id === null ? new Set() : new Set([id]); }
  /** Every selected clip (the one clicked last among them). */
  get picks(): ReadonlySet<number> { return this.group; }
  private dragBase: VideoClip[] | null = null;
  readonly rows: VideoRows;
  readonly layers: OverlayView;
  private thumbCache = new Map<string, string[] | null>();

  constructor(private readonly host: VideoHost, private readonly preview: Preview, clock: SeqClock) {
    this.rows = new VideoRows({
      select: (id) => this.select(id),
      selectMore: (id, how) => this.selectMore(id, how),
      move: (id, dt, track, done) => this.move(id, dt, track, done),
      trim: (id, edge, dt, done) => this.trim(id, edge, dt, done),
      toggle: (i, what) => this.toggle(i, what),
      addTrack: () => { if (this.s.tracks.length < MAX_VTRACKS) { this.s.tracks.push(newVideoTrack()); this.host.changed(); } },
      removeTrack: (i) => this.removeTrack(i),
      tools: (id) => this.toolOps(id),
      setPts: (id, pts, done) => this.set(id, { pts }, done),
      snapPoints: (id) => this.host.snapPoints(id),
      menu: (id, e) => this.host.clipMenu?.(id, e),
      trackPick: (id, all) => this.host.trackPick?.(id, all),
    });
    this.layers = new OverlayView(clock, {
      select: (id) => this.select(id),
      place: (id, p, done) => this.set(id, p, done),
    });
    preview.attachLayers(this.layers);
  }

  // ---------- state (Undo, saving) ----------

  state(): VideoState { return copy(this.s); }
  apply(s: VideoState): void {
    this.s = copy(s);
    // The selection stays on the clips still there (Split screen keeps its cameras through Undo).
    const keep = new Set([...this.group].filter((id) => this.s.clips.some((c) => c.id === id)));
    this.group = keep;
    if (this.primary !== null && !keep.has(this.primary)) this.primary = [...keep].pop() ?? null;
  }

  /** The sequence's video clips and tracks, as read from the saved marks by the tool. */
  load(tracks: VideoTrack[], clips: VideoClip[]): void {
    this.s = { tracks, clips };
    this.pick = null;
  }

  /** The clips now (not copied: read only). */
  get clips(): readonly VideoClip[] { return this.s.clips; }
  /** Replaces the clips (the tool keeping linked clips together). */
  setClips(clips: VideoClip[]): void { this.s.clips = clips; }
  isLocked(track: number): boolean { return !!this.s.tracks[track]?.locked; }
  isHidden(track: number): boolean { return !!this.s.tracks[track]?.hidden; }

  saved(): Pick<VideoMarks, 'videoClips' | 'videoTracks'> {
    return {
      videoClips: this.s.clips.map(({ id: _id, name: _n, ...rest }) => rest),
      videoTracks: this.s.tracks.map((t) => ({ ...t })),
    };
  }

  // ---------- export and preview ----------

  overlays(): ReturnType<typeof overlayList> { return overlayList(this.s.clips, this.s.tracks); }
  get mainHidden(): boolean { return !!this.s.tracks[0]?.hidden; }

  syncPreview(): void {
    this.layers.set(this.s.clips, this.s.tracks, this.pick);
  }

  /** Each frame while playing, and when the playhead moves. */
  tick(): void { this.layers.sync(); }

  // ---------- drawing ----------

  renderRows(): void {
    this.rows.render({ clips: this.s.clips, tracks: this.s.tracks, pick: this.pick, picks: this.group, duration: this.host.duration(), fps: this.host.fps(), thumbs: (c) => this.thumbs(c) });
  }

  /**
   * V1's view: plain, thumbnails, or (Reframe only) the keyframe rows; one at a time. Clicking
   * the name V1 goes plain → thumbnails → keyframes → plain (in Trim and Clips: plain ↔ thumbnails).
   */
  private mainView(): 'plain' | 'thumbs' | 'keys' {
    const t = this.s.tracks[0];
    return t.thumbs ? 'thumbs' : t.keys && this.host.reframe() ? 'keys' : 'plain';
  }

  private cycleMain(): void {
    const now = this.mainView();
    const next = now === 'plain' ? 'thumbs' : now === 'thumbs' && this.host.reframe() ? 'keys' : 'plain';
    this.s.tracks[0] = { ...this.s.tracks[0], thumbs: next === 'thumbs', keys: next === 'keys' };
    this.host.changed({ record: false });
  }

  /** The Reframe keyframe rows are shown. */
  get keysOpen(): boolean { return this.mainView() === 'keys'; }

  /** Opens the keyframe rows (when a keyframe is added). */
  openKeys(): void {
    if (!this.keysOpen) this.s.tracks[0] = { ...this.s.tracks[0], thumbs: false, keys: true };
  }

  /** V1's track name in the timeline strip (click to change its view), and its clips. */
  mainLabel(): { label: HTMLElement; lane: HTMLElement; thin: boolean; hidden: boolean } {
    const t = this.s.tracks[0], view = this.mainView();
    const next = view === 'plain' ? 'Show thumbnails' : view === 'thumbs' && this.host.reframe() ? 'Show keyframes' : 'Plain view';
    const label = h('span', {
      class: 'sr-label vr-label', title: next,
      onMousedown: (e: MouseEvent) => { e.stopPropagation(); this.cycleMain(); },
    }, h('b', null, 'V1'), trackButtons(t, 0, (what) => this.toggle(0, what), false),
    view === 'keys' ? h('span', { class: 'vr-view', 'aria-hidden': 'true' }, '◆') : null);
    const lane = this.rows.mainLane({ clips: this.s.clips, tracks: this.s.tracks, pick: this.pick, picks: this.group, duration: this.host.duration(), fps: this.host.fps(), thumbs: (c) => this.thumbs(c) });
    return { label, lane, thin: !t.thumbs, hidden: t.hidden };
  }

  panel(): HTMLElement {
    const sel = this.s.clips.find((c) => c.id === this.pick) ?? null;
    return videoSection(sel, sel ? this.s.tracks[sel.track] : null, (t) => this.host.tc(t), {
      insert: () => void this.insert(),
      addText: this.host.addText ? () => this.host.addText!() : undefined,
      textBody: sel?.text ? this.host.textPanel?.(sel) : undefined,
      set: (id, change, done) => this.set(id, change, done),
      remove: (id) => { this.pick = id; this.deleteSelected(); },
    });
  }

  /** Small pictures along a clip's file (made once per file, in the background). */
  private thumbs(c: VideoClip): string[] | null {
    if (c.text) return null;
    if (c.image) return [api.mediaUrl(c.path)];
    if (!this.thumbCache.has(c.path)) {
      this.thumbCache.set(c.path, null);
      void timelineThumbs(api.mediaUrl(c.path), c.fileDur, light() ? 6 : 12, (all) => { this.thumbCache.set(c.path, all); this.host.redraw(); }, () => false);
    }
    const all = this.thumbCache.get(c.path);
    if (!all) return null;
    // The pictures for the part of the file the clip uses.
    const n = 8;
    return Array.from({ length: n }, (_x, i) => all[Math.min(all.length - 1, Math.floor(((c.offset + ((i + 0.5) / n) * fileSpan(c)) / Math.max(0.01, c.fileDur)) * all.length))] ?? '');
  }

  // ---------- actions ----------

  select(id: number | null): void {
    this.pick = id;
    this.host.picked();
  }

  /**
   * Ctrl+click (`toggle`): the clip is added to the selection, or taken out of it. Shift+click (`range`): every
   * video clip from the one clicked last to this one, by start time (all tracks), is selected.
   */
  selectMore(id: number, how: 'toggle' | 'range'): void {
    const keep = new Set(this.group);
    if (how === 'toggle') {
      if (keep.has(id)) keep.delete(id); else keep.add(id);
    } else {
      const a = this.s.clips.find((c) => c.id === this.primary), b = this.s.clips.find((c) => c.id === id);
      if (!b) return;
      const lo = Math.min(a?.start ?? b.start, b.start), hi = Math.max(a?.start ?? b.start, b.start);
      for (const c of this.s.clips) if (c.start >= lo - 1e-6 && c.start <= hi + 1e-6) keep.add(c.id);
    }
    this.primary = keep.has(id) ? id : [...keep].pop() ?? null;
    this.group = keep;
    this.host.picked();
  }

  /**
   * Clips `ids` selected (Track select), `pick` the one clicked (null: the sound side was clicked). No redraw:
   * the caller draws.
   */
  showSelected(ids: readonly number[], pick: number | null): void {
    this.group = new Set(ids);
    this.primary = pick;
  }

  /** These clips taken out of the selection. */
  deselect(ids: readonly number[]): void {
    for (const id of ids) this.group.delete(id);
    if (this.primary !== null && !this.group.has(this.primary)) this.primary = [...this.group].pop() ?? null;
    this.host.picked();
  }

  /** Ctrl+A: every video clip. */
  selectAll(): void {
    if (!this.s.clips.length) return;
    this.primary = this.s.clips[0].id;
    this.group = new Set(this.s.clips.map((c) => c.id));
    this.host.picked();
  }

  private locked(c: VideoClip | undefined): boolean {
    return !c || !!this.s.tracks[c.track]?.locked;
  }

  /** Delete: the selected clips are taken out; their linked sound is taken out by the caller. */
  deleteSelected(): boolean {
    const sel = this.s.clips.filter((x) => this.group.has(x.id));
    if (!sel.length) return false;
    const locked = sel.find((c) => this.locked(c));
    if (locked) { toast(`V${locked.track + 1} is locked.`, 1800); return true; }
    this.s.clips = this.s.clips.filter((x) => !this.group.has(x.id));
    this.pick = null;
    this.host.changed();
    return true;
  }

  /** The clips linked to these sounds' links, taken out with them; false when one is on a locked track. */
  removeLinked(links: ReadonlySet<number>): boolean {
    const gone = this.s.clips.filter((c) => c.link !== undefined && links.has(c.link));
    const locked = gone.find((c) => this.locked(c));
    if (locked) { toast(`V${locked.track + 1} is locked.`, 1800); return false; }
    this.s.clips = this.s.clips.filter((c) => !gone.includes(c));
    if (gone.some((c) => c.id === this.pick)) this.pick = null;
    return true;
  }

  /** The links of the selected clips. */
  pickedLinks(): Set<number> {
    return new Set(this.s.clips.filter((c) => this.group.has(c.id) && c.link !== undefined).map((c) => c.link!));
  }

  /** A change to clip `id` (`done`: an Undo step; else while dragging). */
  set(id: number, change: Partial<VideoClip>, done: boolean): void {
    if (this.locked(this.s.clips.find((x) => x.id === id))) return;
    // A field set to undefined (a turn put back) is taken off.
    this.s.clips = this.s.clips.map((c) => (c.id === id ? Object.fromEntries(Object.entries({ ...c, ...change }).filter(([, v]) => v !== undefined)) as unknown as VideoClip : c));
    if (done) this.host.changed();
    else { this.layers.set(this.s.clips, this.s.tracks, this.pick); this.host.changed({ aside: false, record: false }); }
  }

  toggle(i: number, what: 'hidden' | 'locked' | 'thumbs'): void {
    this.s.tracks[i] = { ...this.s.tracks[i], [what]: !this.s.tracks[i][what] };
    this.host.changed({ record: what !== 'thumbs' });
  }

  /** Removes an empty track — only after the user says yes; Undo brings it back. */
  private async removeTrack(i: number): Promise<void> {
    if (i < 1 || this.s.tracks.length <= 2 || this.s.clips.some((c) => c.track === i)) return;
    if (!(await confirmDialog(`Remove track V${i + 1}?`, 'The tracks above it move down.', 'Remove track'))) return;
    if (this.s.clips.some((c) => c.track === i)) return;
    this.s.tracks.splice(i, 1);
    this.s.clips = this.s.clips.map((c) => (c.track > i ? { ...c, track: c.track - 1 } : c));
    this.host.changed();
  }

  move(id: number, dt: number, track: number, done: boolean): void {
    if (this.group.size > 1 && this.group.has(id)) { this.moveGroup(dt, done); return; }
    this.dragBase ??= this.s.clips.map((x) => ({ ...x }));
    const base = this.dragBase.find((x) => x.id === id);
    if (!base) return;
    // Dropped above the top track: a new track on top (layer order) — only when another layer is up there.
    const top = this.s.tracks.length - 1;
    if (done && track > top && this.s.tracks.length < MAX_VTRACKS && this.dragBase.some((x) => x.id !== id && x.track === top)) this.s.tracks.push(newVideoTrack());
    const to = Math.max(0, Math.min(track, this.s.tracks.length - 1));
    const moved = movedClip(base, dt, this.s.tracks[to].locked ? base.track : to, this.host.duration());
    if (!done) { this.s.clips = this.dragBase.map((x) => (x.id === id ? moved : x)); this.host.redraw(); return; }
    let next: VideoClip[] | null = vIsFree(this.dragBase, moved.track, moved.start, moved.start + moved.length, id) ? this.dragBase.map((x) => (x.id === id ? moved : x)) : null;
    // Onto a taken place on another track: the layers swap tracks when the others fit where this one was.
    if (!next && moved.track !== base.track) {
      const others = this.dragBase.filter((x) => x.id !== id && x.track === moved.track && x.start < moved.start + moved.length && moved.start < x.start + x.length);
      const rest = this.dragBase.filter((x) => x.id !== id && !others.includes(x));
      const fits = others.every((o) => vIsFree(rest, base.track, o.start, o.start + o.length) && !this.s.tracks[base.track].locked);
      if (fits) next = this.dragBase.map((x) => (x.id === id ? moved : others.includes(x) ? { ...x, track: base.track } : x));
    }
    this.s.clips = next ?? this.dragBase;
    this.dragBase = null;
    if (!next) toast(`That place on V${moved.track + 1} is taken.`, 2000);
    this.host.changed();
  }

  /**
   * Several selected clips dragged together: in time only, each keeping its track and its distance to the
   * others. A place that is taken by a clip not selected (or a locked track) puts them back where they were.
   */
  private moveGroup(dt: number, done: boolean): void {
    const base = this.dragBase ??= this.s.clips.map((x) => ({ ...x }));
    const sel = base.filter((x) => this.group.has(x.id));
    const first = Math.min(...sel.map((c) => c.start));
    const d = Math.max(-first, dt);
    const moved = base.map((x) => (this.group.has(x.id) ? { ...x, start: x.start + d } : x));
    if (!done) { this.s.clips = moved; this.host.redraw(); return; }
    this.dragBase = null;
    const rest = base.filter((x) => !this.group.has(x.id));
    const fits = sel.every((c) => !this.s.tracks[c.track]?.locked && vIsFree(rest, c.track, c.start + d, c.start + d + c.length));
    this.s.clips = fits ? moved : base;
    if (!fits) toast('Those places are taken: the clips stay where they were.', 2200);
    this.host.changed();
  }

  /** A drag counted from where it began: `dt` seconds and `dRow` tracks up (+) or down (−) (Reel's layer rows). */
  moveBy(id: number, dt: number, dRow: number, done: boolean): void {
    this.dragBase ??= this.s.clips.map((x) => ({ ...x }));
    const base = this.dragBase.find((x) => x.id === id);
    if (!base) return;
    this.move(id, dt, base.track + dRow, done);
    // Reel shows layers, not tracks: empty upper tracks left behind are taken out.
    if (done && this.compact()) this.host.changed();
  }

  /** Takes out empty upper tracks (V2 always stays); true when one was taken out. */
  private compact(): boolean {
    let removed = false;
    for (let i = this.s.tracks.length - 1; i >= 1 && this.s.tracks.length > 2; i--) {
      if (this.s.clips.some((c) => c.track === i)) continue;
      this.s.tracks.splice(i, 1);
      this.s.clips = this.s.clips.map((c) => (c.track > i ? { ...c, track: c.track - 1 } : c));
      removed = true;
    }
    return removed;
  }

  /** The timeline tools on every video track (V1 too in the sequence). */
  readonly tools = new ClipTools<VideoClip>({
    get: () => this.s.clips, set: (c) => { this.s.clips = c; }, newId: () => nextId++,
    changed: () => this.host.changed(), redraw: () => this.host.redraw(), locked: (t) => !!this.s.tracks[t]?.locked,
  });

  private toolOps(id: number): ClipToolOps {
    const start = () => this.s.clips.find((c) => c.id === id)?.start ?? 0;
    return {
      split: (t, all) => (all ? this.host.allTracks().razor(t) : this.tools.split(id, t)),
      slip: (dt, done) => this.tools.slip(id, dt, done),
      ripple: (edge, dt, done) => this.tools.ripple(id, edge, dt, done),
      forward: (dt, all, done) => (all ? this.host.allTracks().moveAfter(start(), dt, done) : this.tools.moveFrom(id, dt, done)),
    };
  }

  trim(id: number, edge: 'start' | 'end', dt: number, done: boolean): void {
    this.dragBase ??= this.s.clips.map((x) => ({ ...x }));
    const base = this.dragBase.find((x) => x.id === id);
    if (!base) return;
    const out = trimmedClip(base, edge, dt, this.host.duration(), freeSpan(this.dragBase, base));
    this.s.clips = this.dragBase.map((x) => (x.id === id ? out : x));
    if (done) { this.dragBase = null; this.host.changed(); } else this.host.redraw();
  }

  /**
   * A text clip laid without an Undo step of its own (the parts' texts, recorded by the caller): on track `prefer`
   * when it is free there, else the lowest free upper track (a new one when all are taken); null when there is no room.
   */
  placeText(text: ReelText, start: number, length: number, x: number, y: number, prefer?: number, part?: VideoClip['part']): VideoClip | null {
    const end = start + length, free = (i: number) => i >= 1 && i < this.s.tracks.length && !this.s.tracks[i].locked && vIsFree(this.s.clips, i, start, end);
    let track = prefer !== undefined && free(prefer) ? prefer : -1;
    for (let i = 1; track < 0 && i < this.s.tracks.length; i++) if (free(i)) track = i;
    if (track < 0 && this.s.tracks.length < MAX_VTRACKS) { this.s.tracks.push(newVideoTrack()); track = this.s.tracks.length - 1; }
    if (track < 0) return null;
    const clip: VideoClip = { ...newTextClip(nextId++, text, start, track, x, y), length, ...(part ? { part } : {}) };
    this.s.clips = [...this.s.clips, clip];
    return clip;
  }

  /** A free upper track for [start, end) other than for clip `except`; -1 when none. */
  freeTrack(start: number, end: number, except: number, prefer: number): number {
    const free = (i: number) => i >= 1 && i < this.s.tracks.length && !this.s.tracks[i].locked && vIsFree(this.s.clips, i, start, end, except);
    if (free(prefer)) return prefer;
    for (let i = 1; i < this.s.tracks.length; i++) if (free(i)) return i;
    return -1;
  }

  /**
   * A text clip: at `at`, on the selected clip's
   * track when that is an upper one and free there, else the lowest free upper track (a new one when all are taken).
   * It can then be dragged to any track, V1 too; a higher track is on top. Its id, or 0 when there is no room.
   */
  addText(text: ReelText, at: number, x = 50, y = 50): number {
    const start = Math.max(0, at), end = start + TEXT_SECONDS;
    const sel = this.s.clips.find((c) => c.id === this.pick);
    const usable = (i: number) => i >= 1 && !this.s.tracks[i].locked;
    let track = sel && usable(sel.track) && vIsFree(this.s.clips, sel.track, start, end) ? sel.track : -1;
    for (let i = 1; track < 0 && i < this.s.tracks.length; i++) if (usable(i) && vIsFree(this.s.clips, i, start, end)) track = i;
    if (track < 0 && this.s.tracks.length < MAX_VTRACKS) { this.s.tracks.push(newVideoTrack()); track = this.s.tracks.length - 1; }
    if (track < 0) { toast(`All ${MAX_VTRACKS} video tracks are taken here.`, 2400); return 0; }
    const clip = newTextClip(nextId++, text, start, track, x, y);
    this.s.clips = [...this.s.clips, clip];
    this.pick = clip.id;
    this.host.changed();
    return clip.id;
  }

  /**
   * Insert video or photo…: at the playhead on the selected clip's track or the next free one (also Reel's Add clips ›
   * As a layer); a video's sound goes on a sound track, linked to it. The sequence grows to fit it.
   */
  async insert(file?: string, at?: number, wantTrack?: number): Promise<number> {
    // A file from the Project panel at a time and track, or one chosen now at the playhead.
    const path = file ?? await api.pickLayerFile();
    if (!path) return 0;
    const image = kindOf(name(path)) === 'image';
    const probe = image ? null : await api.probeFull(path).catch(() => null);
    const dur = image ? PHOTO_MAX : probe?.durationSec ?? 0;
    if (!dur) { toast('This file cannot be read here. Install FFmpeg for more formats.', 3200); return 0; }
    const start = Math.max(0, at ?? this.host.playhead());
    const length = image ? PHOTO_SECONDS : dur;
    const want = Math.max(0, Math.min(this.s.tracks.length - 1, wantTrack ?? this.s.clips.find((c) => c.id === this.pick)?.track ?? 1));
    let track = vPlaceTrack(this.s.clips, this.s.tracks.length, want, start, start + length, (i) => !this.s.tracks[i].locked);
    if (track < 0 && this.s.tracks.length < MAX_VTRACKS) { this.s.tracks.push(newVideoTrack()); track = this.s.tracks.length - 1; }
    if (track < 0) { toast(`All ${MAX_VTRACKS} video tracks are taken here.`, 2400); return 0; }
    const link = probe?.hasAudio ? newLink() : undefined;
    const clip: VideoClip = {
      id: nextId++, path, name: name(path), image, start, offset: 0, length, track, fileDur: dur,
      x: 50, y: 50, size: 100, opacity: 100, fadeIn: 0, fadeOut: 0, ...(link ? { link } : {}),
    };
    this.s.clips = [...this.s.clips, clip];
    if (link && !this.host.addSound(path, start, length, dur, link, track === 0)) { delete clip.link; toast('Its sound was not added: all sound tracks are taken here.', 2600); }
    this.pick = clip.id;
    this.host.changed();
    return length;
  }
}
