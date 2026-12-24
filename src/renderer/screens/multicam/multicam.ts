// Multicam View: several camera files, opened from any folder (not imported),
// played together on one shared timeline with one play button and one slider.
import { backButton } from '../../components/back-button.js';
import { kindOf } from '../../../shared/media-types.js';
import { saveStill } from '../../lib/still.js';
import type { SyncJob, SyncJobResult } from '../../../core/sync/sync-worker.js';
import { signedSeconds, timecode } from '../../../core/time/timecode.js';
import { api } from '../../api.js';
import { confirmDialog, toast } from '../../components/modal.js';
import { h, fill, isTyping } from '../../lib/dom.js';
import { keysOf, shortcut, withKey } from '../../lib/shortcuts.js';
import { onFfmpegChange } from '../../lib/ffmpeg-state.js';
import { plural } from '../../lib/format.js';
import { syncRange } from '../../lib/range-fill.js';
import { icon, type IconName } from '../../icons/icons.js';
import { Camera, defaultRole, ROLES } from './camera.js';
import { SyncView, ZOOMS } from './sync-view.js';
import { CamSound } from './cam-sound.js';
import type { CamFix } from './camera.js';
import type { EditFor } from '../audio-tool/edit-for.js';

/** Up to 6 cameras. */
const MAX_CAMS = 6;
const PREVIEW_SEC = 5;
/** Drag data type for moving cameras (never files, so the Organizer's file drop ignores it). */
const CAM_DRAG = 'application/x-vo-camera';

type Layout = 'main' | 'grid' | 'row';
type Method = 'audio' | 'time' | 'markers';
type SyncState =
  | { kind: 'none' }
  | { kind: 'audio'; confidence: number }
  | { kind: 'time' }
  | { kind: 'markers' }
  | { kind: 'manual' };

interface Snapshot { offsets: Record<string, number>; markers: Record<string, number | null>; fixes?: Record<string, CamFix | null> }

export interface MulticamHost {
  backToOrganizer(): void;
  /** Video and audio files selected in the Organizer right now. */
  organizerSelection(): string[];
  /** Edit audio: a camera's sound in the Audio tool; Done / Cancel come back here. */
  editAudio(f: EditFor): void;
}

export class Multicam {
  readonly el = h('div', { class: 'screen' });
  private active = false;
  /**
   * The live sound engine, made when Multicam first needs it (QA, 5 Nov 2026: made at the app's start it was always
   * running, and a sound-device hiccup could take the whole window down even while Multicam was never used).
   */
  private audio: AudioContext | null = null;
  private get ctx(): AudioContext { return (this.audio ??= new AudioContext()); }
  private cams: Camera[] = [];
  private nextId = 1;

  // Playback
  private t = 0;
  private playing = false;
  private rate = 1;
  private clock = { t0: 0, wall0: 0 };
  private loopA: number | null = null;
  private loopB: number | null = null;
  private previewEnd: number | null = null;
  private scrubbing = false;

  // Audio
  private solo: string | null = null;
  private master: string | null = null;

  // Sync
  private layout: Layout = 'main';
  private selected: string | null = null;
  private method: Method = 'audio';
  private sync: SyncState = { kind: 'none' };
  private highOnly = false;
  private spikesOn = true;
  private sensitivity = 0.5;
  private zoomIdx = 4;
  private undoStack: Snapshot[] = [];
  private redoStack: Snapshot[] = [];
  private syncing = false;

  private header = h('header', { class: 'mc-header' });
  private stage = h('div', { class: 'stage' });
  private transport = h('div', { class: 'panel-box transport' });
  private syncBox = h('section', { class: 'panel-box', 'aria-label': 'Sync view' });
  private aside = h('aside', { class: 'mc-aside', 'aria-label': 'Sync tools' });
  private tiles = new Map<string, { tc: HTMLElement; meter: HTMLElement[]; gap: HTMLElement; root: HTMLElement }>();
  private timeLabel = h('span', { class: 'mono', style: { fontSize: '13px' } });
  private slider = h('input', { type: 'range', min: '0', max: '1', step: 'any', value: '0' });
  private syncView = new SyncView({
    cams: () => this.cams,
    playhead: () => this.t,
    bounds: () => this.bounds(),
    heard: (c) => this.heard(c),
    selectedId: () => this.selected,
    highOnly: () => this.highOnly,
    spikesOn: () => this.spikesOn,
    sensitivity: () => this.sensitivity,
    zoom: () => ZOOMS[this.zoomIdx],
    select: (c) => { this.selected = c.id; this.renderAll(); },
    setMarker: (c, local) => { this.remember(); c.marker = local; this.renderAll(); },
    slide: (c, offset, commit, before) => this.slide(c, offset, commit, before),
  });
  /** The cameras' sound fixes: Edit audio and Clean voice in the Cameras list. */
  private sound = new CamSound({
    cams: () => this.cams,
    range: () => null,
    remember: () => this.remember(),
    soundChanged: (c) => { void Promise.all([c.loadWave(false), c.loadWave(this.highOnly)]).then(() => this.renderAll()); this.renderAll(); },
    editAudio: (f) => { this.pause(); this.host.editAudio(f); },
  });

  constructor(private readonly host: MulticamHost) {
    const main = h('main', { class: 'mc-main' }, this.stage, this.transport, this.syncBox);
    this.el.append(this.header, h('div', { class: 'body' }, main, this.aside));
    const sliderTime = () => Number(this.slider.value);
    this.slider.addEventListener('input', () => { this.scrubbing = true; this.seek(sliderTime(), false); });
    this.slider.addEventListener('change', () => { this.scrubbing = false; this.seek(sliderTime(), true); });
    document.addEventListener('keydown', (e) => { if (this.active) this.onKey(e); });
    window.addEventListener('resize', () => this.syncView.draw());
    onFfmpegChange(() => { if (this.cams.some((c) => c.waveStatus === 'needs-ffmpeg')) void this.loadWaves(true); });
    this.renderAll();
    requestAnimationFrame(() => this.tick());
  }

  setActive(on: boolean): void {
    this.active = on;
    if (!on && this.playing) this.pause();
    if (on) requestAnimationFrame(() => this.syncView.draw());
  }

  // ---------- Cameras ----------

  private async addCameras(): Promise<void> {
    await this.addPaths(await api.pickMediaFiles());
  }

  /** True when the sync was changed (offsets, sync points or undo history), so clearing would lose work. */
  private get hasSyncWork(): boolean {
    return this.undoStack.length > 0 || this.cams.some((c) => c.offset !== 0 || c.marker !== null);
  }

  /**
   * Opening Multicam with clips selected: they replace the current cameras.
   * The same clips again just show the session as it is. Changed sync is only lost after confirming.
   */
  async replacePaths(paths: string[]): Promise<void> {
    const same = paths.length === this.cams.length && paths.every((p) => this.cams.some((c) => c.path === p));
    if (same) return;
    if (this.cams.length && this.hasSyncWork) {
      const ok = await confirmDialog(`Replace the ${plural(this.cams.length, 'camera')}?`,
        'Your sync changes on the current cameras will be lost.', 'Replace');
      if (!ok) return;
    }
    this.clearSession();
    await this.addPaths(paths);
  }

  /** Removes every camera and sync point; playback, loop and undo history start fresh. Files are not touched. */
  private clearSession(): void {
    if (this.playing) this.pause();
    for (const c of this.cams) c.dispose();
    this.cams = [];
    this.master = this.solo = this.selected = null;
    this.sync = { kind: 'none' };
    this.undoStack = [];
    this.redoStack = [];
    this.t = 0;
    this.loopA = this.loopB = this.previewEnd = null;
    this.renderAll();
  }

  private async newSession(): Promise<void> {
    if (!this.cams.length) return;
    if (this.hasSyncWork && !(await confirmDialog('Start a new session?', 'All cameras and sync points are removed.', 'New session'))) return;
    this.clearSession();
  }

  /** "Use Organizer selection": the clips selected in the Organizer now become the cameras. */
  private async useSelection(): Promise<void> {
    const paths = this.host.organizerSelection();
    if (!paths.length) { toast('Select video or audio clips in the Organizer first.'); return; }
    await this.replacePaths(paths);
  }

  /** Re-reads every camera file from disk (after a file was replaced or a drive came back), keeping its sync. */
  private async reloadCameras(): Promise<void> {
    if (!this.cams.length) return;
    if (this.playing) this.pause();
    const fresh = this.cams.map((old, i) => {
      const cam = new Camera(old.id, old.path, i, this.ctx);
      Object.assign(cam, {
        label: old.label, role: old.role, offset: old.offset, marker: old.marker, muted: old.muted,
        volume: old.volume, locked: old.locked, rotation: old.rotation,
      });
      cam.setFix(old.fix);
      old.dispose();
      return cam;
    });
    this.cams = fresh;
    this.applyAudio();
    this.renderAll();
    let failed = 0;
    for (const cam of fresh) {
      try { await cam.load(); } catch { failed++; continue; }
      this.seek(this.t, true);
      this.renderAll();
      void cam.loadWave(this.highOnly).then(() => this.renderAll());
    }
    toast(failed ? `Reloaded; ${plural(failed, 'file')} could not be opened (drive missing?).` : `Reloaded ${plural(fresh.length, 'camera')}.`);
  }

  /** Opens camera files (from the file picker or the Organizer selection). */
  async addPaths(all: string[]): Promise<void> {
    // Only videos and sound files can be cameras (QA: a photo crashed the window's sound); the others are left out.
    const keep = all.filter((p) => { const k = kindOf(p.split(/[\\/]/).pop() ?? p); return k === 'video' || k === 'audio'; });
    if (keep.length < all.length) toast(`${all.length - keep.length} file${all.length - keep.length === 1 ? ' is' : 's are'} not a video or sound file and ${all.length - keep.length === 1 ? 'was' : 'were'} left out.`, 3200);
    const paths = keep;
    if (!paths.length) return;
    const room = MAX_CAMS - this.cams.length;
    if (paths.length > room) toast(`Multicam shows up to ${MAX_CAMS} cameras; added the first ${room}.`);
    const added: Camera[] = [];
    for (const p of paths.slice(0, room)) {
      const cam = new Camera(`c${this.nextId++}`, p, this.cams.length, this.ctx);
      // As in the design: only the master camera is heard at first (unmute others to check sync by ear).
      cam.muted = this.cams.length > 0;
      this.cams.push(cam);
      added.push(cam);
    }
    if (!added.length) return;
    if (!this.master) this.master = this.cams[0].id;
    if (!this.selected) this.selected = this.cams[0].id;
    this.applyAudio();
    this.renderAll();
    for (const cam of added) {
      try {
        await cam.load();
      } catch (err) {
        toast((err as Error).message, 5000);
        this.removeCamera(cam, true);
        continue;
      }
      this.seek(this.t, true);
      this.renderAll();
      void cam.loadWave(this.highOnly).then(() => this.renderAll());
    }
  }

  /**
   * Moves a camera to another position. In "1 + 2" the first one is the big view.
   * Default names ("CAM 2") follow the new position; colour, custom name, sync, volume and Master stay with the camera.
   */
  private moveCamera(cam: Camera, to: number): void {
    const from = this.cams.indexOf(cam);
    const target = Math.max(0, Math.min(this.cams.length - 1, to));
    if (from < 0 || from === target) return;
    const next = this.cams.filter((c) => c !== cam);
    next.splice(target, 0, cam);
    this.cams = next;
    this.renumber();
    this.renderAll();
  }

  /** Swaps two cameras' positions (drag one camera onto another on the stage). */
  private swapCameras(a: Camera, b: Camera): void {
    const i = this.cams.indexOf(a), j = this.cams.indexOf(b);
    if (i < 0 || j < 0 || i === j) return;
    const next = [...this.cams];
    [next[i], next[j]] = [next[j], next[i]];
    this.cams = next;
    this.renumber();
    this.renderAll();
    toast(`${a.label} ↔ ${b.label}`, 1400);
  }

  private renumber(): void {
    this.cams.forEach((c, i) => {
      if (/^CAM \d+$/.test(c.label)) c.label = `CAM ${i + 1}`;
      if (ROLES.includes(c.role) || /^Angle \d+$/.test(c.role)) c.role = defaultRole(i);
    });
  }

  /** Drag-to-reorder: `kind` swap (stage) or move (Cameras list). Only drags that started on a camera are accepted. */
  private wireCamDrop(el: HTMLElement, target: Camera, kind: 'swap' | 'move'): void {
    const accepts = (e: DragEvent) => !!e.dataTransfer?.types.includes(CAM_DRAG);
    el.addEventListener('dragover', (e) => { if (accepts(e)) { e.preventDefault(); e.dataTransfer!.dropEffect = 'move'; el.classList.add('drop-target'); } });
    el.addEventListener('dragleave', () => el.classList.remove('drop-target'));
    el.addEventListener('drop', (e) => {
      el.classList.remove('drop-target');
      if (!accepts(e)) return;
      e.preventDefault();
      const cam = this.cams.find((c) => c.id === e.dataTransfer!.getData(CAM_DRAG));
      if (!cam || cam === target) return;
      if (kind === 'swap') this.swapCameras(cam, target);
      else this.moveCamera(cam, this.cams.indexOf(target));
    });
  }

  /** A grip that starts a camera drag (kept off the sliders and buttons, so those still work normally). */
  private camGrip(c: Camera, label: string, cls: string): HTMLElement {
    const grip = h('span', {
      class: cls, draggable: 'true', title: 'Drag to move this camera to another position',
      onDragstart: (e: DragEvent) => {
        e.dataTransfer?.setData(CAM_DRAG, c.id);
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
        e.stopPropagation();
      },
    }, h('span', { class: 'grip', 'aria-hidden': 'true' }, '⠿'), label);
    return grip;
  }

  private removeCamera(cam: Camera, quiet = false): void {
    cam.dispose();
    this.cams = this.cams.filter((c) => c !== cam);
    this.renumber();
    if (this.master === cam.id) this.master = this.cams[0]?.id ?? null;
    if (this.solo === cam.id) this.solo = null;
    if (this.selected === cam.id) this.selected = this.cams[0]?.id ?? null;
    this.applyAudio();
    if (!quiet) this.renderAll();
  }

  private async loadWaves(force: boolean): Promise<void> {
    await Promise.all(this.cams.map((c) => (force || !c.envelope(this.highOnly) ? c.loadWave(this.highOnly) : null)));
    this.renderAll();
  }

  private reference(): Camera | undefined {
    return this.cams[0];
  }

  private selectedCam(): Camera | undefined {
    return this.cams.find((c) => c.id === this.selected);
  }

  // ---------- Timeline and playback ----------

  private bounds(): { start: number; end: number } {
    if (!this.cams.length) return { start: 0, end: 0 };
    return {
      start: Math.min(...this.cams.map((c) => c.offset)),
      end: Math.max(...this.cams.map((c) => c.offset + c.duration)),
    };
  }

  private frame(): number {
    return this.reference()?.frame ?? 1 / 25;
  }

  private play(): void {
    if (!this.cams.length) return;
    void this.ctx.resume();
    const b = this.bounds();
    if (this.t >= b.end - 0.05) this.t = b.start;
    this.playing = true;
    this.clock = { t0: this.t, wall0: performance.now() };
    for (const c of this.cams) c.video.playbackRate = this.rate;
    this.renderTransport();
  }

  private pause(): void {
    this.playing = false;
    this.previewEnd = null;
    for (const c of this.cams) c.video.pause();
    this.seek(this.t, true);
    this.renderTransport();
  }

  /** Moves every camera to shared time `t`. `exact` = false while dragging the slider. */
  private seek(t: number, exact: boolean): void {
    const b = this.bounds();
    this.t = Math.max(b.start, Math.min(t, b.end));
    if (this.playing) this.clock = { t0: this.t, wall0: performance.now() };
    for (const c of this.cams) {
      const local = Math.max(0, Math.min(c.local(this.t), c.duration));
      if (!exact && c.video.seeking) continue;
      if (Math.abs(c.video.currentTime - local) > 0.001) c.video.currentTime = local;
      if (this.playing && !c.inRange(this.t)) c.video.pause();
    }
    this.updateLive();
  }

  private step(frames: number): void {
    if (this.playing) this.pause();
    this.seek(this.t + frames * this.frame(), true);
  }

  /** Runs every screen frame: keeps all cameras on the shared clock and updates meters. */
  private tick(): void {
    requestAnimationFrame(() => this.tick());
    if (!this.active) return;
    if (this.playing) {
      let t = this.clock.t0 + ((performance.now() - this.clock.wall0) / 1000) * this.rate;
      const b = this.bounds();
      if (this.loopA !== null && this.loopB !== null && t >= this.loopB) { this.seek(this.loopA, true); t = this.loopA; }
      if (this.previewEnd !== null && t >= this.previewEnd) { this.t = this.previewEnd; this.pause(); return; }
      if (t >= b.end) { this.t = b.end; this.pause(); return; }
      // The first camera that is actually playing leads; the wall clock only covers gaps
      // (no camera recording, or the leader still starting up).
      const leader = this.cams.find((c) => c.inRange(t) && !c.video.paused && !c.video.seeking && c.video.readyState >= 3);
      if (leader) {
        t = leader.offset + leader.video.currentTime;
        this.clock = { t0: t, wall0: performance.now() };
        leader.video.playbackRate = this.rate;
      }
      this.t = t;
      for (const c of this.cams) {
        if (c === leader) continue;
        const local = c.local(t);
        if (!c.inRange(t)) { if (!c.video.paused) c.video.pause(); continue; }
        if (c.video.paused) {
          if (!c.video.seeking && Math.abs(c.video.currentTime - local) > 0.04) c.video.currentTime = local;
          void c.video.play().catch(() => undefined);
          continue;
        }
        // A camera still finding its place after a jump is left to finish (jumping it again every 0.3 s froze the
        // picture over and over).
        if (c.video.seeking) continue;
        const drift = c.video.currentTime - local;
        if (Math.abs(drift) > 1) {
          c.video.currentTime = local;
        } else {
          // Drift: speed up or slow down slightly instead of jumping.
          const fix = Math.abs(drift) > 0.03 ? Math.max(-0.1, Math.min(0.1, drift * 0.5)) : 0;
          c.video.playbackRate = this.rate * (1 - fix);
        }
      }
    }
    this.updateLive();
  }

  /** Cheap per-frame updates: timecodes, meters, gaps, slider, waveforms. */
  private updateLive(): void {
    const b = this.bounds();
    for (const c of this.cams) {
      const tile = this.tiles.get(c.id);
      if (!tile) continue;
      tile.tc.textContent = timecode(Math.max(0, c.local(this.t)), c.fps);
      tile.gap.classList.toggle('hidden', c.inRange(this.t) || c.duration === 0);
      const lit = Math.round(c.level() * 8);
      tile.meter.forEach((m, k) => { m.className = k < lit ? (k > 5 ? 'hot' : 'on') : ''; });
    }
    const s = b.start, e = b.end;
    this.timeLabel.replaceChildren(timecode(this.t - s, this.frameRate()),
      h('span', { style: { color: 'var(--muted)' } }, ' / ' + timecode(e - s, this.frameRate())));
    if (!this.scrubbing) {
      this.slider.min = String(s);
      this.slider.max = String(Math.max(s + 0.001, e));
      this.slider.value = String(this.t);
      syncRange(this.slider);
    }
    this.syncView.draw();
  }

  private frameRate(): number {
    return this.reference()?.fps ?? 25;
  }

  // ---------- Audio ----------

  private heard(c: Camera): boolean {
    return this.solo ? this.solo === c.id : !c.muted;
  }

  private applyAudio(): void {
    for (const c of this.cams) c.setAudible(this.heard(c));
  }

  private makeMaster(c: Camera): void {
    this.master = c.id;
    for (const x of this.cams) x.muted = x !== c;
    this.solo = null;
    this.applyAudio();
    this.renderAll();
  }

  // ---------- Sync ----------

  private snapshot(): Snapshot {
    const s: Snapshot = { offsets: {}, markers: {}, fixes: {} };
    for (const c of this.cams) { s.offsets[c.id] = c.offset; s.markers[c.id] = c.marker; s.fixes![c.id] = c.fix; }
    return s;
  }

  private restore(s: Snapshot): void {
    for (const c of this.cams) {
      if (c.id in s.offsets) c.offset = s.offsets[c.id];
      if (c.id in s.markers) c.marker = s.markers[c.id];
    }
    // A camera's fixed sound is undone with the rest; its waveform is read again.
    for (const c of this.cams) if (s.fixes && c.id in s.fixes && s.fixes[c.id]?.path !== c.fix?.path) { c.setFix(s.fixes[c.id]); void this.loadWaves(false); }
  }

  /** Saves the current sync for Undo. */
  private remember(): void {
    this.undoStack.push(this.snapshot());
    if (this.undoStack.length > 200) this.undoStack.shift();
    this.redoStack = [];
  }

  private undo(): void {
    const s = this.undoStack.pop();
    if (!s) return;
    this.redoStack.push(this.snapshot());
    this.restoreStep(s);
  }

  private redo(): void {
    const s = this.redoStack.pop();
    if (!s) return;
    this.undoStack.push(this.snapshot());
    this.restoreStep(s);
  }

  /** An Undo / Redo step: the sync counts as set by hand only when it was the sync that changed (not Remove silence). */
  private restoreStep(s: Snapshot): void {
    const sync = (x: Snapshot) => JSON.stringify([x.offsets, x.markers]);
    const moved = sync(s) !== sync(this.snapshot());
    this.restore(s);
    if (moved) this.sync = { kind: 'manual' };
    this.afterSyncChange();
  }

  private afterSyncChange(): void {
    this.seek(this.t, true);
    this.renderAll();
  }

  private nudge(c: Camera, seconds: number): void {
    if (c.locked) { toast(`${c.label} sync is locked.`); return; }
    this.remember();
    c.offset += seconds;
    this.sync = { kind: 'manual' };
    this.afterSyncChange();
  }

  private slide(c: Camera, offset: number, commit: boolean, before?: number): void {
    if (c.locked || !Number.isFinite(offset)) return;
    if (commit) {
      if (before !== undefined) { const keep = c.offset; c.offset = before; this.remember(); c.offset = keep; }
      this.sync = { kind: 'manual' };
      c.offset = offset;
      this.afterSyncChange();
    } else {
      c.offset = offset;
      this.seek(this.t, false);
    }
  }

  private setOffsetFromInput(c: Camera, text: string): void {
    const v = Number(text.replace(',', '.').replace(/[^\d.+-]/g, ''));
    const ref = this.reference();
    if (!ref || !Number.isFinite(v)) return;
    if (c.locked) { toast(`${c.label} sync is locked.`); return; }
    this.remember();
    c.offset = ref.offset + v;
    this.sync = { kind: 'manual' };
    this.afterSyncChange();
  }

  private alignMarkers(): void {
    const withMarker = this.cams.filter((c) => c.marker !== null);
    if (withMarker.length < 2) { toast('Set a sync point ◆ on at least two cameras first.'); return; }
    const anchor = withMarker.find((c) => c === this.reference()) ?? withMarker.find((c) => c.locked) ?? withMarker[0];
    const at = anchor.offset + anchor.marker!;
    this.remember();
    for (const c of withMarker) if (c !== anchor && !c.locked) c.offset = at - c.marker!;
    this.sync = { kind: 'markers' };
    this.afterSyncChange();
  }

  private syncByTime(): void {
    const ref = this.reference();
    const t0 = ref?.probe?.creationTime;
    if (!ref || !t0) { toast('The reference camera file has no creation time in its header.'); return; }
    const missing = this.cams.filter((c) => !c.probe?.creationTime).map((c) => c.label);
    this.remember();
    for (const c of this.cams) {
      if (c === ref || c.locked || !c.probe?.creationTime) continue;
      c.offset = ref.offset + (c.probe.creationTime - t0) / 1000;
    }
    this.sync = { kind: 'time' };
    this.afterSyncChange();
    if (missing.length) toast(`No creation time in: ${missing.join(', ')}. Those cameras were not moved.`);
  }

  private async syncByAudio(): Promise<void> {
    const ref = this.reference();
    if (!ref || this.cams.length < 2) { toast('Add at least two cameras to sync.'); return; }
    const high = this.highOnly;
    const refEnv = ref.envelope(high);
    const others = this.cams.filter((c) => c !== ref && !c.locked);
    if (!refEnv || others.some((c) => !c.envelope(high))) {
      const waiting = this.cams.some((c) => c.waveStatus === 'loading');
      toast(waiting ? 'Still reading the audio — try again in a moment.' : 'Some cameras have no waveform.');
      return;
    }
    this.syncing = true;
    this.renderAside();
    const job: SyncJob = { rate: refEnv.rate, reference: refEnv.values, others: others.map((c) => ({ id: c.id, envelope: c.envelope(high)!.values })) };
    const result = await new Promise<SyncJobResult>((resolve, reject) => {
      const w = new Worker(new URL('../../../core/sync/sync-worker.js', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<SyncJobResult>) => { resolve(e.data); w.terminate(); };
      w.onerror = (e) => { reject(new Error(e.message)); w.terminate(); };
      w.postMessage(job);
    }).catch((err: Error) => { toast('Auto sync failed: ' + err.message); return null; });
    this.syncing = false;
    if (!result) { this.renderAside(); return; }
    this.remember();
    for (const r of result.results) {
      const c = this.cams.find((x) => x.id === r.id);
      if (c) c.offset = ref.offset + r.offsetSec;
    }
    this.sync = { kind: 'audio', confidence: Math.min(...result.results.map((r) => r.confidence)) };
    this.afterSyncChange();
  }

  private runSync(): void {
    if (this.method === 'audio') void this.syncByAudio();
    else if (this.method === 'time') this.syncByTime();
    else this.alignMarkers();
  }

  private async resetSync(): Promise<void> {
    if (!(await confirmDialog('Reset sync?', 'Unlocked cameras go back to the start and lose their sync points.', 'Reset'))) return;
    this.remember();
    for (const c of this.cams) if (!c.locked) { c.offset = 0; c.marker = null; }
    this.sync = { kind: 'none' };
    this.afterSyncChange();
  }

  private previewSync(): void {
    const sel = this.selectedCam();
    const centre = sel?.marker !== null && sel?.marker !== undefined ? sel.offset + sel.marker : this.t;
    this.seek(centre - PREVIEW_SEC / 2, true);
    this.previewEnd = this.t + PREVIEW_SEC;
    this.play();
  }

  private jumpSpike(dir: 1 | -1): void {
    const c = this.selectedCam() ?? this.reference();
    if (!c) return;
    const local = c.local(this.t);
    const spikes = c.spikes(this.highOnly, this.sensitivity);
    const next = dir > 0 ? spikes.find((s) => s > local + 0.01) : [...spikes].reverse().find((s) => s < local - 0.01);
    if (next === undefined) return;
    if (this.playing) this.pause();
    this.seek(c.offset + next, true);
  }

  private status(): { headline: string; detail: string; tone: '' | 'ok' | 'warn' } {
    if (this.cams.length < 2) return { headline: this.cams.length ? 'One camera' : 'No cameras yet', detail: '', tone: '' };
    const marked = this.cams.filter((c) => c.marker !== null);
    const how = this.sync.kind === 'audio' ? `Audio auto-sync · ${Math.round(this.sync.confidence * 100)}% sure`
      : this.sync.kind === 'time' ? 'Synced by creation time'
        : this.sync.kind === 'markers' ? 'Manual markers aligned'
          : this.sync.kind === 'manual' ? 'Adjusted by hand' : 'Not synced yet';
    if (marked.length === this.cams.length) {
      const at = marked.map((c) => c.offset + c.marker!);
      const frames = Math.round((Math.max(...at) - Math.min(...at)) / this.frame());
      if (frames === 0) return { headline: 'In sync', detail: how, tone: 'ok' };
      const worst = marked.reduce((a, c) => (Math.abs(c.offset + c.marker! - at[0]) > Math.abs(a.offset + a.marker! - at[0]) ? c : a));
      return { headline: `Off by ${plural(frames, 'frame')}`, detail: `Check ${worst.label} · markers do not line up`, tone: 'warn' };
    }
    if (this.sync.kind === 'audio') {
      return this.sync.confidence >= 0.6
        ? { headline: 'Synced by audio', detail: how, tone: 'ok' }
        : { headline: 'Check sync by ear', detail: how, tone: 'warn' };
    }
    if (this.sync.kind === 'none') return { headline: 'Not synced yet', detail: '', tone: 'warn' };
    return { headline: this.sync.kind === 'time' ? 'Synced by time' : 'Synced by hand', detail: how, tone: '' };
  }

  // ---------- Keyboard ----------

  /** Keys (Help › Keyboard shortcuts says which key does what). */
  private onKey(e: KeyboardEvent): void {
    if (document.querySelector('.modal-backdrop') || isTyping(e.target)) return;
    const id = shortcut('multicam', e);
    const sel = this.selectedCam();
    if (id === 'multicam.undo') this.undo();
    else if (id === 'multicam.redo') this.redo();
    else if (id === 'multicam.play') { if (this.playing) this.pause(); else this.play(); }
    else if (id === 'multicam.frameBack') this.step(-1);
    else if (id === 'multicam.frameFwd') this.step(1);
    else if (id === 'multicam.tenBack') this.step(-10);
    else if (id === 'multicam.tenFwd') this.step(10);
    // Alt + ← / →: the sharp sounds when Find spikes is on, else a frame.
    else if (id === 'multicam.prevSpike') { if (this.spikesOn) this.jumpSpike(-1); else this.step(-1); }
    else if (id === 'multicam.nextSpike') { if (this.spikesOn) this.jumpSpike(1); else this.step(1); }
    else if (id === 'multicam.back') this.host.backToOrganizer();
    else if (id === 'multicam.mute' && sel) { sel.muted = !sel.muted; this.applyAudio(); this.renderAll(); }
    else if (id === 'multicam.solo' && sel) { this.solo = this.solo === sel.id ? null : sel.id; this.applyAudio(); this.renderAll(); }
    else return;
    e.preventDefault();
  }

  // ---------- Rendering ----------

  private renderAll(): void {
    this.renderHeader();
    this.renderStage();
    this.renderTransport();
    this.renderSyncBox();
    this.renderAside();
    this.updateLive();
  }

  private renderHeader(): void {
    const st = this.status();
    const layouts: Array<[Layout, string]> = [['main', '1 + 2'], ['grid', 'Grid'], ['row', 'Side by side']];
    fill(this.header,
      backButton('the gallery', 'multicam.back', () => this.host.backToOrganizer()),
      h('div', { style: { minWidth: '0' } },
        h('h1', null, 'Multicam'),
        h('div', { class: 'sub' }, plural(this.cams.length, 'camera'))),
      h('span', { class: `sync-chip ${st.tone}` }, st.headline),
      h('div', { class: 'spacer' }),
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Layout' },
        layouts.map(([id, label]) => h('button', { 'aria-pressed': String(this.layout === id), onClick: () => { this.layout = id; this.renderStage(); this.renderHeader(); } }, label))),
      h('button', { class: 'btn', disabled: this.cams.length >= MAX_CAMS, onClick: () => void this.addCameras() }, icon('plus', 15), 'Add camera'),
      h('button', { class: 'btn', title: 'The clips selected in the Organizer become the cameras', onClick: () => void this.useSelection() }, 'Use Organizer selection'),
      h('button', { class: 'btn', disabled: !this.cams.length, title: 'Read the same files again from disk; sync is kept', onClick: () => void this.reloadCameras() }, icon('rotate', 15), 'Reload'),
      h('button', { class: 'btn', disabled: !this.cams.length, title: 'Remove all cameras and sync points (files are not touched)', onClick: () => void this.newSession() }, 'New session'),
    );
  }

  private renderStage(): void {
    this.tiles.clear();
    const n = this.cams.length;
    if (n === 0) {
      this.stage.style.gridTemplateColumns = '1fr';
      fill(this.stage, h('button', { class: 'add-slot mc-empty', onClick: () => void this.addCameras() },
        icon('multicam', 28), h('div', { style: { fontSize: '15px', color: 'var(--text)' } }, 'Add camera files')));
      return;
    }
    const cols = this.layout === 'main' ? (n === 1 ? '1fr' : 'minmax(0, 2fr) minmax(0, 1fr)')
      : this.layout === 'grid' ? `repeat(${n > 4 ? 3 : 2}, minmax(0, 1fr))` : `repeat(${n}, minmax(0, 1fr))`;
    this.stage.style.gridTemplateColumns = cols;
    const tiles = this.cams.map((c, i) => this.tile(c, i === 0 && this.layout === 'main' && n > 1 ? `span ${n - 1}` : 'auto'));
    const slot = this.layout === 'grid' && n < MAX_CAMS
      ? h('button', { class: 'add-slot', onClick: () => void this.addCameras() }, icon('plus', 22), `Add camera ${n + 1}`)
      : null;
    fill(this.stage, tiles, slot);
  }

  private tile(c: Camera, rowSpan: string): HTMLElement {
    const el = this.tileInner(c, rowSpan);
    this.wireCamDrop(el, c, 'swap');
    return el;
  }

  private tileInner(c: Camera, rowSpan: string): HTMLElement {
    const isMaster = this.master === c.id, isSolo = this.solo === c.id;
    const ref = this.reference();
    const warn = c.probe?.variableFrameRate ? 'Variable frame rate'
      : ref && ref !== c && c.fpsKnown && ref.fpsKnown && Math.abs(c.fps - ref.fps) > 0.01 ? `Different frame rate (${c.fps} vs ${ref.fps}) — synced by time` : '';
    const tc = h('span', { class: 'ov tc mono' });
    const meter = Array.from({ length: 8 }, () => h('span'));
    const gap = h('div', { class: 'gap hidden' }, 'No recording at this time');
    const rot = c.rotation;
    c.video.style.transform = rot ? `rotate(${rot}deg)${rot % 180 ? ' scale(0.5625)' : ''}` : '';
    const view = h('div', { class: 'cam-view', title: 'Double-click for full screen', onDblclick: () => void view.requestFullscreen?.() },
      c.isAudioOnly ? h('div', { class: 'gap' }, icon('audio', 34)) : c.video,
      gap,
      this.camGrip(c, `${c.label} · ${c.role}`, 'ov name cam-grip'),
      h('span', { class: 'badges' },
        isMaster ? h('span', { class: 'badge accent' }, 'MASTER AUDIO') : null,
        isSolo ? h('span', { class: 'badge solo' }, 'SOLO') : null,
        !this.heard(c) ? h('span', { class: 'badge grey' }, 'MUTED') : null),
      warn ? h('span', { class: 'warn' }, '⚠ ' + warn) : null,
      h('span', { class: 'ov file mono ell', title: c.path }, c.name),
      tc,
      h('span', { class: 'meter', 'aria-hidden': 'true' }, meter));
    if (c.isAudioOnly) view.appendChild(c.video).classList.add('hidden');
    const offsetText = c === ref ? 'reference' : signedSeconds(c.offset - (ref?.offset ?? 0));
    const btn = (glyph: IconName, label: string, pressed: boolean | null, run: () => void, cls = '') =>
      h('button', { class: `icon-btn sm ${cls}`, 'aria-label': label, title: label, 'aria-pressed': pressed === null ? undefined : String(pressed), onClick: run }, icon(glyph, 15));
    const root = h('section', {
      class: `cam${isMaster ? ' master' : ''}${this.selected === c.id ? ' selected' : ''}`, 'aria-label': `${c.label} ${c.role}`,
      style: { gridRow: rowSpan },
      onMousedown: () => { if (this.selected !== c.id) { this.selected = c.id; this.renderSyncBox(); this.renderAside(); this.markSelected(); } },
    },
    view,
    h('div', { class: 'cam-controls' },
      btn(c.muted ? 'muted' : 'speaker', (c.muted ? 'Unmute ' : 'Mute ') + c.label, c.muted, () => { c.muted = !c.muted; this.applyAudio(); this.renderAll(); }),
      h('button', { class: 'icon-btn sm solo', 'aria-label': `Solo ${c.label}`, title: withKey('Solo', 'multicam.solo'), 'aria-pressed': String(isSolo), onClick: () => { this.solo = isSolo ? null : c.id; this.applyAudio(); this.renderAll(); } }, 'S'),
      h('button', { class: 'btn sm master-btn', 'aria-pressed': String(isMaster), onClick: () => this.makeMaster(c), title: 'Hear only this camera' }, 'Master'),
      h('label', { class: 'vol' }, h('span', { class: 'sr-only' }, `${c.label} volume`),
        h('input', {
          type: 'range', min: '0', max: '100', value: String(Math.round(c.volume * 100)),
          onInput: (e: Event) => { c.volume = Number((e.target as HTMLInputElement).value) / 100; this.applyAudio(); (e.target as HTMLElement).nextElementSibling!.textContent = `${Math.round(c.volume * 100)}%`; },
        }), h('span', { class: 'mono' }, `${Math.round(c.volume * 100)}%`)),
      h('span', { class: 'spacer' }),
      h('button', { class: 'btn sm', 'aria-label': `${c.label} back one frame`, disabled: c.locked, onClick: () => this.nudge(c, -c.frame) }, '−1f'),
      h('span', { class: 'offset mono' }, offsetText),
      h('button', { class: 'btn sm', 'aria-label': `${c.label} forward one frame`, disabled: c.locked, onClick: () => this.nudge(c, c.frame) }, '+1f'),
      btn('rotate', 'Rotate camera view', null, () => { c.rotation = (c.rotation + 90) % 360; this.renderStage(); }),
      btn('lock', c.locked ? 'Unlock sync' : 'Lock sync', c.locked, () => { c.locked = !c.locked; this.renderAll(); })));
    this.tiles.set(c.id, { tc, meter, gap, root });
    return root;
  }

  private markSelected(): void {
    for (const [id, t] of this.tiles) t.root.classList.toggle('selected', id === this.selected);
  }

  private renderTransport(): void {
    const hearing = this.cams.filter((c) => this.heard(c)).map((c) => c.label + (this.master === c.id ? ' (master)' : ''));
    const loopLabel = this.loopA === null ? 'Loop A–B: set A here' : this.loopB === null ? 'Loop A–B: set B here' : 'Clear the loop';
    fill(this.transport,
      h('button', { class: 'icon-btn', 'aria-label': 'Back one frame', title: withKey('Back one frame', 'multicam.frameBack'), onClick: () => this.step(-1) }, icon('stepBack', 15)),
      h('button', { class: 'play', 'aria-label': this.playing ? 'Pause all cameras' : 'Play all cameras', title: withKey('Play / pause', 'multicam.play'), disabled: !this.cams.length, onClick: () => (this.playing ? this.pause() : this.play()) },
        icon(this.playing ? 'pause' : 'play', 18)),
      h('button', { class: 'icon-btn', 'aria-label': 'Forward one frame', title: withKey('Forward one frame', 'multicam.frameFwd'), onClick: () => this.step(1) }, icon('stepFwd', 15)),
      h('button', { class: 'icon-btn', 'aria-label': 'Snapshot — save this frame as a picture', title: 'Snapshot — save this frame as a picture', disabled: !this.cams.length, onClick: () => void this.takeStill() }, icon('snapshot', 16)),
      this.timeLabel,
      h('label', { class: 'pos' }, h('span', { class: 'sr-only' }, 'Position for all cameras'), this.slider),
      h('label', { class: 'field' }, 'Speed', h('select', {
        class: 'select dark', onChange: (e: Event) => {
          this.rate = Number((e.target as HTMLSelectElement).value);
          this.clock = { t0: this.t, wall0: performance.now() };
          for (const c of this.cams) c.video.playbackRate = this.rate;
        },
      }, [0.5, 1, 1.5, 2].map((r) => h('option', { value: String(r), selected: this.rate === r }, `${r}×`)))),
      // An icon like the other buttons; its label says the next step.
      h('button', {
        class: 'icon-btn mc-loop', 'aria-pressed': String(this.loopA !== null), 'aria-label': loopLabel, title: loopLabel,
        onClick: () => {
          if (this.loopA === null) this.loopA = this.t;
          else if (this.loopB === null) { if (this.t > this.loopA) this.loopB = this.t; else toast('Move past point A, then set B.'); }
          else { this.loopA = null; this.loopB = null; }
          this.renderTransport();
        },
      }, icon('loopAB', 16), this.loopA !== null ? h('span', { class: 'mc-loopab mono' }, this.loopB === null ? 'A' : 'A–B') : null),
      h('p', { class: 'note' }, 'Hearing: ', h('b', null, hearing.length ? hearing.join(', ') : 'nothing (all muted)')));
    this.updateLive();
  }

  /** Snapshot: the selected camera's (or the reference camera's) frame at its full size, as it was turned. */
  private async takeStill(): Promise<void> {
    const cam = this.selectedCam() ?? this.reference();
    if (!cam) return;
    const at = cam.local(this.t);
    const v = cam.video, r = ((cam.rotation % 360) + 360) % 360, side = r === 90 || r === 270;
    if (!v.videoWidth) { await saveStill(null, cam.path, at, this.frameRate()); return; }
    const c = document.createElement('canvas');
    c.width = side ? v.videoHeight : v.videoWidth; c.height = side ? v.videoWidth : v.videoHeight;
    const g = c.getContext('2d')!;
    g.translate(c.width / 2, c.height / 2); g.rotate((r * Math.PI) / 180); g.drawImage(v, -v.videoWidth / 2, -v.videoHeight / 2);
    await saveStill(c, cam.path, at, this.frameRate());
  }

  private renderSyncBox(): void {
    const { from, len } = this.syncView.window();
    const sel = this.selectedCam();
    const ref = this.reference();
    const toggle = (on: boolean, label: string, run: () => void, title?: string) =>
      h('button', { class: 'chip', 'aria-pressed': String(on), onClick: run, title }, label);
    const b = this.bounds();
    fill(this.syncBox,
      h('div', { class: 'syncview-head' },
        h('h2', null, 'Sync view'),
        h('span', { class: 'mono muted', style: { fontSize: '12px' } }, `${timecode(from - b.start, this.frameRate())} – ${timecode(from + len - b.start, this.frameRate())}`),
        h('span', { class: 'spacer' }),
        toggle(this.highOnly, 'High pitch only', () => { this.highOnly = !this.highOnly; void this.loadWaves(false); this.renderSyncBox(); }, 'Hide voices: keep sounds above 2 kHz (claps, slates)'),
        toggle(this.spikesOn, 'Find spikes', () => { this.spikesOn = !this.spikesOn; this.renderSyncBox(); }, `Highlight sharp sounds. ${keysOf('multicam.prevSpike')} / ${keysOf('multicam.nextSpike')} jumps between them.`),
        this.spikesOn ? h('label', { class: 'field', title: 'Spike sensitivity' }, h('span', { class: 'sr-only' }, 'Spike sensitivity'),
          h('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(this.sensitivity), style: { width: '80px' }, onInput: (e: Event) => { this.sensitivity = Number((e.target as HTMLInputElement).value); this.syncView.draw(); } })) : null,
        h('div', { style: { display: 'flex', gap: '2px' } },
          h('button', { class: 'icon-btn sm', 'aria-label': 'Zoom out', disabled: this.zoomIdx >= ZOOMS.length - 1, onClick: () => { this.zoomIdx++; this.renderSyncBox(); } }, '−'),
          h('button', { class: 'icon-btn sm', 'aria-label': 'Zoom in', disabled: this.zoomIdx <= 0, onClick: () => { this.zoomIdx--; this.renderSyncBox(); } }, '+'))),
      this.cams.length ? this.syncView.el : null,
      this.cams.length ? this.syncView.ruler : null,
      sel ? h('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', marginTop: '12px' } },
        h('b', null, sel.label),
        [-10, -1].map((f) => h('button', { class: 'btn sm', disabled: sel.locked, onClick: () => this.nudge(sel, f * sel.frame) }, `${f}f`)),
        h('button', { class: 'btn sm', disabled: sel.locked, title: 'Audio nudge', onClick: () => this.nudge(sel, -0.001) }, '−1ms'),
        h('button', { class: 'btn sm', disabled: sel.locked, title: 'Audio nudge', onClick: () => this.nudge(sel, 0.001) }, '+1ms'),
        [1, 10].map((f) => h('button', { class: 'btn sm', disabled: sel.locked, onClick: () => this.nudge(sel, f * sel.frame) }, `+${f}f`)),
        sel !== ref ? h('label', { class: 'field', style: { fontSize: '12px' } }, 'Offset (s)',
          h('input', {
            class: 'input sm dark mono', style: { width: '90px' }, disabled: sel.locked,
            value: (sel.offset - (ref?.offset ?? 0)).toFixed(3),
            onChange: (e: Event) => this.setOffsetFromInput(sel, (e.target as HTMLInputElement).value),
          })) : null,
        h('button', { class: 'btn sm', onClick: () => { if (sel.inRange(this.t)) { this.remember(); sel.marker = sel.local(this.t); this.renderAll(); } else toast(`${sel.label} has no recording at the playhead.`); } }, '◆ Set sync point'),
        sel.marker !== null ? h('button', { class: 'btn sm', onClick: () => { this.remember(); sel.marker = null; this.renderAll(); } }, 'Clear point') : null,
        h('span', { class: 'spacer' }),
        h('button', { class: 'icon-btn sm', 'aria-label': 'Undo', title: withKey('Undo', 'multicam.undo'), disabled: !this.undoStack.length, onClick: () => this.undo() }, icon('undo', 15)),
        h('button', { class: 'icon-btn sm', 'aria-label': 'Redo', title: withKey('Redo', 'multicam.redo'), disabled: !this.redoStack.length, onClick: () => this.redo() }, icon('redo', 15)),
        h('button', { class: 'btn sm', onClick: () => void this.resetSync() }, 'Reset sync')) : null);
    this.syncView.render();
  }

  private camRow(c: Camera, _i: number, row: HTMLElement): HTMLElement {
    this.wireCamDrop(row, c, 'move');
    return row;
  }

  private renderAside(): void {
    const st = this.status();
    const ref = this.reference();
    const runLabel = this.syncing ? 'Syncing…' : this.method === 'audio' ? 'Auto sync (audio)' : this.method === 'time' ? 'Sync by time' : 'Align markers';
    const methods: Array<[Method, string]> = [
      ['audio', 'Audio waveform (automatic)'],
      ['time', 'Timecode / creation time'],
      ['markers', 'Clap / manual marker'],
    ];
    fill(this.aside,
      h('section', { class: 'status' },
        h('div', { class: 'section-label' }, 'Sync status'),
        h('div', { class: `headline ${st.tone}` }, st.headline),
        st.detail ? h('div', { style: { color: 'var(--text-2)', fontSize: '12.5px', marginTop: '2px' } }, st.detail) : null,
        h('div', { class: 'grid-2' },
          h('button', { class: 'btn accent', disabled: this.syncing || this.cams.length < 2, onClick: () => this.runSync() }, runLabel),
          h('button', { class: 'btn strong', disabled: this.cams.length < 2, onClick: () => this.alignMarkers() }, 'Align markers'),
          h('button', { class: 'btn strong', 'aria-pressed': String(this.spikesOn), onClick: () => { this.spikesOn = !this.spikesOn; this.renderSyncBox(); } }, 'Find spikes'),
          h('button', { class: 'btn strong', disabled: !this.cams.length, onClick: () => this.previewSync() }, `Preview ${PREVIEW_SEC} s`))),
      h('section', null,
        h('div', { class: 'section-label', style: { marginBottom: '8px' } }, 'Sync method'),
        h('div', { role: 'radiogroup', 'aria-label': 'Sync method' }, methods.map(([id, label]) => h('label', { class: 'radio' },
          h('input', { type: 'radio', name: 'mc-method', checked: this.method === id, onChange: () => { this.method = id; this.renderAside(); } }), label)))),
      h('section', null,
        h('div', { class: 'section-label', style: { marginBottom: '8px' } }, 'Cameras'),
        this.cams.length === 0 ? h('div', { class: 'muted' }, 'None') : null,
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } }, this.cams.map((c, i) => this.camRow(c, i, h('div', { class: 'cam-row' },
          this.camGrip(c, '', 'cam-grip list-grip'),
          h('span', { class: 'sw', style: { background: c.tone } }),
          h('div', { style: { minWidth: '0', flex: '1' } },
            h('div', { class: 'ell', style: { fontSize: '12.5px' }, title: c.path }, `${c.label} · ${c.name}`),
            h('div', { class: 'mono ell muted', style: { fontSize: '11px' } },
              `${c.folder} · ${c.fpsKnown ? c.fps + ' fps' : 'fps unknown'}${c === ref ? ' · reference' : ''}`),
            h('input', {
              class: 'input sm dark', value: c.role, 'aria-label': `${c.label} name`,
              onChange: (e: Event) => { c.role = (e.target as HTMLInputElement).value.trim() || c.role; this.renderStage(); this.syncView.render(); },
            }),
            // Its sound: Edit audio in the Audio tool (Done comes back here) and Clean voice.
            h('div', { class: 'cam-sound' },
              h('button', { class: 'btn sm', title: 'Fix this camera’s sound in the Audio tool, then come back here', onClick: () => this.sound.edit(c, 'Multicam') }, icon('wave', 13), c.fix ? 'Edit audio ✓' : 'Edit audio'),
              h('button', { class: 'btn sm', title: 'Take the steady noise out (DeNoise from the quietest moment)', onClick: () => void this.sound.clean(c) }, 'Clean voice'))),
          h('div', { class: 'cam-move' },
            h('button', { class: 'icon-btn flat', 'aria-label': `Move ${c.label} up`, title: 'Move up', disabled: i === 0, onClick: () => this.moveCamera(c, i - 1) }, '▲'),
            h('button', { class: 'icon-btn flat', 'aria-label': `Move ${c.label} down`, title: 'Move down', disabled: i === this.cams.length - 1, onClick: () => this.moveCamera(c, i + 1) }, '▼')),
          h('button', { class: 'icon-btn flat', 'aria-label': `Remove ${c.label}`, title: 'Remove from Multicam (the file is not touched)', onClick: () => this.removeCamera(c) }, icon('x', 14)))))),
        this.sound.allButton(() => this.renderAside())),
    );
  }
}
