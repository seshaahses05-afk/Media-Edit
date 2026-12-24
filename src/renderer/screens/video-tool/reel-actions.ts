// Reel edit's tools: the options shown for the open tool, and what its buttons
// do — split, delete, add clips, music, text and stickers, drag on the timeline, transitions, animations, cover.
import type { Lane } from './reel-tracks.js';
import { exportSheet, inOutRow, type ExportChoice } from './reel-edit-tools.js';
import { locate, movePart, partLength, partStart, reelLength, setSpeed, setTrans, splitAt, trimPart, type ReelPart } from '../../../core/reel/reel.js';
import { animDurs, type PartAnim } from '../../../core/reel/anim.js';
import { animSheet, type AnimSide } from './reel-anim-sheet.js';
import { addMusic, MIN_ITEM, moveItem, newSticker, newText, trimItem, type ReelText } from '../../../core/reel/reel-items.js';
import { newLayer } from '../../../core/reel/reel-layer.js';
import { addClipPart, addImageAt, addLayerAt } from './reel-add.js';
import { removeReelSilence } from './reel-silence.js';
import { musicAudio, partAudio } from './reel-audio.js';
import type { EditFor } from '../audio-tool/edit-for.js';
import { dropOnRow, moveMainRow, restack, type Restack, type RowKind, type Stack } from '../../../core/reel/rows.js';
import { api } from '../../api.js';
import { toast } from '../../components/modal.js';
import { h } from '../../lib/dom.js';
import { icon } from '../../icons/icons.js';
import type { ReelPlayer } from './reel-player.js';
import { audioSheet, clipsSheet, coverSheet, filterSheet, speedSheet, transSheet, trimSheet, type ReelTool } from './reel-sheets.js';
import { stickerSheet } from './reel-sticker.js';
import { textSheet, type TextTab } from './reel-text.js';
import { openCaptionsDialog } from './captions-dialog.js';
import { openThunglish } from './thunglish-dialog.js';
import { withThunglish } from '../../../core/reel/thunglish.js';
import { captionJobs, editCaption, withCaptions } from '../../../core/reel/caption-edit.js';
import { seqSounds } from '../../../core/edit/seq-out.js';
import type { ReelSel, ReelTimeline } from './reel-timeline.js';
import { livePicks, movePicked, removePicked, type Pick } from '../../../core/reel/reel-multi.js';
import type { ReelState } from '../../../core/reel/part-edit.js';
import type { SeqSource } from '../../../core/edit/seq-out.js';

export type { ReelState } from '../../../core/reel/part-edit.js';

export interface ReelHost {
  /** The sequence shown at its time `src` at `speed`; null: not shown (an added clip is). */
  /** `next`: the sequence time Reel's next part starts at, to be made ready. */
  seq(src: number | null, speed: number, playing: boolean, next?: number | null): void;
  /** The sequence time of the picture on screen, for Reel's clock to follow, or null. */
  pictureTime(): number | null;
  duration(): number;
  reel(): ReelState;
  /** A change (`record`: an Undo step; false while something is dragged). */
  setReel(r: ReelState, record: boolean): void;
  resetReel(): void;
  thumbs(): string[];
  exportReel(): void;
  undoRedo(which: 'undo' | 'redo'): void;
  close(): void;
  /** The page's back button and title, and anything for its header (a part's Shape). */
  heading(): { back: string; title: string; extra: HTMLElement | null };
  /** Edit audio (`clean` false) or Clean voice for the sequence's sound under sequence time a … b. */
  seqSound(a: number, b: number, clean: boolean): void;
  /** Edit audio: a sound in the Audio tool; Done / Cancel come back to Reel. */
  editAudio(f: EditFor): void;
  /** The sequence as an export sees it: Remove silence listens to its sound. */
  sequence(): SeqSource;
  /** The video being reframed, and whether it has sound (Auto captions listen to it). */
  source(): string;
  sourceHasSound(): boolean;
  /** Reframe's own settings, for Reel edit's Reframe tool. */
  reframeControls(): HTMLElement[];
  /** The rail: leave Reel edit for Cut or Reframe. */
  switchTo(mode: 'cut' | 'reframe'): void;
  /** The one editor: a frame's length, a time as timecode, and the Export choices. */
  frame(): number;
  tc(t: number): string;
  exportChoice(): ExportChoice;
  setExportChoice(change: Partial<ExportChoice>): void;
  /** Step 2: the Video tool's video-track and sound panels, and the track rows for the timeline. */
  videoPanel(): HTMLElement;
  lanes(pps: number): Lane[];
  /** Advanced's layers on V2 …: grab one on the picture (true when one was there). */
  grabLayer(e: MouseEvent, canvas: HTMLCanvasElement): boolean;
}

/** What the tools need from the page. */
export interface ReelCtx {
  readonly host: ReelHost;
  readonly player: ReelPlayer;
  readonly timeline: ReelTimeline;
  sel: ReelSel;
  /** Several picked together. */
  picks: Pick[];
  tool: ReelTool;
  fonts: string[];
  st(): ReelState;
  set(change: Partial<ReelState>, record?: boolean): void;
  render(): void;
  /** A small picture of the current frame. */
  snapshot(): string;
  /** The Reframe tool, and a layer's place and look. */
  readonly frame: { sheet(): HTMLElement; layerSheet(remove: () => void): HTMLElement };
}

/** Each row kind's list in the reel. */
const LIST = { music: 'music', text: 'texts', sticker: 'stickers', layer: 'layers' } as const;
const rowsOf = (s: Stack): Stack => ({ mainRow: s.mainRow, music: s.music, texts: s.texts, stickers: s.stickers, layers: s.layers });

/** The part with its way in or out set (or taken off). */
function withAnim(p: ReelPart, key: 'animIn' | 'animOut', anim: PartAnim | null): ReelPart {
  if (anim) return { ...p, [key]: { ...anim } };
  const { [key]: _x, ...rest } = p;
  return rest;
}

export class ReelActions {
  private dragBase: ReelState | null = null;
  private coverPic = '';
  /** Animation tool and Text panel: which side shows (In / Out), and the Text panel's tab. */
  private animSide: AnimSide = 'in';
  private textTab: TextTab = 'style';
  private playTimer = 0;

  constructor(private readonly c: ReelCtx) {}

  private selected<T extends { id: number }>(kind: NonNullable<ReelSel>['kind'], list: T[]): T | null {
    const sel = this.c.sel;
    return sel?.kind === kind ? list.find((x) => x.id === sel.id) ?? null : null;
  }

  /** The options for the open tool. */
  sheet(s: ReelState): HTMLElement {
    const c = this.c, part = this.selected('part', s.parts);
    const edit = <K extends 'music' | 'texts' | 'stickers'>(key: K, id: number) => (change: object, done: boolean) =>
      c.set({ [key]: (c.st()[key] as Array<{ id: number }>).map((x) => (x.id === id ? { ...x, ...change } : x)) } as Partial<ReelState>, done);
    switch (c.tool) {
      case 'reframe': return c.frame.sheet();
      case 'layer': {
        const l = this.selected('layer', s.layers);
        return h('div', { class: 'rp-sheet-col' }, c.frame.layerSheet(() => this.removeSelected()), l ? this.orderRow({ kind: 'layer', id: l.id }) : null);
      }
      // Image: photos as their own layers, like texts and stickers.
      case 'image': {
        const l = this.selected('layer', s.layers), add = () => void addImageAt(c, this.here());
        if (!l) {
          return h('div', { class: 'rp-sheet-col' },
            h('div', { class: 'rp-sheet-row' }, h('button', { class: 'rp-big', onClick: add }, icon('plus', 20), h('span', null, 'Add image'))),
          );
        }
        return h('div', { class: 'rp-sheet-col' },
          h('div', { class: 'rp-addtext' }, h('button', { class: 'btn sm', onClick: add }, icon('plus', 14), 'Add another image')),
          c.frame.layerSheet(() => this.removeSelected()), this.orderRow({ kind: 'layer', id: l.id }));
      }
      // Tracks: the video tracks and the sound tracks together.
      case 'video': case 'sound': return h('div', { class: 'rp-frame' }, c.host.videoPanel());
      case 'export': return exportSheet(c, c.host.exportChoice(), (ch) => { c.host.setExportChoice(ch); c.render(); });
      case 'speed': return speedSheet(part, (speed, all) => c.set({ parts: setSpeed(s.parts, all ? 'all' : new Set(part ? [part.id] : []), speed) }));
      case 'filter': return filterSheet(s.look, c.snapshot(), { set: (change, done) => c.set({ look: { ...c.st().look, ...change } }, done) });
      case 'clips': return clipsSheet(() => void addClipPart(c), () => void addLayerAt(c, this.here()));
      case 'trans': {
        // The selected join, or the next one after the playhead (the last when none is after it).
        let p = this.selected('trans', s.parts);
        if (!p && s.parts.length > 1) {
          const i = Math.min(s.parts.length - 2, Math.max(0, s.parts.findIndex((_x, j) => partStart(s.parts, j + 1) >= c.player.t)));
          p = s.parts[i];
          c.sel = { kind: 'trans', id: p.id };
        }
        const join = p;
        return transSheet(join?.trans ?? null, !!join, (t) => { if (join) c.set({ parts: setTrans(c.st().parts, join.id, t) }); },
          () => { if (join?.trans) c.set({ parts: c.st().parts.map((x, j, all) => (j < all.length - 1 ? { ...x, trans: { ...join.trans! } } : x)) }); });
      }
      case 'anim': return this.animOptions(s);
      case 'cover': return coverSheet(this.coverPic, s.cover !== null, {
        use: () => { this.coverPic = c.snapshot(); c.set({ cover: c.player.t }); },
        clear: () => { this.coverPic = ''; c.set({ cover: null }); },
      });
      case 'sticker': {
        const k = this.selected('sticker', s.stickers);
        const sheet = stickerSheet(k, { add: (kind, value) => this.addSticker(kind, value), set: (ch, done) => { if (k) edit('stickers', k.id)(ch, done); }, remove: () => this.removeSelected() });
        return k ? h('div', { class: 'rp-sheet-col' }, sheet, this.orderRow({ kind: 'sticker', id: k.id })) : sheet;
      }
      case 'audio': {
        const m = this.selected('music', s.music);
        return audioSheet(m, s.videoVolume, {
          add: () => void this.addMusic(), setVideoVolume: (v, done) => c.set({ videoVolume: v / 100 }, done),
          set: (ch, done) => { if (m) edit('music', m.id)(ch, done); }, remove: () => this.removeSelected(),
          editAudio: () => { if (m) void musicAudio(c, m, false); }, cleanVoice: () => { if (m) void musicAudio(c, m, true); },
        });
      }
      case 'text': {
        const t = this.selected('text', s.texts);
        if (!t) {
          return h('div', { class: 'rp-sheet-row' }, h('button', { class: 'rp-big', onClick: () => this.addText() }, icon('plus', 20), h('span', null, 'Add text')),
            h('button', { class: 'rp-big', onClick: () => void this.autoCaptions() }, icon('captions', 20), h('span', null, 'Auto captions')),
            h('button', { class: 'rp-big', title: 'Tamil words in Tamil letters, English words in English letters', onClick: () => void this.thunglish() }, icon('captions', 20), h('span', null, 'Thunglish caption')));
        }
        // A caption's look goes to every caption.
        const set = (ch: Partial<ReelText>, done: boolean) => (t.caption ? c.set({ texts: editCaption(c.st().texts, t.id, ch) }, done) : edit('texts', t.id)(ch, done));
        const sheet = textSheet(t, c.fonts, { set, remove: () => this.removeSelected() }, {
          tab: this.textTab, side: this.animSide,
          setTab: (x) => { this.textTab = x; c.render(); }, setSide: (x) => { this.animSide = x; c.render(); },
          showAnim: () => this.showTextAnim(t.id),
        });
        // Another text can be added any time.
        return h('div', { class: 'rp-sheet-col' }, h('div', { class: 'rp-addtext' },
          h('button', { class: 'btn sm', onClick: () => this.addText() }, icon('plus', 14), 'Add text'),
          h('button', { class: 'btn sm', onClick: () => void this.autoCaptions() }, icon('captions', 14), 'Auto captions'),
          h('button', { class: 'btn sm', title: 'Tamil words in Tamil letters, English words in English letters', onClick: () => void this.thunglish() }, icon('captions', 14), 'Thunglish caption')), sheet,
          this.orderRow({ kind: 'text', id: t.id }));
      }
      default: return h('div', { class: 'rp-sheet-col' }, trimSheet(s.parts, part?.id ?? null, {
        split: () => this.split(),
        remove: () => this.removeSelected(),
        move: (by) => { if (part) c.set({ parts: movePart(s.parts, part.id, by) }); },
        reset: () => { c.host.resetReel(); c.sel = null; c.player.seek(0); c.timeline.fit(); c.render(); },
        silence: () => void removeReelSilence(c),
        editAudio: () => void partAudio(c, false),
        cleanVoice: () => void partAudio(c, true),
      }), inOutRow(c, part), this.orderRow('main', 'Video layer order'));
    }
  }

  /**
   * Layer order: the selected text, sticker or picture, or the main video, to the front, one step forward or
   * back, or to the back, among what is seen with it; one Undo step. The timeline's rows show the order (top = front).
   */
  private orderRow(key: { kind: RowKind; id: number } | 'main', title = 'Layer order'): HTMLElement {
    const go = (how: Restack) => {
      const next = restack(rowsOf(this.c.st()), key, how);
      if (!next) { toast(how === 'front' || how === 'forward' ? 'Already in front of everything shown with it.' : 'Already behind everything shown with it.', 2400); return; }
      this.c.set(next);
    };
    const b = (label: string, how: Restack, tip: string) => h('button', { class: 'btn sm', title: tip, onClick: () => go(how) }, label);
    return h('div', { class: 'rp-order', role: 'group', 'aria-label': title },
      h('span', { class: 'rp-order-label' }, title),
      b('To front', 'front', 'Over everything shown with it'), b('Forward', 'forward', 'One step up'),
      b('Backward', 'backward', 'One step down'), b('To back', 'back', 'Under everything shown with it (under the video too)'));
  }

  /** The Animation tool for the selected part, or the one at the playhead. */
  private animOptions(s: ReelState): HTMLElement {
    const c = this.c;
    let p = this.selected('part', s.parts);
    if (!p) {
      const at = locate(s.parts, Math.min(c.player.t, Math.max(0, reelLength(s.parts) - 1e-3)));
      p = at ? s.parts[at.index] : null;
      if (p) c.sel = { kind: 'part', id: p.id };
    }
    const part = p, key = this.animSide === 'in' ? 'animIn' : 'animOut';
    return animSheet(part, this.animSide, {
      side: (x) => { this.animSide = x; c.render(); },
      set: (anim) => {
        if (!part) return;
        c.set({ parts: c.st().parts.map((x) => (x.id === part.id ? withAnim(x, key, anim) : x)) });
        if (anim) this.showPartAnim(part.id);
      },
      setAll: () => { if (part) c.set({ parts: c.st().parts.map((x) => withAnim(x, key, part[key] ?? null)) }); },
    });
  }

  /** Plays reel time `from` … `to` once so a new animation can be seen, then stops at `rest`. */
  private playOnce(from: number, to: number, rest: number): void {
    const c = this.c;
    if (to - from < 0.01) return;
    c.player.seek(Math.max(0, from));
    c.player.play();
    clearTimeout(this.playTimer);
    this.playTimer = window.setTimeout(() => { if (c.player.playing) { c.player.pause(); c.player.seek(rest); c.render(); } }, (to - from) * 1000 + 150);
  }

  private showPartAnim(id: number): void {
    const parts = this.c.st().parts, i = parts.findIndex((p) => p.id === id), p = parts[i];
    if (!p) return;
    const L = partLength(p), { din, dout } = animDurs(p, L), start = partStart(parts, i);
    if (this.animSide === 'in') this.playOnce(start, start + din + 0.3, start + din);
    else this.playOnce(start + L - dout - 0.3, start + L - 0.02, start + L - dout);
  }

  private showTextAnim(id: number): void {
    const t = this.c.st().texts.find((x) => x.id === id);
    if (!t) return;
    const { din, dout } = animDurs(t, t.length), end = t.start + t.length;
    if (this.animSide === 'in') this.playOnce(t.start, t.start + din + 0.3, t.start + din);
    else this.playOnce(end - dout - 0.3, end - 0.02, end - dout);
  }

  /**
   * A drag on the timeline: a part's end (trim), or an item moved or trimmed in time; when it is let go it goes to
   * the row it was dropped on (`row`), or stays in its own (a new row when its new time is taken there).
   */
  dragged(sel: NonNullable<ReelSel>, edge: 'start' | 'end' | null, dt: number, done: boolean, row?: number): void {
    const c = this.c;
    this.dragBase ??= { ...c.st() };
    const b = this.dragBase, total = reelLength(b.parts);
    if (sel.kind === 'part') { if (edge) c.set({ parts: trimPart(b.parts, sel.id, edge, dt, c.host.duration()) }, done); }
    else if (sel.kind !== 'trans') {
      const key = LIST[sel.kind], kind: RowKind = sel.kind;
      const list = (b[key] as Array<{ id: number; start: number; length: number; row?: number }>)
        .map((x) => (x.id !== sel.id ? x : edge ? trimItem(x, edge, dt, total) : moveItem(x, dt, total)));
      const moved = { ...rowsOf(b), [key]: list } as Stack;
      const own = list.find((x) => x.id === sel.id)?.row ?? 0;
      c.set(done ? dropOnRow(moved, { kind, id: sel.id }, row ?? own) : moved, done);
    }
    if (done) this.dragBase = null;
  }

  /** The picked row items dragged together, from the reel as it was when the drag began. */
  draggedPicked(dt: number, done: boolean): void {
    const c = this.c;
    this.dragBase ??= { ...c.st() };
    const b = this.dragBase, moved = { ...b, ...movePicked(b, c.picks, dt, reelLength(b.parts)) };
    if (!done) { c.set(moved, false); return; }
    // Let go: a moved item that now covers another one in its row goes to a new row next to it, as a single drag
    // does; the others stay where they were.
    let rows: Stack = rowsOf(moved);
    for (const p of c.picks) {
      if (p.kind === 'part') continue;
      const it = (rows[LIST[p.kind]] as Array<{ id: number; row?: number }>).find((x) => x.id === p.id);
      if (it) rows = dropOnRow(rows, { kind: p.kind, id: p.id }, it.row ?? 0);
    }
    c.set({ ...moved, ...rows }, true);
    this.dragBase = null;
  }

  /**
   * An added clip dragged off the video's row:
   * the photo or video becomes a layer on the row it was dropped on (taken there: a new row beside it), or on a new
   * track above the top or under the bottom, at its time in the reel, with its place and size; the video closes up.
   */
  partToRow(id: number, row: number): void {
    const c = this.c, s = c.st(), i = s.parts.findIndex((p) => p.id === id), p = s.parts[i];
    if (!p?.src || s.parts.length < 2) return;
    const rest = s.parts.filter((x) => x.id !== id), total = reelLength(rest);
    // Where it was, at its own length; a clip from the end lies over the reel's last seconds (the reel ends sooner now).
    const span = Math.min(p.end - p.start, total), at = Math.max(0, Math.min(partStart(s.parts, i), total - span));
    const base = newLayer({ path: p.src, image: !!p.image, hasAudio: !!p.hasAudio, fileDur: p.fileDur ?? p.end }, at, total);
    const l = { ...base, offset: p.image ? 0 : p.start, length: Math.max(MIN_ITEM, Math.min(span, total - at)), place: p.place ? { ...p.place } : { x: 50, y: 50, z: 100, r: 0, w: 1, h: 1 } };
    const stack = dropOnRow({ ...rowsOf(s), layers: [...s.layers, l] }, { kind: 'layer', id: l.id }, row);
    c.sel = { kind: 'layer', id: l.id };
    c.tool = p.image ? 'image' : 'layer';
    c.set({ parts: rest, ...stack });
  }

  /** The main video's row dropped on another row. */
  moveMain(row: number): void {
    this.c.set(moveMainRow(rowsOf(this.c.st()), row));
  }

  split(): void {
    const c = this.c, parts = splitAt(c.st().parts, c.player.t);
    if (parts.length === c.st().parts.length) return;
    const at = locate(parts, c.player.t + 0.001);
    if (at) c.sel = { kind: 'part', id: parts[at.index].id };
    c.set({ parts });
  }

  /** Q / W: the part at the playhead trimmed from its start, or to its end, at the playhead; one Undo step. */
  trimToPlayhead(edge: 'start' | 'end'): void {
    const c = this.c, s = c.st(), at = locate(s.parts, c.player.t);
    if (!at) return;
    const p = s.parts[at.index], dt = edge === 'start' ? at.src - p.start : at.src - p.end;
    if (Math.abs(dt) < 0.02) return;
    c.set({ parts: trimPart(s.parts, p.id, edge, dt, c.host.duration()) });
    if (edge === 'start') c.player.seek(partStart(c.st().parts, at.index));
    c.render();
  }

  /** Up / Down: the playhead to the previous or next part edge. */
  jumpEdit(dir: 1 | -1): void {
    const c = this.c, parts = c.st().parts, t = c.player.t;
    const edges = [...parts.map((_p, i) => partStart(parts, i)), reelLength(parts)];
    const to = dir > 0 ? edges.find((x) => x > t + 0.02) : [...edges].reverse().find((x) => x < t - 0.02);
    if (to !== undefined) c.player.seek(to);
  }

  removeSelected(): void {
    const c = this.c, s = c.st(), sel = c.sel;
    // Several picked: all of them in one step; a reel keeps at least one part. Only while the one shown selected
    // is among them: one selected since then is deleted alone.
    c.picks = livePicks(c.picks, sel);
    if (c.picks.length > 1) {
      const r = removePicked(s, c.picks);
      if (r.removed) c.set(r.change);
      if (r.keptParts) toast(r.removed ? 'The parts stay: a reel needs at least one part. The rest was deleted.' : 'A reel needs at least one part.', 2400);
      c.sel = null; c.picks = [];
      c.player.seek(c.player.t);
      c.render();
      return;
    }
    if (!sel) return;
    if (sel.kind === 'part') {
      if (s.parts.length < 2) { toast('A reel needs at least one part.', 1800); return; }
      c.set({ parts: s.parts.filter((p) => p.id !== sel.id) });
    } else if (sel.kind === 'music') c.set({ music: s.music.filter((m) => m.id !== sel.id) });
    else if (sel.kind === 'sticker') c.set({ stickers: s.stickers.filter((x) => x.id !== sel.id) });
    else if (sel.kind === 'trans') c.set({ parts: setTrans(s.parts, sel.id, null) });
    else if (sel.kind === 'layer') c.set({ layers: s.layers.filter((x) => x.id !== sel.id) });
    else c.set({ texts: s.texts.filter((t) => t.id !== sel.id) });
    c.sel = null;
    c.player.seek(c.player.t);
    c.render();
  }

  async addMusic(): Promise<void> {
    const c = this.c, path = await api.pickAudioFile();
    if (!path) return;
    const dur = (await api.probeFull(path).catch(() => null))?.durationSec ?? 0;
    if (!dur) { toast('This file has no sound the app can read. Install FFmpeg for more formats.', 3000); return; }
    const s = c.st();
    // Music clips may overlap now: each finds a row of its own.
    const m = addMusic([], { path, fileDur: dur }, this.here(), reelLength(s.parts));
    if (!m) return;
    c.sel = { kind: 'music', id: m.id };
    c.tool = 'audio';
    c.set({ music: [...s.music, m] });
  }

  /** Where a new text or sticker starts: the playhead, a little before the end at most. */
  private here(): number {
    const total = reelLength(this.c.st().parts);
    return Math.min(this.c.player.t, Math.max(0, total - 0.2));
  }

  addText(): void {
    const c = this.c, s = c.st();
    const t = newText(this.here(), reelLength(s.parts), c.fonts.includes('Segoe UI') ? 'Segoe UI' : c.fonts[0]);
    // A little lower on the picture for each text showing then, so all can be seen (its row comes from rows.ts).
    const shown = s.texts.filter((o) => o.start < t.start + t.length && t.start < o.start + o.length).length;
    const texts = [...s.texts, { ...t, y: Math.min(85, t.y + 12 * shown) }];
    c.sel = { kind: 'text', id: t.id };
    c.tool = 'text';
    c.set({ texts });
  }

  /** Auto captions: listens to the reel's parts and puts what is said on the reel as captions (one Undo step). */
  async autoCaptions(): Promise<void> {
    // The video's parts listen to what the timeline plays there, not to the opened file alone.
    const c = this.c, { jobs, index } = captionJobs(c.st().parts, c.host.source(), c.host.sourceHasSound(), seqSounds(c.host.sequence()));
    await openCaptionsDialog(jobs, (srt) => {
      const s = c.st(), r = withCaptions(s.texts, s.parts, srt, index, c.fonts.includes('Segoe UI') ? 'Segoe UI' : c.fonts[0]);
      if (!r.added.length) { toast('No speech was found.', 2600); return; }
      c.sel = { kind: 'text', id: r.added[0].id };
      c.tool = 'text';
      c.set({ texts: r.texts });
      toast(`${r.added.length} captions added.`, 2200);
    });
  }

  /** Thunglish caption: the reel's parts heard word by word, Tamil + English captions (one Undo step). */
  async thunglish(): Promise<void> {
    const c = this.c, { jobs, index } = captionJobs(c.st().parts, c.host.source(), c.host.sourceHasSound(), seqSounds(c.host.sequence()));
    await openThunglish([{ label: 'the reel', jobs, apply: (words, n) => {
      const s = c.st(), r = withThunglish(s.texts, s.parts, words, index, c.fonts.includes('Segoe UI') ? 'Segoe UI' : c.fonts[0], n);
      if (!r.added.length) return 0;
      c.sel = { kind: 'text', id: r.added[0].id };
      c.tool = 'text';
      c.set({ texts: r.texts });
      return r.added.length;
    } }]);
  }

  addSticker(kind: 'emoji' | 'shape', value: string): void {
    const c = this.c, s = c.st();
    const k = newSticker(this.here(), reelLength(s.parts), kind, value);
    c.sel = { kind: 'sticker', id: k.id };
    c.set({ stickers: [...s.stickers, k] });
  }
}
