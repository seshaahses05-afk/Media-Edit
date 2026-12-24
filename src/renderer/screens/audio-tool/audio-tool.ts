// Tools › Audio: an audio editor-style view of any file's sound —
// Waveform view (large green waveform per channel with a dB scale) or Spectral view (waveform +
// frequency view per channel with a Hz scale), an overview strip, a time ruler, time selection,
// playback of the selection, and a levels meter. Wheel zoom, Selection / Hand tools, fade in / out handles,
// and spectral editing — marquee, lasso, brush, spot healing; Delete removes the selected area.
// Edits and fades are heard while playing; "Save as new file" writes a new file. The original is never changed.
import { backButton } from '../../components/back-button.js';
import { audioRail, type AudioPanel } from './audio-rail.js';
import { fadeGain, CURVE_NAMES, NO_FADE, type Fade } from '../../../core/audio/fades.js';
import { detailPad, type DetailJob, type SpecDetail } from '../../../core/audio/detail.js';
import { editTimes, type SpecEdit, type SpecShape } from '../../../core/audio/spectral-edit.js';
import type { EditJob } from '../../../core/audio/edit-worker.js';
import { UndoHistory } from '../../lib/undo.js';
import { shortcut, withKey } from '../../lib/shortcuts.js';
import { cutAt, cutTotal, mergeCuts, toCur, toOrig, type Cut } from '../../../core/audio/timeline.js';
import { kindOf } from '../../../shared/media-types.js';
import { splitExt } from '../../../core/edit/names.js';
import { choiceDialog, toast } from '../../components/modal.js';
import type { AudioAnalysis } from '../../../core/audio/analysis.js';
import { api } from '../../api.js';
import { icon, type IconName } from '../../icons/icons.js';
import { fill, h, isTyping, type Child } from '../../lib/dom.js';
import { ffmpeg } from '../../lib/ffmpeg-state.js';
import { syncRange } from '../../lib/range-fill.js';
import { openFfmpegSetup } from '../settings/ffmpeg-setup.js';
import { loadAudioAnalysis } from '../../lib/audio-analysis.js';
import { HEAT_CSS, LanesView, SPECTRAL_TOOLS, type WaveSamples, type AudioToolMode, type AudioView, type FreqScale, type Sel } from './lanes-view.js';
import { LevelsMeter } from './meter.js';
import { AudioEdits } from './audio-edit.js';
import { MiniVideo } from './mini-video.js';
import { editForHeader, type EditFor } from './edit-for.js';
import { fixChanged, type SoundFix } from '../../../core/audio/sound-fix.js';
import type { DenoiseOp } from '../../../core/audio/denoise.js';
import type { ExportRequest } from '../../../shared/types.js';

export interface AudioToolHost { backToOrganizer(): void }

const name = (p: string) => p.split(/[\\/]/).pop() ?? p;
/** Closest zoom: 2 ms across the screen, so single samples can be seen. */
const MIN_LEN = 0.002;

/** 0:02.907 · 1:02:03.250 */
function clockMs(s: number): string {
  const t = Math.max(0, s);
  const hrs = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = t % 60;
  const ss = sec.toFixed(3).padStart(6, '0');
  return hrs ? `${hrs}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** What Undo / Redo steps through in the Audio tool; `src`: the sound shown (the original or a working copy). */
interface EditState { edits: SpecEdit[]; cuts: Cut[]; fin: Fade; fout: Fade; denoise: DenoiseOp[]; src: string }

export class AudioTool {
  readonly el = h('div', { class: 'screen at' });
  private active = false;
  /** The sound shown: the file opened, or its working copy after Paste; `orig` is always the file opened. */
  private path = '';
  private orig = '';
  private size = 0;
  private duration = 0;
  private token = 0;
  private data: AudioAnalysis | null = null;
  private mode: AudioView = 'waveform';
  /** The right rail: which part of the side panel shows; null hides the panel. */
  private panel: AudioPanel | null = 'sound';
  private railSlot = h('div', { class: 'vt-rail-slot' });
  private scale: FreqScale = 'linear';
  private floor = 18;
  private viewStart = 0;
  private viewLen = 1;
  /**
   * A clip's sound opened from an editor:
   * only the stretch the clip uses (screen seconds) is shown, played and edited; times count from its start.
   */
  private bound: [number, number] | null = null;
  private sel: Sel | null = null;
  private loop = false;
  /** While the selection plays: where to stop. */
  private stopAt: number | null = null;
  private facts: Array<[string, string]> = [];
  private tool: AudioToolMode = 'select';
  private fin: Fade = NO_FADE;
  private fout: Fade = NO_FADE;
  private detailWorker: Worker | null = null;
  private detailToken = 0;
  /** Spectral edits in the order made, the frequency selection, and Undo / Redo. */
  private edits: SpecEdit[] = [];
  /** DeNoise, in the shown sound's seconds. */
  private denoise: DenoiseOp[] = [];
  private specSel: SpecShape[] = [];
  /** Time cut out of a sound file (file seconds). Videos are never cut: their picture would no longer match. */
  private cuts: Cut[] = [];
  private isVideo = false;
  private brushPx = 16;
  private history = new UndoHistory<EditState>();
  private fadeDragging = false;
  /** The samples read for the part on screen: as read, and with the edits applied. */
  private win: { from: number; to: number; first: number; sampleRate: number; orig: Float32Array[] } | null = null;
  private edited: Float32Array[] | null = null;
  private editToken = 0;

  private media = h('video', { class: 'hidden', preload: 'auto' }) as HTMLVideoElement;
  private header = h('header', { class: 'vt-header' });
  private lanes: LanesView;
  private meter: LevelsMeter;
  private status = h('div', { class: 'at-status hidden', role: 'status' });
  private transport = h('div', { class: 'at-transport' });
  private timeBig = h('span', { class: 'at-time mono' });
  private selInfo = h('span', { class: 'at-selinfo mono' });
  private aside = h('aside', { class: 'vt-aside at-aside', 'aria-label': 'Audio details and view' });
  private empty = h('div', { class: 'vt-empty hidden' });
  /** The mini video at the top of the side panel, and the panel's own part under it. */
  private mini = new MiniVideo();
  private panelEl = h('div', { class: 'at-panel' });
  /** Opened from an editor: for which clip, what it was like when opened, and whether Done is saving. */
  private editFor: EditFor | null = null;
  private forStart = '';
  private forBusy = false;
  private body: HTMLElement;
  /** The right-click menu's commands. */
  private ed: AudioEdits;

  constructor(private readonly host: AudioToolHost) {
    this.lanes = new LanesView({
      seek: (t) => this.seek(t),
      select: (s) => { this.sel = s; this.stopAt = null; this.renderSelInfo(); this.renderAside(); },
      view: (start, len) => this.setView(start, len),
      zoomAt: (factor, at) => this.zoomBy(factor, at),
      needDetail: (start, len, cols) => void this.loadDetail(start, len, cols),
      fades: (fin, fout, done) => {
        if (!this.fadeDragging) { this.history.record(this.snapshot()); this.fadeDragging = true; }
        this.fin = fin; this.fout = fout;
        if (done) { this.fadeDragging = false; this.lanes.setFades(fin, fout); this.renderAside(); this.renderTransport(); }
      },
      specSelect: (shapes) => { this.specSel = shapes; this.renderSelInfo(); this.renderAside(); },
      heal: (shape) => this.addEdit('heal', [shape]),
    });
    this.meter = new LevelsMeter(this.media);
    this.aside.append(this.mini.el, this.panelEl);
    this.ed = new AudioEdits(this.editHost());
    this.lanes.el.addEventListener('contextmenu', (e) => { if (this.path && this.data) this.ed.menu(e); else e.preventDefault(); });
    const editor = h('section', { class: 'at-editor', 'aria-label': 'Audio' }, this.lanes.el, this.status);
    this.body = h('div', { class: 'vt-body' }, h('main', { class: 'at-main' }, editor, this.transport, this.meter.el), this.aside, this.railSlot);
    this.el.append(this.header, this.body, this.empty, this.media);
    this.media.addEventListener('play', () => { this.renderTransport(); this.syncBuffer(); });
    this.media.addEventListener('pause', () => { this.renderTransport(); this.meter.stopBuffer(); });
    this.media.addEventListener('ended', () => { this.renderTransport(); this.meter.stopBuffer(); });
    this.media.addEventListener('seeked', () => this.syncBuffer());
    document.addEventListener('keydown', (e) => { if (this.active) this.onKey(e); });
    api.onAudioSpectrogramProgress((p, f) => { if (p === this.path && !this.data) this.showStatus(`Reading sound… ${Math.round(f * 100)}%`); });
    const tick = () => { if (this.active) this.onTime(); requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }

  setActive(on: boolean): void {
    this.active = on;
    if (!on) { this.media.pause(); this.mini.sync(this.media.currentTime || 0, false); }
    else this.render();
  }

  /** Opens `path` (an audio file, or a video for its sound). */
  async open(path: string, size = 0): Promise<void> {
    // The Audio tool opens sound files and videos (their sound) only (QA): a photo picked by "All files" left an empty tool.
    const kind = kindOf(path.split(/[\/]/).pop() ?? path);
    if (kind !== 'audio' && kind !== 'video') { toast('The Audio tool opens sound files and videos only.', 3200); return; }
    const token = ++this.token;
    this.media.pause();
    this.path = path;
    this.orig = path;
    this.editFor = null;
    this.bound = null;
    this.lanes.setBounds(null);
    void api.audioWorkFree(AudioEdits.keep());
    this.size = size;
    this.data = null;
    this.sel = null;
    this.stopAt = null;
    this.facts = [];
    this.fin = NO_FADE;
    this.fout = NO_FADE;
    this.edits = [];
    this.denoise = [];
    this.specSel = [];
    this.cuts = [];
    this.isVideo = kindOf(name(path)) === 'video';
    this.mini.set(this.isVideo ? path : null);
    this.lanes.setCuts([]);
    this.history.clear();
    this.win = null;
    this.edited = null;
    this.meter.stopBuffer();
    this.lanes.setFades(NO_FADE, NO_FADE);
    this.lanes.setEdits([]);
    this.lanes.setSpecSelection([]);
    this.lanes.setData(null);
    this.lanes.setSelection(null);
    this.media.src = api.mediaUrl(path);
    const probe = await api.probe(path).catch(() => null);
    if (token !== this.token) return;
    this.duration = probe?.durationSec ?? 0;
    await new Promise<void>((res) => {
      if (this.media.readyState >= 1) { res(); return; }
      this.media.onloadedmetadata = () => res();
      this.media.onerror = () => res();
      setTimeout(res, 4000);
    });
    if (token !== this.token) return;
    if (Number.isFinite(this.media.duration) && this.media.duration > 0) this.duration = this.media.duration;
    this.viewStart = 0;
    this.viewLen = Math.max(MIN_LEN, this.duration || 1);
    this.render();
    void this.loadFacts(token);
    await this.loadAnalysis(token);
  }

  private async loadAnalysis(token: number): Promise<void> {
    this.showStatus('Reading sound…');
    const data = await loadAudioAnalysis(this.path, name(this.path), this.size, this.duration);
    if (data === 'needs-ffmpeg') {
      if (token !== this.token) return;
      fill(this.status, 'FFmpeg is needed to read this file. ', h('button', { class: 'link-btn', onClick: () => openFfmpegSetup() }, 'FFmpeg setup'));
      this.status.classList.remove('hidden');
      return;
    }
    if (token !== this.token) return;
    if (!data || !data.cols) { this.showStatus('No sound in this file'); return; }
    this.data = data;
    if (!this.duration) { this.duration = data.duration; this.viewLen = data.duration; }
    this.status.classList.add('hidden');
    this.lanes.setData(data);
    this.applyView();
    this.renderAside();
  }


  /**
   * Zoomed in: the real samples of the visible seconds (and a little either side, so small moves need no new
   * read) for the waveform, then, in Spectral view, the sharp frequency view built from them off the main thread.
   */
  private async loadDetail(start: number, len: number, cols: number): Promise<void> {
    const d = this.data;
    if (!d || !ffmpeg().found) return;
    const token = ++this.detailToken, path = this.path;
    const ch = (d.channels >= 2 ? 2 : 1) as 1 | 2;
    const pad = detailPad(44100);
    let s: WaveSamples | null = this.lanes.samplesFor(Math.max(0, start - pad), len + 2 * pad);
    if (!s) {
      const extra = Math.min(len / 2, Math.max(0, (66 - len) / 2 - pad));
      // Screen times to file times (they differ after cut-out time); at most 68 s per read.
      const from = this.o(Math.max(0, start - pad - extra));
      const to = Math.min(this.duration || from + 68, this.o(Math.min(this.curDur, start + len + pad + extra)), from + 68);
      const r = await api.audioPcm(path, from, to - from, ch).catch(() => null);
      if (!r || token !== this.detailToken || path !== this.path) return;
      const frames = Math.floor(r.data.length / ch);
      const channels = Array.from({ length: ch }, () => new Float32Array(frames));
      for (let i = 0; i < frames; i++) for (let c = 0; c < ch; c++) channels[c][i] = r.data[i * ch + c] / 32768;
      this.win = { from, to, first: from, sampleRate: r.sampleRate, orig: channels };
      s = await this.showWindow();
      if (!s || token !== this.detailToken || path !== this.path) return;
    }
    if (this.mode !== 'spectral') return;
    const first = s.first;
    // The worker gets copies: the waveform keeps using these samples.
    const channels = s.channels.map((c) => c.slice());
    const r = { sampleRate: s.sampleRate };
    // One worker per read; a newer read stops the older one.
    this.detailWorker?.terminate();
    const w = new Worker(new URL('../../../core/audio/detail-worker.js', import.meta.url), { type: 'module' });
    this.detailWorker = w;
    const out = await new Promise<SpecDetail | null>((res) => {
      w.onmessage = (e: MessageEvent<SpecDetail>) => { res(e.data); w.terminate(); };
      w.onerror = () => { res(null); w.terminate(); };
      const times = this.cuts.length ? Float64Array.from({ length: Math.round(cols) }, (_x, c) => this.o(start + ((c + 0.5) / Math.round(cols)) * len)) : undefined;
      const job: DetailJob = { channels, sampleRate: r.sampleRate, first, start, len, cols, times };
      w.postMessage(job, channels.map((c) => c.buffer));
    });
    if (out && token === this.detailToken && path === this.path) this.lanes.setDetail(out);
  }

  /**
   * Shows the samples read for the part on screen with the edits applied (off the main thread), so the
   * waveform, the sharp frequency view and playback all have the edited sound.
   */
  private async showWindow(): Promise<WaveSamples | null> {
    const w = this.win;
    if (!w) return null;
    const token = ++this.editToken;
    let chans = w.orig;
    if (this.edits.length || this.denoise.length) {
      const worker = new Worker(new URL('../../../core/audio/edit-worker.js', import.meta.url), { type: 'module' });
      const copies = w.orig.map((c) => c.slice());
      const out = await new Promise<Float32Array[] | null>((res) => {
        worker.onmessage = (e: MessageEvent<Float32Array[]>) => { res(e.data); worker.terminate(); };
        worker.onerror = () => { res(null); worker.terminate(); };
        const job: EditJob = { channels: copies, startSample: Math.round(w.first * w.sampleRate), sampleRate: w.sampleRate, edits: this.edits, denoise: this.denoise };
        worker.postMessage(job, copies.map((c) => c.buffer));
      });
      if (!out || token !== this.editToken || w !== this.win) return null;
      chans = out;
    }
    this.edited = this.edits.length || this.denoise.length ? chans : null;
    const s: WaveSamples = { from: w.from, to: w.to, first: w.first, sampleRate: w.sampleRate, channels: chans };
    this.lanes.setSamples(s);
    this.syncBuffer();
    return s;
  }

  // ---------- spectral editing ----------

  private snapshot(): EditState {
    return { edits: this.edits.slice(), cuts: this.cuts.map((c) => [c[0], c[1]] as Cut), fin: { ...this.fin }, fout: { ...this.fout }, denoise: this.denoise.slice(), src: this.path };
  }

  /** Length on screen: the file without its cut-out time. */
  private get curDur(): number {
    return Math.max(0, this.duration - cutTotal(this.cuts));
  }

  /** The stretch shown: the clip's, else the whole sound. */
  private get lo(): number { return this.bound?.[0] ?? 0; }
  private get hi(): number { return this.bound ? Math.min(this.bound[1], this.curDur || this.bound[1]) : this.curDur; }

  /** Screen time → file time. */
  private o(t: number): number {
    return this.cuts.length ? toOrig(t, this.cuts) : t;
  }

  /** The playhead in screen time. */
  private now(): number {
    const t = this.media.currentTime || 0;
    return this.cuts.length ? toCur(t, this.cuts) : t;
  }

  /** A shape drawn on screen, in file times (edits are kept in file times so cuts never move them). */
  private toFile(sh: SpecShape): SpecShape {
    if (!this.cuts.length) return sh;
    if (sh.kind === 'rect') return { ...sh, t0: this.o(sh.t0), t1: this.o(sh.t1) };
    return { ...sh, pts: sh.pts.map(([t, y]) => [this.o(t), y] as [number, number]) };
  }

  private addEdit(op: SpecEdit['op'], shapes: SpecShape[]): void {
    if (!shapes.length) return;
    this.history.record(this.snapshot());
    this.edits = [...this.edits, { op, shapes: shapes.map((sh) => this.toFile(sh)) }];
    if (op === 'delete') { this.specSel = []; this.lanes.setSpecSelection([]); }
    this.editsChanged();
  }

  /**
   * Delete: the selection's sound is removed and the time stays — a frequency selection loses those
   * frequencies, a time selection becomes silent. Shift+Delete (`withTime`) also removes the time: it is cut out
   * and everything after moves earlier. For a video the picture is cut at the same time when saving, so sound and
   * picture stay together.
   */
  private deleteSelection(withTime = false): void {
    const spec = this.specSel.length > 0;
    // The time to act on: the time selection, or the time the frequency selection covers.
    const r: [number, number] | null = spec ? editTimes({ op: 'delete', shapes: this.specSel }) : this.selRange();
    if (!r || r[1] - r[0] < 0.001) return;
    const a = Math.max(0, r[0]), b = Math.min(this.curDur, r[1]);
    // Fixing a clip's sound for an editor keeps the length: Shift+Delete makes silence too.
    if (!withTime || this.editFor) {
      this.addEdit('delete', spec && !withTime ? this.specSel : [{ kind: 'rect', t0: a, t1: b, f0: 0, f1: 1e6 }]);
    } else {
      this.history.record(this.snapshot());
      this.cuts = mergeCuts([...this.cuts, [this.o(a), this.o(b)]]);
      this.lanes.setCuts(this.cuts);
      this.seek(a);
      this.setView(this.viewStart, this.viewLen);
      this.editsChanged();
    }
    this.specSel = [];
    this.lanes.setSpecSelection([]);
    this.sel = null;
    this.lanes.setSelection(null);
    this.renderSelInfo();
    this.renderAside();
  }

  private clearEdits(): void {
    if (!this.edits.length && !this.cuts.length && !this.denoise.length) return;
    this.history.record(this.snapshot());
    this.edits = [];
    this.denoise = [];
    this.cuts = [];
    this.lanes.setCuts([]);
    this.setView(this.viewStart, this.viewLen);
    this.editsChanged();
  }

  private editsChanged(): void {
    this.lanes.setEdits(this.edits);
    void this.showWindow();
    this.renderAside();
    this.renderTransport();
  }

  private undoRedo(which: 'undo' | 'redo'): void {
    const s = which === 'undo' ? this.history.undo(this.snapshot()) : this.history.redo(this.snapshot());
    if (!s) { toast(which === 'undo' ? 'Nothing to undo.' : 'Nothing to redo.', 1600); return; }
    this.denoise = s.denoise;
    if (s.src !== this.path) { void this.showSource(s.src, s); return; }
    this.fin = s.fin;
    this.fout = s.fout;
    this.lanes.setFades(s.fin, s.fout);
    this.edits = s.edits;
    if (JSON.stringify(s.cuts) !== JSON.stringify(this.cuts)) {
      this.cuts = s.cuts;
      this.lanes.setCuts(s.cuts);
      this.setView(this.viewStart, this.viewLen);
    }
    this.editsChanged();
  }

  /**
   * While playing with edits: the edited sound for the part read in plays from memory instead of the file
   * (the file keeps running silently, so the playhead stays right). Elsewhere the file plays as it is.
   */
  private syncBuffer(): void {
    const v = this.media, w = this.win, e = this.edited;
    if (v.paused || !w || !e) { this.meter.stopBuffer(); return; }
    const t = v.currentTime || 0, end = w.first + e[0].length / w.sampleRate;
    if (t < w.first || t >= end - 0.02) { this.meter.stopBuffer(); return; }
    this.meter.playBuffer(e, w.sampleRate, t - w.first);
  }

  /**
   * Shows another sound in place of the one shown (a working copy, or back to one before it): the view, zoom and
   * Undo history stay; `s` is the state that goes with it.
   */
  private async showSource(path: string, s: EditState, select: [number, number] | null = null): Promise<void> {
    const token = ++this.token;
    this.media.pause();
    this.path = path;
    this.data = null;
    this.win = null;
    this.edited = null;
    this.meter.stopBuffer();
    this.fin = s.fin; this.fout = s.fout; this.edits = s.edits; this.denoise = s.denoise; this.cuts = s.cuts;
    this.lanes.setFades(s.fin, s.fout);
    this.lanes.setCuts(s.cuts);
    this.lanes.setEdits(s.edits);
    this.lanes.setData(null);
    this.media.src = api.mediaUrl(path);
    await new Promise<void>((res) => { this.media.onloadedmetadata = () => res(); this.media.onerror = () => res(); setTimeout(res, 4000); });
    if (token !== this.token) return;
    // A video keeps its picture's length (its sound may end sooner); a sound file is as long as its copy.
    if (!this.isVideo && Number.isFinite(this.media.duration) && this.media.duration > 0) this.duration = this.media.duration;
    this.sel = select ? { a: select[0], b: select[1] } : null;
    this.lanes.setSelection(this.sel);
    this.setView(this.viewStart, this.viewLen);
    this.renderTransport();
    this.renderAside();
    await this.loadAnalysis(token);
  }

  /** Esc: back to the Organizer, or (fixing a clip's sound) Cancel. */
  /**
   * Back (and Esc): to the gallery; opened from an editor, back to it — with changes made, it asks first: Keep changes
   * (as Done), Discard (as Cancel) or Cancel (stay).
   */
  private async leave(): Promise<void> {
    const f = this.editFor;
    if (!f) { this.host.backToOrganizer(); return; }
    if (this.forBusy) return;
    if (JSON.stringify(this.fixNow()) === this.forStart) { void this.finishFor(false); return; }
    const pick = await choiceDialog('Keep the sound changes?', `The sound for ${f.from} was changed.`,
      [['Cancel', null], ['Discard', 'discard'], ['Keep changes', 'keep']] as Array<[string, 'keep' | 'discard' | null]>);
    if (pick && this.editFor === f) void this.finishFor(pick === 'keep');
  }

  /** The fix as it is now. */
  private fixNow(): SoundFix {
    const f = this.editFor!;
    return { orig: f.orig, ...(this.path !== this.orig ? { base: this.path } : {}), edits: this.edits, denoise: this.denoise, fin: this.fin, fout: this.fout };
  }

  /**
   * Opens a clip's sound for an editor: its file with the fix made before, zoomed to the stretch the clip uses
   * (selected), the length locked; Done / Cancel go back.
   */
  async openFor(f: EditFor): Promise<void> {
    await this.open(f.orig);
    this.editFor = f;
    if (f.mic) this.mini.set(f.mic.video, f.mic.offset, f.mic.name);
    const fix = f.fix;
    const s: EditState = { edits: fix?.edits ?? [], cuts: [], fin: fix?.fin ?? NO_FADE, fout: fix?.fout ?? NO_FADE, denoise: fix?.denoise ?? [], src: fix?.base ?? f.orig };
    if (fix?.base) await this.showSource(fix.base, s);
    else { this.fin = s.fin; this.fout = s.fout; this.lanes.setFades(s.fin, s.fout); this.edits = s.edits; this.denoise = s.denoise; this.editsChanged(); }
    this.history.clear();
    this.forStart = JSON.stringify(this.fixNow());
    // Only the clip's stretch: nothing before or after it is shown or played; nothing is selected at first.
    const a = Math.max(0, f.range[0]), b = Math.max(a + 0.05, f.range[1]);
    this.bound = [a, b];
    this.lanes.setBounds(this.bound);
    this.setView(a, b - a);
    this.sel = null;
    this.lanes.setSelection(null);
    this.seek(a);
    this.render();
  }

  /** Done (`use`) or Cancel while fixing a clip's sound for an editor. */
  private async finishFor(use: boolean): Promise<void> {
    const f = this.editFor;
    if (!f || this.forBusy) return;
    this.media.pause();
    const fix = this.fixNow();
    if (!use || JSON.stringify(fix) === this.forStart) { this.editFor = null; f.done(null); return; }
    if (!fixChanged(fix)) { this.editFor = null; f.done({ path: f.orig, fix: null }); return; }
    this.forBusy = true;
    this.render();
    const working = this.path !== this.orig && !fix.base?.includes('sound-fixes') ? this.path : undefined;
    const r = await api.soundFix({ fix, seconds: this.duration, ...(working ? { working } : {}) });
    this.forBusy = false;
    if (!r.ok || !r.path || !r.fix) { toast(r.error ?? 'FFmpeg could not write the sound.', 3200); this.render(); return; }
    this.editFor = null;
    f.done({ path: r.path, fix: r.fix });
  }

  /** What the right-click menu needs from the tool. */
  private editHost(): ConstructorParameters<typeof AudioEdits>[0] {
    return {
      path: () => this.path, orig: () => this.orig, isVideo: () => this.isVideo, locked: () => !!this.editFor,
      channels: () => ((this.data?.channels ?? 1) >= 2 ? 2 : 1),
      curDur: () => this.curDur, now: () => this.now(), o: (t) => this.o(t), selRange: () => this.selRange(),
      whole: () => [this.lo, this.hi],
      setSel: (r) => { this.sel = r ? { a: r[0], b: r[1] } : null; this.lanes.setSelection(this.sel); this.renderSelInfo(); this.renderAside(); },
      state: () => ({ edits: this.edits, denoise: this.denoise, cuts: this.cuts }),
      deleteSelection: (withTime) => this.deleteSelection(withTime),
      addCuts: (cuts) => {
        this.history.record(this.snapshot());
        this.cuts = mergeCuts([...this.cuts, ...cuts]);
        this.lanes.setCuts(this.cuts);
        this.seek(0);
        this.setView(0, this.curDur);
        this.editsChanged();
      },
      addDenoise: (op) => { this.history.record(this.snapshot()); this.denoise = [...this.denoise, op]; this.editsChanged(); },
      useWork: async (path, select) => {
        this.history.record(this.snapshot());
        // The edits and DeNoise are in the copy now; a video keeps its cut-out time (its picture is cut when saving).
        await this.showSource(path, { ...this.snapshot(), edits: [], denoise: [], cuts: this.isVideo ? this.cuts : [], src: path }, select);
        if (select) this.seek(select[0]);
      },
      saveRequest: () => this.saveRequest(),
    };
  }

  private async loadFacts(token: number): Promise<void> {
    const meta = await api.metadata(this.orig).catch(() => null);
    if (token !== this.token || !meta) return;
    const audio = meta.groups.find((g) => /audio/i.test(g.title));
    const want = ['Codec', 'Sample rate', 'Channels', 'Bit depth', 'Bitrate'];
    this.facts = (audio?.rows ?? []).filter(([k]) => want.includes(k));
    this.renderAside();
  }

  private showStatus(text: string): void {
    this.status.textContent = text;
    this.status.classList.remove('hidden');
  }

  // ---------- view, zoom, playback ----------

  private setView(start: number, len: number): void {
    const lo = this.lo, d = Math.max(MIN_LEN, (this.hi - lo) || 1);
    this.viewLen = Math.max(MIN_LEN, Math.min(d, len));
    this.viewStart = Math.max(lo, Math.min(lo + d - this.viewLen, start));
    this.applyView();
  }

  private applyView(): void {
    this.lanes.setView(this.viewStart, this.viewLen);
    this.lanes.setTime(this.now());
  }

  /** dir > 0 zooms in; around `at` (or the playhead). */
  private zoom(dir: number, at?: number): void {
    this.zoomBy(dir > 0 ? 0.5 : 2, at);
  }

  /** factor < 1 zooms in; the time under `at` (or the playhead) stays where it is. */
  private zoomBy(factor: number, at?: number): void {
    const t = at ?? this.now();
    const len = Math.max(MIN_LEN, Math.min((this.hi - this.lo) || this.viewLen, this.viewLen * factor));
    const f = this.viewLen ? (t - this.viewStart) / this.viewLen : 0.5;
    this.setView(t - f * len, len);
  }

  private setTool(t: AudioToolMode): void {
    // The spectral tools work on the frequency view: picking one shows it.
    if (SPECTRAL_TOOLS.includes(t) && this.mode !== 'spectral') this.setMode('spectral');
    this.tool = t;
    this.lanes.setTool(t);
    this.renderTransport();
  }

  // ---------- fades (A7–A9) ----------

  private clearFades(): void {
    this.history.record(this.snapshot());
    this.fin = NO_FADE;
    this.fout = NO_FADE;
    this.lanes.setFades(NO_FADE, NO_FADE);
    this.renderAside();
  }

  /** A new file next to the original with the fades and edits (never overwrites; runs in the export queue). */
  /** Anything to save: fades, edits, DeNoise, cut-out time, or a working copy. */
  private get changed(): boolean {
    return !!(this.fin.len || this.fout.len || this.edits.length || this.cuts.length || this.denoise.length || this.path !== this.orig);
  }

  private saveRequest(): ExportRequest {
    const base = splitExt(name(this.orig)).base, edited = this.edits.length || this.cuts.length || this.denoise.length || this.path !== this.orig;
    return {
      source: this.orig, kind: 'audioFade', segments: [{ start: 0, end: this.curDur }], name: `${base}_${edited ? 'edit' : 'fade'}`,
      save: 'exact', format: 'same', fadeIn: this.fin.len, fadeOut: this.fout.len, fadeInCurve: this.fin.curve, fadeOutCurve: this.fout.curve,
      volume: 1, mute: false, rotate: 0, spectral: this.edits, cuts: this.cuts, denoise: this.denoise,
      ...(this.path !== this.orig ? { soundFrom: this.path } : {}),
    };
  }

  private async saveNew(): Promise<void> {
    if (!this.path || !this.changed) return;
    if (!ffmpeg().found) { toast('Install FFmpeg to use this feature.'); openFfmpegSetup(); return; }
    const r = await api.exportAdd([this.saveRequest()]);
    if (r.items.length) toast(`Saving ${name(r.items[0].outPath)}…`, 2600);
    else toast(r.error ?? 'Could not save.', 4000);
  }

  private zoomToSelection(): void {
    if (!this.sel) return;
    const a = Math.min(this.sel.a, this.sel.b), b = Math.max(this.sel.a, this.sel.b);
    const pad = (b - a) * 0.05;
    this.setView(a - pad, b - a + pad * 2);
  }

  private seek(t: number): void {
    this.media.currentTime = this.o(Math.max(this.lo, Math.min(this.hi, t)));
    this.onTime(true);
  }

  private selRange(): [number, number] | null {
    return this.sel ? [Math.min(this.sel.a, this.sel.b), Math.max(this.sel.a, this.sel.b)] : null;
  }

  /** Space: with a selection, plays just the selection (as decided); otherwise from the playhead. */
  private togglePlay(): void {
    const v = this.media;
    if (!v.paused) { v.pause(); return; }
    const r = this.selRange();
    const now = this.now();
    if (r) {
      if (now < r[0] || now >= r[1] - 0.01) this.seek(r[0]);
      this.stopAt = r[1];
    } else {
      this.stopAt = this.bound ? this.hi : null;
      if (now >= this.hi - 0.05 || now < this.lo) this.seek(this.lo);
    }
    void v.play();
  }

  private stop(): void {
    this.media.pause();
    const r = this.selRange();
    this.seek(r ? r[0] : this.lo);
  }

  private onTime(force = false): void {
    if (!this.path) return;
    const v = this.media;
    // Playing over cut-out time: jump over it (just before it starts, so none of it is heard).
    if (!v.paused && this.cuts.length) {
      const o = v.currentTime || 0;
      const c = cutAt(o + 0.025, this.cuts) ?? cutAt(o, this.cuts);
      if (c) v.currentTime = c[1];
    }
    let t = this.now();
    if (this.stopAt !== null && t >= this.stopAt) {
      const r = this.selRange();
      if (this.loop && r) { this.seek(r[0]); t = r[0]; }
      else if (this.loop && this.bound) { this.seek(this.lo); t = this.lo; }
      else { v.pause(); this.stopAt = null; if (r) { this.seek(r[0]); t = r[0]; } }
    }
    // Page along with the playhead when it leaves the visible range (zoomed in).
    if ((force || !v.paused) && this.viewLen < this.hi - this.lo && (t < this.viewStart || t > this.viewStart + this.viewLen)) {
      this.setView(force ? t - this.viewLen / 2 : t, this.viewLen);
    }
    // Playing into or out of the part read in: switch between the edited sound and the file.
    if (!v.paused && this.edited && this.win) {
      const end = this.win.first + this.edited[0].length / this.win.sampleRate, o = v.currentTime || 0;
      const inside = o >= this.win.first && o < end - 0.02;
      if (inside !== this.meter.playingBuffer) this.syncBuffer();
    }
    this.lanes.setTime(t);
    this.mini.sync(v.currentTime || 0, !v.paused, v.playbackRate);
    this.timeBig.textContent = clockMs(Math.max(0, t - this.lo));
    this.meter.setGain(this.fin.len || this.fout.len ? fadeGain(t, this.curDur, this.fin, this.fout) : 1);
  }

  // ---------- rendering ----------

  private render(): void {
    const has = !!this.path;
    this.empty.classList.toggle('hidden', has);
    this.body.classList.toggle('hidden', !has);
    const back = backButton('the gallery', 'audio.back', () => this.host.backToOrganizer());
    if (!has) {
      fill(this.header, back, h('div', null, h('div', { class: 'muted vt-crumb' }, 'Tools › Audio'), h('h1', null, 'No file open')));
      fill(this.empty, h('div', { class: 'tool-card' }, h('div', { class: 'tool-title' }, 'Open a file'),
        h('button', { class: 'btn accent', style: { marginTop: '16px' }, onClick: () => void this.pickFile() }, 'Choose a file…')));
      return;
    }
    // Fixing a clip's sound for an editor: the top bar is green, with Done — back to ….
    this.header.classList.toggle('at-for', !!this.editFor);
    if (this.editFor) fill(this.header, ...editForHeader(this.editFor, this.forBusy, () => void this.leave(), () => void this.finishFor(false), () => void this.finishFor(true)));
    else fill(this.header, back,
      h('div', { style: { minWidth: '0' } }, h('div', { class: 'muted vt-crumb' }, 'Tools › Audio'), h('h1', { class: 'ell', title: this.orig }, name(this.orig))),
      h('span', { class: 'spacer' }),
      h('button', { class: 'btn', onClick: () => void this.pickFile() }, 'Open another…'));
    this.renderTransport();
    this.renderAside();
    this.applyView();
  }

  private setMode(m: AudioView): void {
    this.mode = m;
    if (m !== 'spectral' && SPECTRAL_TOOLS.includes(this.tool)) { this.tool = 'select'; this.lanes.setTool('select'); }
    this.lanes.setMode(m);
    this.applyView();
    this.render();
  }

  private async pickFile(): Promise<void> {
    const p = await api.pickAudioFile();
    if (p) await this.open(p);
  }

  private renderTransport(): void {
    const v = this.media;
    const b = (glyph: IconName, label: string, run: () => void, opts: { pressed?: boolean; disabled?: boolean; cls?: string } = {}) =>
      h('button', { class: `at-tbtn ${opts.cls ?? ''}`, 'aria-label': label, title: label, 'aria-pressed': opts.pressed === undefined ? undefined : String(opts.pressed), disabled: opts.disabled, onClick: run }, icon(glyph, 16));
    fill(this.transport,
      this.timeBig,
      this.selInfo,
      h('span', { class: 'spacer' }),
      h('div', { class: 'at-tgroup' },
        b('stop', 'Stop', () => this.stop()),
        b(v.paused ? 'play' : 'pause', withKey(v.paused ? (this.sel ? 'Play selection' : 'Play') : 'Pause', 'audio.play'), () => this.togglePlay(), { cls: 'play' }),
        b('toStart', withKey('Go to start', 'audio.home'), () => this.seek(this.selRange()?.[0] ?? this.lo)),
        b('rewind', withKey('Back 1 second', 'audio.secBack'), () => this.seek(this.now() - 1)),
        b('ffwd', withKey('Forward 1 second', 'audio.secFwd'), () => this.seek(this.now() + 1)),
        b('toEnd', withKey('Go to end', 'audio.end'), () => this.seek(this.selRange()?.[1] ?? this.hi)),
        b('loop', withKey('Loop playback', 'audio.loop'), () => { this.loop = !this.loop; this.renderTransport(); }, { pressed: this.loop })),
      h('span', { class: 'spacer' }),
      h('div', { class: 'at-tgroup', role: 'group', 'aria-label': 'Tool' },
        b('timeSel', withKey('Time selection', 'audio.toolSelect'), () => this.setTool('select'), { pressed: this.tool === 'select' }),
        b('hand', withKey('Hand tool', 'audio.toolHand'), () => this.setTool('hand'), { pressed: this.tool === 'hand' }),
        b('marquee', withKey('Marquee selection', 'audio.toolMarquee'), () => this.setTool('marquee'), { pressed: this.tool === 'marquee' }),
        b('lasso', withKey('Lasso selection', 'audio.toolLasso'), () => this.setTool('lasso'), { pressed: this.tool === 'lasso' }),
        b('brush', withKey('Paintbrush selection', 'audio.toolBrush'), () => this.setTool('brush'), { pressed: this.tool === 'brush' }),
        b('heal', withKey('Spot healing brush', 'audio.toolHeal'), () => this.setTool('heal'), { pressed: this.tool === 'heal' })),
      // Delete the selection: the sound only, or the sound and its time.
      h('div', { class: 'at-tgroup', role: 'group', 'aria-label': 'Delete' },
        b('trash', withKey('Delete the selected sound; the time stays', 'audio.silence'), () => this.deleteSelection(), { disabled: !this.hasSelection(), cls: 'del' }),
        b('scissors', withKey(this.isVideo ? 'Delete the selected sound and its time; the picture is cut too' : 'Delete the selected sound and its time', 'audio.deleteTime'),
          () => this.deleteSelection(true), { disabled: !this.hasSelection() || !!this.editFor, cls: 'del-time' })),
      h('div', { class: 'at-tgroup' },
        b('undo', withKey('Undo', 'audio.undo'), () => this.undoRedo('undo'), { disabled: !this.history.canUndo }),
        b('redo', withKey('Redo', 'audio.redo'), () => this.undoRedo('redo'), { disabled: !this.history.canRedo })),
      h('div', { class: 'at-tgroup' },
        b('zoomIn', withKey('Zoom in', 'audio.zoomIn'), () => this.zoom(1)),
        b('zoomOut', withKey('Zoom out', 'audio.zoomOut'), () => this.zoom(-1)),
        b('zoomSel', 'Zoom to selection', () => this.zoomToSelection(), { disabled: !this.sel }),
        b('zoomFull', withKey(this.bound ? 'Show the whole clip' : 'Show the whole file', 'audio.zoomAll'), () => this.setView(this.lo, this.hi - this.lo))));
    this.renderSelInfo();
    this.onTime();
  }

  private hasSelection(): boolean {
    return this.specSel.length > 0 || !!this.selRange();
  }

  private renderSelInfo(): void {
    const r = this.selRange();
    for (const del of this.transport.querySelectorAll<HTMLButtonElement>('.at-tbtn.del, .at-tbtn.del-time')) del.disabled = !this.hasSelection() || (!!this.editFor && del.classList.contains('del-time'));
    this.selInfo.textContent = r ? `Selection ${clockMs(r[0] - this.lo)} – ${clockMs(r[1] - this.lo)} · ${clockMs(r[1] - r[0])}` : '';
    const zs = this.transport.querySelector<HTMLButtonElement>('button[aria-label="Zoom to selection"]');
    if (zs) zs.disabled = !r;
    const play = this.transport.querySelector<HTMLButtonElement>('.at-tbtn.play');
    if (play && this.media.paused) { play.title = withKey(r ? 'Play selection' : 'Play', 'audio.play'); play.setAttribute('aria-label', play.title); }
  }

  private renderAside(): void {
    if (!this.path) return;
    const d = this.data;
    const rows: Array<[string, string]> = [
      [this.bound ? 'Clip length' : 'Length', this.duration ? clockMs(this.hi - this.lo) : '—'],
      ...this.facts,
      ['Peak', d && Number.isFinite(d.peakDb) ? `${d.peakDb.toFixed(1)} dBFS` : '—'],
      ['Average (RMS)', d && Number.isFinite(d.rmsDb) ? `${d.rmsDb.toFixed(1)} dBFS` : '—'],
    ];
    const floorText = h('span', { class: 'mono muted' }, `${this.floor}%`);
    const fadeText = (f: Fade) => (f.len > 0 ? `${f.len.toFixed(3)} s · ${CURVE_NAMES[f.curve + 2]}` : '—');
    const hasFade = this.fin.len > 0 || this.fout.len > 0;
    const parts: Record<AudioPanel, Child> = {
      sound: h('section', { class: 'vt-sec' }, h('div', { class: 'section-label' }, 'Sound'),
        h('div', { class: 'kv' }, rows.map(([k, v]) => [h('div', null, k), h('div', { class: 'ell', title: v }, v)]))),
      fades: h('section', { class: 'vt-sec' }, h('div', { class: 'row-between' }, h('div', { class: 'section-label' }, 'Fades'),
        hasFade ? h('button', { class: 'link-btn', onClick: () => this.clearFades() }, 'Clear') : null),
        h('div', { class: 'kv' }, h('div', null, 'Fade in'), h('div', { class: 'mono' }, fadeText(this.fin)), h('div', null, 'Fade out'), h('div', { class: 'mono' }, fadeText(this.fout)))),
      edits: h('section', { class: 'vt-sec' }, h('div', { class: 'row-between' }, h('div', { class: 'section-label' }, 'Edits'),
        this.edits.length || this.cuts.length || this.denoise.length ? h('button', { class: 'link-btn', onClick: () => this.clearEdits() }, 'Clear') : null),
        h('div', { class: 'kv' },
          h('div', null, 'Removed'), h('div', { class: 'mono' }, String(this.edits.filter((e) => e.op === 'delete').length)),
          h('div', null, 'Healed'), h('div', { class: 'mono' }, String(this.edits.filter((e) => e.op === 'heal').length)),
          h('div', null, 'Cut out'), h('div', { class: 'mono' }, this.cuts.length ? `${clockMs(cutTotal(this.cuts))}` : '0'),
          h('div', null, 'DeNoised'), h('div', { class: 'mono' }, String(this.denoise.length))),
        this.tool === 'brush' || this.tool === 'heal' ? h('label', { class: 'vt-slider at-brush' },
          h('span', { class: 'row-between' }, h('span', null, 'Brush size'), h('span', { class: 'mono muted' }, `${this.brushPx} px`)),
          h('input', {
            type: 'range', min: '4', max: '80', step: '1', value: String(this.brushPx), 'aria-label': 'Brush size',
            onInput: (e: Event) => { this.brushPx = Number((e.target as HTMLInputElement).value); this.lanes.setBrush(this.brushPx); this.renderAside(); },
          })) : null),
      save: h('section', { class: 'vt-sec' },
        h('button', { class: 'btn accent at-savefade', disabled: !this.changed || !this.data, title: 'Save a new file with the fades and edits', onClick: () => void this.saveNew() }, 'Save as new file')),
      view: this.mode === 'spectral' ? [
        h('section', { class: 'vt-sec' }, h('div', { class: 'section-label' }, 'Frequency scale'),
          h('div', { class: 'fp-choice', role: 'group', 'aria-label': 'Frequency scale', style: { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' } },
            ([['linear', 'Linear'], ['log', 'Log']] as const).map(([id, label]) => h('button', {
              'aria-pressed': String(this.scale === id), onClick: () => { this.scale = id; this.lanes.setScale(id); this.renderAside(); },
            }, label)))),
        h('section', { class: 'vt-sec' },
          h('label', { class: 'vt-slider' }, h('span', { class: 'row-between' }, h('span', null, 'Hide quiet sounds'), floorText),
            h('input', {
              type: 'range', min: '0', max: '90', step: '1', value: String(this.floor), 'aria-label': 'Hide quiet sounds',
              onInput: (e: Event) => { this.floor = Number((e.target as HTMLInputElement).value); floorText.textContent = `${this.floor}%`; this.lanes.setFloor(this.floor); },
            }))),
        h('section', { class: 'vt-sec' }, h('div', { class: 'section-label' }, 'Level'),
          h('div', { class: 'at-scale', style: { background: HEAT_CSS }, 'aria-hidden': 'true' }),
          h('div', { class: 'row-between mono muted', style: { fontSize: '11px' } }, h('span', null, 'quiet'), h('span', null, 'loud'))),
      ] : null,
    };
    const shown = this.panel === 'view' && this.mode !== 'spectral' ? null : this.panel;
    fill(this.panelEl, shown ? parts[shown] : null);
    this.aside.classList.toggle('hidden', !shown && !this.mini.shown);
    fill(this.railSlot, audioRail(this.mode, this.panel, (m) => this.setMode(m), (p) => { this.panel = p; this.renderAside(); }));
    this.aside.querySelectorAll<HTMLInputElement>('input[type="range"]').forEach(syncRange);
  }

  /** Keys (Help › Keyboard shortcuts says which key does what). */
  private onKey(e: KeyboardEvent): void {
    if (isTyping(e.target)) return;
    const id = shortcut('audio', e);
    if (!id) return;
    if (this.path && (id === 'audio.undo' || id === 'audio.redo')) { e.preventDefault(); this.undoRedo(id === 'audio.undo' ? 'undo' : 'redo'); return; }
    // The right-click menu's keys: Ctrl+A / X / C / V / T, Shift+P …
    if (this.path && this.data && this.ed.key(id, e)) return;
    if (!this.path) { if (id === 'audio.back') this.leave(); return; }
    const t = this.now();
    const keys: Record<string, () => void> = {
      'audio.play': () => this.togglePlay(),
      'audio.stepBack': () => this.seek(t - 0.1),
      'audio.stepFwd': () => this.seek(t + 0.1),
      'audio.secBack': () => this.seek(t - 1),
      'audio.secFwd': () => this.seek(t + 1),
      'audio.home': () => this.seek(this.selRange()?.[0] ?? this.lo),
      'audio.end': () => this.seek(this.selRange()?.[1] ?? this.hi),
      'audio.zoomIn': () => this.zoom(1),
      'audio.zoomOut': () => this.zoom(-1),
      'audio.zoomAll': () => this.setView(this.lo, this.hi - this.lo),
      'audio.loop': () => { this.loop = !this.loop; this.renderTransport(); },
      'audio.toolSelect': () => this.setTool('select'),
      'audio.toolHand': () => this.setTool('hand'),
      'audio.toolMarquee': () => this.setTool('marquee'),
      'audio.toolLasso': () => this.setTool('lasso'),
      'audio.toolBrush': () => this.setTool('brush'),
      'audio.toolHeal': () => this.setTool('heal'),
      'audio.silence': () => this.deleteSelection(false),
      'audio.deleteTime': () => this.deleteSelection(true),
      // Esc: the spectral selection first, then the time selection, then back to the Organizer.
      'audio.back': () => {
        if (this.specSel.length) { this.specSel = []; this.lanes.setSpecSelection([]); this.renderAside(); }
        else if (this.sel) { this.sel = null; this.lanes.setSelection(null); this.renderSelInfo(); }
        else this.leave();
      },
    };
    if (!keys[id]) return;
    keys[id]();
    e.preventDefault();
  }
}
