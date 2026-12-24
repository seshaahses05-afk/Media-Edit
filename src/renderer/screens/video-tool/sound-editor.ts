// The Video tool's sound tracks: holds the clips and tracks, answers the track rows
// (their right-click menus: no Sound panel), and gives the preview and the exports what to play. In the sequence
// the video's own sound
// is a clip on A1 like the others, linked to its picture (they move together until unlinked).
import { ClipTools, type ClipToolOps } from './clip-tools.js';
import {
  freeSpan, isFree, mixList, movedClip, newTrack, placeTrack, startTracks, trackGain, trimmedClip,
  MAX_TRACKS, type SoundClip, type SoundTrack,
} from '../../../core/edit/sound-tracks.js';
import type { SoundFix } from '../../../core/audio/sound-fix.js';
import type { VideoMarks } from '../../../shared/types.js';
import type { SeqClock } from './seq-clock.js';
import { confirmDialog, toast } from '../../components/modal.js';
import { SoundRows, type SoundPick } from './sound-rows.js';
import { newSoundId, SoundPreview } from './sound-track.js';

export interface SoundState { clips: SoundClip[]; tracks: SoundTrack[]; detached: boolean }

export interface SoundHost {
  duration(): number;
  fps(): number;
  /** Playhead, snapped to a frame. */
  playhead(): number;
  tc(t: number): string;
  /** Saves and redraws (`aside: false` while a slider moves). */
  changed(opts?: { aside?: boolean; record?: boolean }): void;
  /** Redraws the timeline only (while dragging). */
  redraw(): void;
  /** Something on the sound rows was selected: the tool clears its keyframe selection and redraws. */
  picked(): void;
  /** Track select: clip `id` and every clip after it selected (`all`: on every track). */
  trackPick?(id: number, all: boolean): void;
  /** Shift with Razor or Track select: every track, video and sound. */
  allTracks(): { razor(t: number): void; moveAfter(t: number, dt: number, done: boolean): void };
  /** Snapping: the playhead, In / Out, the parts' and every other clip's ends (not clip `except`'s). */
  snapPoints(except: number): number[];
  /** Edit audio: clip `id`'s sound in the Audio tool; Clean voice right here. */
  editAudio(id: number): void;
  cleanVoice(id: number): void;
  /** Right-click on a sound clip. */
  clipMenu?(id: number, e: MouseEvent): void;
  /** Right-click on a track's name. */
  trackMenu?(track: number, e: MouseEvent): void;
}

const copy = (s: SoundState): SoundState => ({ clips: s.clips.map((c) => ({ ...c })), tracks: s.tracks.map((t) => ({ ...t })), detached: s.detached });

export class SoundEditor {
  private s: SoundState = { clips: [], tracks: startTracks(), detached: true };
  private picked: SoundPick = null;
  /** Clips shown selected with the pick (Track select); cleared whenever the pick changes. */
  private marks = new Set<number>();
  get pick(): SoundPick { return this.picked; }
  set pick(p: SoundPick) { this.picked = p; this.marks = new Set(); }
  /** Every selected sound clip (the pick and those shown with it). */
  get picks(): ReadonlySet<number> { return new Set([...this.marks, ...(typeof this.picked === 'number' ? [this.picked] : [])]); }
  private selTrack = 1;
  private dragBase: SoundClip[] | null = null;
  readonly rows: SoundRows;
  private preview: SoundPreview;

  constructor(private readonly host: SoundHost, clock: SeqClock) {
    this.preview = new SoundPreview(clock);
    this.rows = new SoundRows({
      select: (pick) => this.select(pick),
      selectTrack: (i) => { this.selTrack = i; this.host.redraw(); },
      move: (id, dt, track, done) => this.move(id, dt, track, done),
      trim: (id, edge, dt, done) => this.trim(id, edge, dt, done),
      toggle: (i, what) => this.toggleTrack(i, what),
      toggleWave: (i) => { if (this.s.tracks[i]) { this.s.tracks[i] = { ...this.s.tracks[i], wave: !this.s.tracks[i].wave }; this.host.changed(); } },
      addTrack: () => { if (this.s.tracks.length < MAX_TRACKS) { this.s.tracks.push(newTrack()); this.selTrack = this.s.tracks.length - 1; this.host.changed(); } },
      removeTrack: (i) => this.removeTrack(i),
      tools: (id) => this.toolOps(id),
      snapPoints: (id) => this.host.snapPoints(id),
      menu: (id, e) => this.host.clipMenu?.(id, e),
      trackMenu: (i, e) => this.host.trackMenu?.(i, e),
      trackPick: (id, all) => this.host.trackPick?.(id, all),
      setPts: (id, pts, done) => {
        this.s.clips = this.s.clips.map((x) => (x.id === id ? { ...x, pts } : x));
        if (done) this.host.changed(); else this.host.redraw();
      },
    });
  }

  /** The timeline tools on the sound tracks. */
  readonly tools = new ClipTools<SoundClip>({
    get: () => this.s.clips, set: (c) => { this.s.clips = c; }, newId: () => newSoundId(),
    changed: () => this.host.changed(), redraw: () => this.host.redraw(), locked: () => false,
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

  // ---------- state (Undo, saving) ----------

  state(): SoundState { return copy(this.s); }
  apply(s: SoundState): void { this.s = copy(s); this.pick = null; this.selTrack = Math.min(this.selTrack, this.s.tracks.length - 1); }

  /** The sequence's sound clips and tracks, as read from the saved marks by the tool. */
  load(tracks: SoundTrack[], clips: SoundClip[]): void {
    this.s = { tracks, detached: true, clips };
    this.pick = null;
    this.selTrack = 1;
  }

  /** The clips now (not copied: read only). */
  get clips(): readonly SoundClip[] { return this.s.clips; }
  /** Replaces the clips (the tool keeping linked clips together). */
  setClips(clips: SoundClip[]): void { this.s.clips = clips; }

  saved(): Pick<VideoMarks, 'sounds' | 'soundTracks' | 'detached'> {
    return {
      sounds: this.s.clips.map(({ path, start, offset, length, volume, track, fileDur, orig, pts, link, fix, speed, keepPitch }) => ({ path, start, offset, length, volume, track, fileDur, ...(orig ? { orig } : {}), ...(pts?.length ? { pts } : {}), ...(link !== undefined ? { link } : {}), ...(fix ? { fix } : {}), ...(speed ? { speed } : {}), ...(keepPitch === false ? { keepPitch } : {}) })),
      soundTracks: this.s.tracks.map((t) => ({ ...t })),
      detached: true,
    };
  }

  // ---------- what is heard ----------

  /** The clips an export mixes (path, times, volume 1 = 100 %). */
  mix(): ReturnType<typeof mixList> { return mixList(this.s.clips, this.s.tracks); }

  /** The preview: every clip plays on the sequence's clock (the video's own sound too). */
  syncPreview(): void {
    // Pen points are heard too, scaled by the track's volume like the clip's own.
    this.preview.set(this.s.clips
      .map((c) => { const g = trackGain(this.s.tracks, c.track); return { ...c, volume: c.volume * g, ...(c.pts?.length ? { pts: c.pts.map((p) => ({ t: p.t, v: p.v * g })) } : {}) }; })
      .filter((c) => c.volume > 0 || !!c.pts?.length));
  }

  stop(): void { this.preview.stop(); }

  // ---------- drawing ----------

  renderRows(): void {
    this.rows.render({
      clips: this.s.clips, tracks: this.s.tracks, detached: true, linkedMute: false,
      pick: this.pick, picks: this.marks, selTrack: this.selTrack, duration: this.host.duration(), fps: this.host.fps(),
    });
  }

  /** Track `i`'s volume (%), for Track volume…. */
  trackVolume(i: number): number { return this.s.tracks[i]?.volume ?? 100; }

  /** Track `i`'s volume set (%); one Undo step. */
  setTrackVolume(i: number, v: number): void {
    if (!this.s.tracks[i]) return;
    this.s.tracks[i] = { ...this.s.tracks[i], volume: Math.max(0, Math.min(200, Math.round(v))) };
    this.host.changed();
  }

  // ---------- actions ----------

  /**
   * Clip `id` now plays its sound fixed in the Audio tool, or (fix null) its file as it is again; one Undo
   * step. The length never changes, so its place and trim stay.
   */
  setFix(id: number, path: string, fix: SoundFix | null): void {
    this.s.clips = this.s.clips.map((x) => {
      if (x.id !== id) return x;
      const { fix: _f, ...rest } = x;
      return { ...rest, path, ...(fix ? { fix } : {}) };
    });
    this.host.changed();
  }

  /** Mute or solo a track (the rows' M and S; also the editor's timeline). */
  toggleTrack(i: number, what: 'mute' | 'solo'): void {
    if (!this.s.tracks[i]) return;
    this.s.tracks[i] = { ...this.s.tracks[i], [what]: !this.s.tracks[i][what] };
    this.host.changed();
  }

  select(pick: SoundPick): void {
    this.pick = pick;
    const c = typeof pick === 'number' ? this.s.clips.find((x) => x.id === pick) : null;
    if (c) this.selTrack = c.track;
    else if (pick === 'orig') this.selTrack = 0;
    this.host.picked();
  }

  /**
   * Clips `ids` shown selected (Track select), `pick` the one clicked (null: the picture side was clicked). No
   * redraw: the caller draws.
   */
  showSelected(ids: readonly number[], pick: number | null): void {
    this.picked = pick;
    this.marks = new Set(ids);
    const c = this.s.clips.find((x) => x.id === pick);
    if (c) this.selTrack = c.track;
  }

  /** Delete: the selected clips are taken out (their pictures stay). True when something was picked. */
  deleteSelected(record = true): boolean {
    // Every sound shown selected (a clicked one, or a box / Track select's) goes.
    const gone = this.picks;
    if (this.pick === null && !gone.size) return false;
    this.s.clips = this.s.clips.filter((x) => x.id !== this.pick && !gone.has(x.id));
    this.pick = null;
    if (record) this.host.changed();
    return true;
  }

  /** The sounds linked to these pictures' links, taken out with them. */
  removeLinked(links: ReadonlySet<number>): void {
    this.s.clips = this.s.clips.filter((c) => c.link === undefined || !links.has(c.link));
    if (this.pick !== null && !this.s.clips.some((c) => c.id === this.pick)) this.pick = null;
  }

  /** The links of the selected sounds. */
  pickedLinks(): Set<number> {
    const gone = this.picks;
    return new Set(this.s.clips.filter((c) => (c.id === this.pick || gone.has(c.id)) && c.link !== undefined).map((c) => c.link!));
  }

  move(id: number, dt: number, track: number, done: boolean): void {
    this.dragBase ??= this.s.clips.map((x) => ({ ...x }));
    const base = this.dragBase.find((x) => x.id === id);
    if (!base) return;
    const moved = movedClip(base, dt, Math.min(track, this.s.tracks.length - 1), this.host.duration());
    if (!done) { this.s.clips = this.dragBase.map((x) => (x.id === id ? moved : x)); this.host.redraw(); return; }
    const ok = isFree(this.dragBase, moved.track, moved.start, moved.start + moved.length, false, id);
    this.s.clips = ok ? this.dragBase.map((x) => (x.id === id ? moved : x)) : this.dragBase;
    this.dragBase = null;
    if (ok) this.selTrack = moved.track;
    else toast(`That place on A${moved.track + 1} is taken.`, 2000);
    this.host.changed();
  }

  trim(id: number, edge: 'start' | 'end', dt: number, done: boolean): void {
    this.dragBase ??= this.s.clips.map((x) => ({ ...x }));
    const base = this.dragBase.find((x) => x.id === id);
    if (!base) return;
    const out = trimmedClip(base, edge, dt, this.host.duration(), freeSpan(this.dragBase, base));
    this.s.clips = this.dragBase.map((x) => (x.id === id ? out : x));
    if (done) { this.dragBase = null; this.host.changed(); } else this.host.redraw();
  }

  /** Removes an empty track — only after the user says yes; Undo brings it back. */
  private async removeTrack(i: number): Promise<void> {
    if (i < 1 || this.s.tracks.length <= 2 || this.s.clips.some((c) => c.track === i)) return;
    if (!(await confirmDialog(`Remove track A${i + 1}?`, 'The tracks under it move up.', 'Remove track'))) return;
    if (this.s.clips.some((c) => c.track === i)) return;
    this.s.tracks.splice(i, 1);
    this.s.clips = this.s.clips.map((c) => (c.track > i ? { ...c, track: c.track - 1 } : c));
    this.selTrack = Math.min(this.selTrack, this.s.tracks.length - 1);
    this.host.changed();
  }

  /**
   * The sound of an inserted video: on the first free track from A2 (a new one if needed), linked to its
   * picture (`link`); false when none is free. `want`: the track to try first (a drop from the Project panel).
   */
  addClip(path: string, start: number, length: number, fileDur: number, want = 1, link?: number): boolean {
    let track = placeTrack(this.s.clips, this.s.tracks.length, Math.max(0, Math.min(this.s.tracks.length - 1, want)), start, start + length, false);
    if (track < 0 && this.s.tracks.length < MAX_TRACKS) { this.s.tracks.push(newTrack()); track = this.s.tracks.length - 1; }
    if (track < 0) return false;
    this.s.clips = [...this.s.clips, { id: newSoundId(), path, name: path.split(/[\\/]/).pop() ?? path, start, offset: 0, length, volume: 100, track, fileDur, ...(link !== undefined ? { link } : {}) }];
    return true;
  }

}
