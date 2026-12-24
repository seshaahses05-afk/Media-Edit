// The Audio tool's right-click menu: Select All,
// Deselect All, Cut, Copy, Paste, Mix Paste…, Delete, Crop, Silence, Reverse, Copy to New, Capture Noise Print, DeNoise…. Copy keeps
// the copied sound as a WAV in the app's temporary folder (kept while the app is open, for other files too); Paste and
// Mix Paste make a working copy of the sound with it put in (services/ffmpeg/audio-work.ts). Each change is one Undo step.
import { applyDenoise, mergePrints, noisePrint, type DenoiseOp, type NoisePrint } from '../../../core/audio/denoise.js';
import { CLIP_MAX, type PasteOp } from '../../../core/audio/paste.js';
import { applyEdits, type SpecEdit } from '../../../core/audio/spectral-edit.js';
import type { Cut } from '../../../core/audio/timeline.js';
import { splitExt } from '../../../core/edit/names.js';
import type { ExportRequest } from '../../../shared/types.js';
import { api } from '../../api.js';
import { showContextMenu } from '../../components/context-menu.js';
import type { MenuEntry } from '../../components/menubar.js';
import { openModal, toast } from '../../components/modal.js';
import { h } from '../../lib/dom.js';
import { ffmpeg } from '../../lib/ffmpeg-state.js';
import { keysOf } from '../../lib/shortcuts.js';
import { syncRange } from '../../lib/range-fill.js';
import { openDenoiseDialog } from './denoise-dialog.js';

export interface AudioEditHost {
  /** The sound shown (the original, or its working copy), the original, and whether it is a video. */
  path(): string; orig(): string; isVideo(): boolean;
  /** Opened from an editor: the length may not change. */
  locked(): boolean;
  channels(): 1 | 2;
  /** Length on screen, the playhead, and screen time → time in the sound shown. */
  curDur(): number; now(): number; o(t: number): number;
  /** The stretch shown, screen time: the whole sound, or the clip's stretch when opened from an editor. */
  whole(): [number, number];
  selRange(): [number, number] | null;
  setSel(r: [number, number] | null): void;
  state(): { edits: SpecEdit[]; denoise: DenoiseOp[]; cuts: Cut[] };
  deleteSelection(withTime: boolean): void;
  /** More cut-out time (file seconds); one Undo step. */
  addCuts(cuts: Cut[]): void;
  addDenoise(op: DenoiseOp): void;
  /** A working copy was made: show it (one Undo step), with `select` selected; a video keeps its cut-out time. */
  useWork(path: string, select: [number, number] | null): Promise<void>;
  /** The Save as new file request as it is now (fades left out by the caller). */
  saveRequest(): ExportRequest;
}

/** Kept while the app is open: the copied sound and the noise print, for any file. */
let clip: { path: string; seconds: number } | null = null;
let print: NoisePrint | null = null;
let listening = false;

const fmt = (s: number) => `${s.toFixed(s < 10 ? 2 : 1)} s`;

/** The sound shown between screen times a … b (at most 60 s), with the edits and DeNoise as heard. */
export async function readEdited(h0: AudioEditHost, a: number, b: number): Promise<{ channels: Float32Array[]; sampleRate: number; first: number } | null> {
  const from = h0.o(a), len = Math.min(60, Math.max(0.05, h0.o(b) - from)), ch = h0.channels();
  const r = await api.audioPcm(h0.path(), from, len, ch).catch(() => null);
  if (!r) return null;
  const frames = Math.floor(r.data.length / ch), channels = Array.from({ length: ch }, () => new Float32Array(frames));
  for (let i = 0; i < frames; i++) for (let c = 0; c < ch; c++) channels[c][i] = r.data[i * ch + c] / 32768;
  const { edits, denoise } = h0.state(), first = Math.round(from * r.sampleRate);
  if (edits.length) applyEdits(channels, first, r.sampleRate, edits);
  if (denoise.length) applyDenoise(channels, first, r.sampleRate, denoise);
  return { channels, sampleRate: r.sampleRate, first: from };
}

export class AudioEdits {
  constructor(private readonly h: AudioEditHost) {
    if (!listening) { listening = true; api.onAudioWorkProgress((f) => { if (f < 1) toast(`Working… ${Math.round(f * 100)}%`, 4000); }); }
  }

  /** The clipboard's file (kept when another file is opened). */
  static keep(): string[] { return clip ? [clip.path] : []; }

  menu(e: MouseEvent): void {
    const sel = this.h.selRange(), has = !!sel && sel[1] - sel[0] > 0.001, ff = ffmpeg().found;
    const items: MenuEntry[] = [
      { label: 'Select All', keys: keysOf('audio.selectAll'), run: () => this.h.setSel(this.h.whole()) },
      { label: 'Deselect All', keys: keysOf('audio.deselect'), disabled: !sel, run: () => this.h.setSel(null) },
      'separator',
      { label: 'Cut', keys: keysOf('audio.cut'), disabled: !has || !ff, run: () => void this.cut() },
      { label: 'Copy', keys: keysOf('audio.copy'), disabled: !has || !ff, run: () => void this.copy() },
      { label: 'Paste', keys: keysOf('audio.paste'), disabled: !clip || !ff, run: () => void this.paste(null) },
      { label: 'Mix Paste…', keys: keysOf('audio.mixPaste'), disabled: !clip || !ff, run: () => this.mixPaste() },
      { label: 'Delete', keys: keysOf('audio.deleteTime'), disabled: !has, run: () => this.h.deleteSelection(true) },
      'separator',
      { label: 'Crop', keys: keysOf('audio.crop'), disabled: !has || this.h.locked(), run: () => this.crop() },
      { label: 'Silence', keys: keysOf('audio.silence'), disabled: !has, run: () => this.h.deleteSelection(false) },
      { label: 'Reverse', disabled: !ff, run: () => void this.reverse() },
      { label: 'Copy to New', keys: keysOf('audio.copyToNew'), disabled: !has || !ff, run: () => void this.copyToNew() },
      'separator',
      { label: 'Capture Noise Print', keys: keysOf('audio.noisePrint'), disabled: !has || !ff, run: () => void this.capture(false) },
      // A26: more stretches of the same noise make a better print (crowd talk rises and falls).
      { label: 'Add to Noise Print', disabled: !has || !ff || !print, run: () => void this.capture(true) },
      { label: print ? `DeNoise… (noise print ${fmt(print.seconds ?? 0)})` : 'DeNoise…', disabled: !print || !ff, run: () => void this.denoise() },
    ];
    showContextMenu(e, items);
  }

  /** Keys (`id`: the key's action): true when it was one of the menu's. */
  key(id: string, e: KeyboardEvent): boolean {
    const sel = this.h.selRange();
    const run = (f: () => void) => { e.preventDefault(); f(); return true; };
    if (id === 'audio.selectAll') return run(() => this.h.setSel(this.h.whole()));
    if (id === 'audio.deselect') return run(() => this.h.setSel(null));
    if (id === 'audio.cut' && sel) return run(() => void this.cut());
    if (id === 'audio.copy' && sel) return run(() => void this.copy());
    if (id === 'audio.paste') return run(() => void this.paste(null));
    if (id === 'audio.mixPaste') return run(() => this.mixPaste());
    if (id === 'audio.crop' && sel && !this.h.locked()) return run(() => this.crop());
    if (id === 'audio.copyToNew' && sel) return run(() => void this.copyToNew());
    if (id === 'audio.noisePrint' && sel) return run(() => void this.capture(false));
    return false;
  }

  /** The copied stretch (screen time), or null with a message. */
  private range(): [number, number] | null {
    const r = this.h.selRange();
    if (!r || r[1] - r[0] < 0.001) return null;
    if (!ffmpeg().found) { toast('Install FFmpeg to use this feature.', 2600); return null; }
    return r;
  }

  async copy(): Promise<boolean> {
    const r = this.range();
    if (!r) return false;
    if (r[1] - r[0] > CLIP_MAX) { toast(`Up to ${CLIP_MAX / 60} minutes can be copied at a time.`, 2800); return false; }
    // The stretch as heard: on the screen's clock, so the cut-out time is left out.
    const res = await this.work({ kind: 'range', from: r[0], to: r[1] }, true);
    if (!res) return false;
    clip = { path: res, seconds: r[1] - r[0] };
    toast(`Copied ${fmt(clip.seconds)}.`, 1600);
    return true;
  }

  private async cut(): Promise<void> {
    if (await this.copy()) this.h.deleteSelection(true);
  }

  /** Paste: put in at the playhead (the sound after it moves later); in a video, over the sound there. */
  async paste(gain: number | null): Promise<void> {
    if (!clip) { toast('Nothing is copied.', 1600); return; }
    if (!ffmpeg().found) { toast('Install FFmpeg to use this feature.', 2600); return; }
    // A video, or a sound fixed for an editor, keeps its length: Paste writes over the sound there.
    const at = this.h.now(), video = this.h.isVideo() || this.h.locked();
    const op: PasteOp = gain !== null ? { kind: 'mix', at: video ? this.h.o(at) : at, gain } : video ? { kind: 'replace', at: this.h.o(at) } : { kind: 'insert', at };
    const res = await this.work(op, !video, clip.path);
    if (res) await this.h.useWork(res, [at, Math.min(at + clip.seconds, video ? this.h.curDur() : at + clip.seconds)]);
  }

  private mixPaste(): void {
    if (!clip) { toast('Nothing is copied.', 1600); return; }
    const text = h('span', { class: 'mono' }, '100 %');
    const slider = h('input', { type: 'range', min: '0', max: '200', step: '1', value: '100', 'aria-label': 'Copied sound volume',
      onInput: () => { text.textContent = `${slider.value} %`; } }) as HTMLInputElement;
    syncRange(slider);
    openModal('Mix Paste', h('label', { class: 'at-mix' }, h('span', null, 'Copied sound volume'), slider, text), (close) => [
      h('button', { class: 'btn', onClick: close }, 'Cancel'),
      h('button', { class: 'btn accent', onClick: () => { close(); void this.paste(Number(slider.value) / 100); } }, 'Mix Paste'),
    ]);
  }

  /** Reverse: the selection (or the whole file) plays backwards — a rising sound then falls; one Undo step. */
  private async reverse(): Promise<void> {
    if (!ffmpeg().found) { toast('Install FFmpeg to use this feature.', 2600); return; }
    const sel = this.h.selRange(), whole = !sel || sel[1] - sel[0] < 0.001, r: [number, number] = whole ? this.h.whole() : sel;
    if (r[1] - r[0] > CLIP_MAX) { toast(`Up to ${CLIP_MAX / 60} minutes can be reversed at a time.`, 2800); return; }
    // A video (or a sound fixed for an editor) keeps its cut-out time: the stretch is given in the file's own seconds.
    const video = this.h.isVideo() || this.h.locked();
    const op: PasteOp = video ? { kind: 'reverse', from: this.h.o(r[0]), to: this.h.o(r[1]) } : { kind: 'reverse', from: r[0], to: r[1] };
    const res = await this.work(op, !video);
    if (res) { await this.h.useWork(res, whole ? null : r); toast(whole ? 'The whole sound is reversed.' : 'The selection is reversed.', 1800); }
  }

  /** Crop: only the selection is kept (the time around it is cut out; one Undo step). */
  private crop(): void {
    const r = this.h.selRange();
    if (!r) return;
    const end = this.h.o(this.h.curDur());
    this.h.addCuts([[0, this.h.o(r[0])], [this.h.o(r[1]), end]]);
    this.h.setSel([0, r[1] - r[0]]);
  }

  /** Copy to New: the selection as a new file next to the original (a video: that piece of the video). */
  private async copyToNew(): Promise<void> {
    const r = this.range();
    if (!r) return;
    const req = this.h.saveRequest(), end = this.h.o(this.h.curDur());
    const cuts: Cut[] = [...(req.cuts ?? []), [0, this.h.o(r[0])], [this.h.o(r[1]), end]];
    const res = await api.exportAdd([{ ...req, cuts, fadeIn: 0, fadeOut: 0, segments: [{ start: 0, end: r[1] - r[0] }], name: `${splitExt(this.h.orig().split(/[\\/]/).pop() ?? 'sound').base}_copy` }]);
    toast(res.items.length ? `Saving ${res.items[0].outPath.split(/[\\/]/).pop()}…` : res.error ?? 'Could not save.', 2600);
  }

  /**
   * Capture Noise Print: the selection's level at each frequency and how much it swings (a stretch of noise
   * only); `add`: Add to Noise Print — this stretch joins the print already captured.
   */
  private async capture(add: boolean): Promise<void> {
    const r = this.range();
    if (!r) return;
    const s = await readEdited(this.h, r[0], Math.min(r[1], r[0] + 60));
    const p = s ? noisePrint(s.channels, s.sampleRate) : null;
    if (!p) { toast('Select a longer stretch of noise (at least 0.1 s).', 2600); return; }
    print = add && print ? mergePrints(print, p) : p;
    toast(add ? `Added — the noise print is now ${fmt(print.seconds ?? 0)}.` : `Noise print captured (${fmt(p.seconds ?? 0)}).`, 2000);
  }

  /** DeNoise…: the selection, or the whole file when nothing is selected. */
  private async denoise(): Promise<void> {
    if (!print) { toast('Capture a noise print first.', 2800); return; }
    const sel = this.h.selRange(), r: [number, number] = sel && sel[1] - sel[0] > 0.001 ? sel : this.h.whole();
    const p = print;
    const clock = (t: number) => { const s = Math.max(0, t); return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`; };
    openDenoiseDialog({ print: p, read: (a, b) => readEdited(this.h, a, b), range: r, clock, apply: (st) => {
      this.h.addDenoise({ t0: this.h.o(r[0]), t1: this.h.o(r[1]), print: p, amount: st.amount, reduceDb: st.reduceDb, curve: st.curve });
      toast(`DeNoise applied to ${sel ? 'the selection' : this.h.locked() ? 'the whole clip' : 'the whole file'}.`, 2200);
    } });
  }

  /** A working copy with `op` (screen times when `onScreen`: the cut-out time is left out first). */
  private async work(op: PasteOp, onScreen: boolean, clipPath?: string): Promise<string | null> {
    const { edits, denoise, cuts } = this.h.state();
    const r = await api.audioWork({
      source: this.h.path(), seconds: this.h.o(this.h.curDur()), edits, denoise, cuts: onScreen ? cuts : [],
      paste: { op, ...(clipPath ? { clip: clipPath } : {}) },
    });
    if (!r.ok || !r.path) { toast(r.error ?? 'FFmpeg could not make the change.', 3200); return null; }
    return r.path;
  }
}
