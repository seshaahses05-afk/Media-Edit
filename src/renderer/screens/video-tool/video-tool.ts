// Tools › Video (VIDEO_TAB_SPEC.md): a small, fast tool for everyday jobs — Cut (trim, or many parts) and Reframe.
// The original file is never changed; every save is a new file next to it, made by the user's
// FFmpeg in the background export queue. Marking works without FFmpeg.
import { glide, seekCancel, seekTo } from './player-pool.js';
import { SceneSplit, type SceneChoice } from './scene-split.js';
import { splitAtShots, wholeVideo } from '../../../core/scene/apply-shots.js';
import { shotsOf } from '../../../core/scene/shot-cuts.js';
import { shotMarks } from '../../../core/scene/apply-shots.js';
import { onFrame, toggleMarker } from '../../../core/edit/snapshot-plan.js';
import { openSnapshotAll } from './snapshot-all.js';
import { saveStill } from '../../lib/still.js';
import { tellIfPackNeeded } from '../../lib/pack-state.js';
import { fileSpan, speedOf, withSpeed } from '../../../core/edit/clip-speed.js';
import { canPreviewNatively, kindOf } from '../../../shared/media-types.js';
import { droppedMedia, PROJECT_DRAG, ProjectPanel, projectDragPaths } from './project-panel.js';
import { onTlTool, setTlTool, toolColumn, type TlTool } from './timeline-tools.js';
import { toggleSnap } from './snap-state.js';
import { keysOf, shortcut, withKey } from '../../lib/shortcuts.js';
import { backButton } from '../../components/back-button.js';
import { PictureItems } from './picture-items.js';
import { CopyWatch, reloadAt } from './copy-watch.js';
import { realSize } from '../../../core/perf/copies.js';
import { light } from '../../lib/perf.js';
import { TrackLanes } from './reel-tracks.js';
import { reelSpans, sourceAt } from '../../../core/reel/source-map.js';
import { reelAfterCut, reelToRange } from '../../../core/reel/part-range.js';
import { captionBlocks, captionJobs, nudgeCaption, withCaptions } from '../../../core/reel/caption-edit.js';
import { CaptionRow } from './caption-row.js';
import type { ReelText } from '../../../core/reel/reel-items.js';
import { seenRows, settleRows } from '../../../core/reel/rows.js';
import { captionsSection } from './captions-panel.js';
import { openCaptionsDialog } from './captions-dialog.js';
import { openThunglish, type ThunglishTarget } from './thunglish-dialog.js';
import { hasThunglish, mapCaptions, withThunglish } from '../../../core/reel/thunglish.js';
import { pcFonts, textFrames, textPicture, textSheet, type TextTab } from './reel-text.js';
import { animDurs } from '../../../core/reel/anim.js';
import type { AnimSide } from './reel-anim-sheet.js';
import { partSlice } from '../../../core/reel/part-slice.js';
import { iconRail } from '../../components/icon-rail.js';
import { VIDEO_RAIL, type VideoScreen } from './mode-rail.js';
import { partsPanel } from './parts-panel.js';
import { loadSplitPrefs, saveSplitPrefs } from '../split-layout.js';
import { clockText, partText, splitPlan, type SplitPart } from '../../../core/media/split-parts.js';
import { patternName, splitExt } from '../../../core/edit/names.js';
import { clampPose, ZOOM_MAX, ZOOM_MIN, type FramePose } from '../../../core/edit/reframe.js';
import {
  changedProps, cloneMotion, deleteKeys, editKeys, EMPTY_MOTION, motionFromKeys, motionFromSaved, moveKeys, newKeyId, PROPS, putKey,
  type Motion, type MotionProp,
} from '../../../core/edit/motion.js';
import { KeyRows } from './key-rows.js';
import { keyEditor } from './key-editor.js';
import { SoundEditor, type SoundState } from './sound-editor.js';
import { newVideoId, VideoEditor, type VideoState } from './video-editor.js';
import { newSoundId } from './sound-track.js';
import { SeqClock } from './seq-clock.js';
import { fromSequence } from './seq-request.js';
import { seqSounds, type SeqSource } from '../../../core/edit/seq-out.js';
import { fileTime, followLinks, newLink, noteLinks, overlapping, relink, seenAt, seqFromOld, seqLength, type SeqIds } from '../../../core/edit/sequence.js';
import { clipsFrom } from '../../../core/edit/timeline-edits.js';
import { TEXT_SECONDS, vClipsFromSaved, vTracksFromSaved, type VideoClip } from '../../../core/edit/video-tracks.js';
import { clipsFromSaved, tracksFromSaved, type SoundClip } from '../../../core/edit/sound-tracks.js';
import { ReelPage, type ReelState } from './reel-page.js';
import { reelFromRange, reelLength } from '../../../core/reel/reel.js';
import { newText } from '../../../core/reel/reel-items.js';
import { NO_LOOK } from '../../../core/reel/look.js';
import { copyReel, freshPartReel, partEditFromSaved, reelFields, reelFromSaved, reelToSaved, SHAPES, shapeSize, type PartShape } from '../../../core/reel/part-edit.js';
import { captionAndExportAll } from './batch-captions.js';
import { reelPictures } from './reel-pictures.js';
import { drawRows, mediaSize } from './reel-draw.js';
import type { ReelLayer } from '../../../core/reel/reel-layer.js';
import { exactReason, sourceCodec, type SourceCodec } from '../../../core/edit/save-rules.js';
import { timecode } from '../../../core/time/timecode.js';
import type { ExportRequest, MediaProbe, VideoMarks } from '../../../shared/types.js';
import { api } from '../../api.js';
import { confirmDialog, openModal, toast } from '../../components/modal.js';
import { showContextMenu } from '../../components/context-menu.js';
import type { MenuEntry } from '../../components/menubar.js';
import { openGainDialog, openTrackVolumeDialog, peakDb } from './gain-dialog.js';
import { openSpeedDialog, type SpeedChoice } from './speed-dialog.js';
import { CutTransform } from './cut-transform.js';
import { outputSizeSection } from './output-size.js';
import { saveTurnedCopy, undoTurnOnFile } from '../../lib/file-rotate.js';
import { cutClips, cutRange, mergeSpans } from '../../../core/edit/cut-time.js';
import type { Span } from '../../../core/audio/silence.js';
import { UndoHistory } from '../../lib/undo.js';
import { icon, type IconName } from '../../icons/icons.js';
import { syncRange } from '../../lib/range-fill.js';
import { fill, h, isTyping, type Child } from '../../lib/dom.js';
import { exportItems, onExportsChange } from '../../lib/export-queue.js';
import { saveToRow } from '../../lib/save-folder.js';
import { ffmpeg, onFfmpegChange } from '../../lib/ffmpeg-state.js';
import { exportNeeds, formatReason, unsupportedReason } from '../../../services/ffmpeg/needs.js';
import { openFfmpegSetup } from '../settings/ffmpeg-setup.js';
import { Preview } from './preview.js';
import { ClipFraming } from './clip-framing.js';
import { clipClock, newFrame, CENTRE, type ClipFrame } from '../../../core/edit/clip-frame.js';
import { timelineThumbs } from './thumbs.js';
import { Timeline } from './timeline.js';
import { cutList } from './cut-list.js';
import { openTidy } from './tidy-dialog.js';
import { applyTidy, overlapsOf, renumber } from '../../../core/edit/part-tidy.js';
import { cutPanel } from './cut-panel.js';
import type { EditFor } from '../audio-tool/edit-for.js';
import { cleanVoice } from '../../lib/clean-voice.js';
import { removeCutSilence } from './seq-silence.js';
import { AutoAll, offsetSection } from './auto-all.js';
import { Podcast } from './podcast.js';
import { Projects } from './projects.js';
import { cutByShots, type IdShot } from '../../../core/edit/grid-cells.js';
import {
  CLIP_COLORS, DEFAULT_PREFS, flushMarks, FORMATS, hms, lengthText, loadPrefs, mergeParts, RATIOS, saveMarksSoon, savePrefs,
  type Clip, type Prefs, type RfMode, type ToolMode,
} from './vt-state.js';


/** The timeline tools built so far (step 1). */
const BUILT_TOOLS: TlTool[] = ['select', 'track', 'ripple', 'razor', 'slip', 'pen', 'hand', 'zoom', 'type', 'shape'];
/** The tool each tool key chooses. */
const TOOL_OF: Record<string, TlTool> = {
  'edit.toolSelect': 'select', 'edit.toolTrack': 'track', 'edit.toolRipple': 'ripple', 'edit.toolRazor': 'razor', 'edit.toolSlip': 'slip',
  'edit.toolPen': 'pen', 'edit.toolHand': 'hand', 'edit.toolZoom': 'zoom', 'edit.toolType': 'type',
};
export interface VideoToolHost {
  backToOrganizer(): void;
  /** Edit audio: a clip's sound in the Audio tool; Done / Cancel come back here. */
  editAudio(f: EditFor): void;
}

interface EditState {
  inS: number; outS: number; volume: number; mute: boolean; rotate: number;
  clips: Clip[]; nextNum: number;
  sound: SoundState; video: VideoState; reel: ReelState | null;
  prefs: Prefs;
  /** Scene detect: each shot marked on the timeline. */
  shotFlags?: boolean;
  /** Markers. */
  markers?: number[];
}

/** In the sequence the video's own sound is a sound clip, mixed like the others. */
const SILENT_OWN = { volume: 1, mute: true };
/** A picture's width over its height. */
const aspectOf = (s: { w: number; h: number }): number => s.w / s.h;

const name = (p: string) => p.split(/[\\/]/).pop() ?? p;

/** New clip ids and link numbers for the sequence. */
const SEQ_IDS: SeqIds = { video: newVideoId, sound: newSoundId, link: newLink };

const copyClip = (c: Clip): Clip => ({ ...c, ...(c.edit ? { edit: { shape: c.edit.shape, reel: copyReel(c.edit.reel) } } : {}) });

/** The editing copy's address. */
const copyUrl = (path: string): string => { const u = api.mediaUrl(path); return `${u}${(u.includes('?') ? '&' : '?')}copy=1`; };

export class VideoTool {
  readonly el = h('div', { class: 'screen vt' });
  private active = false;
  private path = '';
  /** Media Edit project files: Save, Save as, Open, Recent, Close; without one, edits are kept per video (V7). */
  readonly projects = new Projects({
    current: () => (this.path ? { video: this.path, marks: this.marks() } : null),
    load: (d) => this.openWith(d.video, d.marks),
    openFresh: (video) => this.openWith(video, null),
    closeToEmpty: () => this.closeVideo(),
    redraw: () => { if (this.path) { this.renderHeader(); if (this.reelPage.isOpen) this.reelPage.renderHeading(); } else this.renderAll(); },
  });
  private size = 0;
  private probe: MediaProbe | null = null;
  /** The file's real size when the quick reader does not know it (Light mode: the preview may play a copy). */
  private fileProbe: MediaProbe | null = null;
  /** The Project panel's files, saved with the video. */
  private project: string[] = [];
  private projectPanel = new ProjectPanel({
    items: () => this.project,
    setItems: (paths) => { this.project = paths; this.projectPanel.render(); this.store(); },
    place: (path) => void this.placeFile(path, this.snap(this.t), null),
    placeMany: (paths) => void (async () => { let at = this.snap(this.t); for (const p of paths) { const len = await this.placeFile(p, at, null); if (len > 0) at += len; } })(),
  });
  /** Type and Shapes on the picture, and the PC's fonts for them. */
  private fonts: string[] = ['Segoe UI'];
  private items = new PictureItems({
    reel: (make) => this.pictureReel(make),
    setReel: (r, record) => {
      const settled = { ...r, ...settleRows(r) };
      if (this.mode === 'cut') { const part = this.partAt(this.t); if (part) part.edit = { shape: part.edit?.shape ?? 'original', reel: settled }; }
      else this.setCurReel(settled);
      if (record) this.changed(); else this.preview.drawCaps();
    },
    reelTime: () => {
      // The timeline's own clock: the picture's file time differs once its clip is moved or trimmed.
      const t = this.t, r = this.mode === 'cut' ? (() => { const p = this.partAt(t); return p ? p.edit?.reel ?? freshPartReel(p.inS, p.outS) : null; })() : this.curReel();
      return r ? reelSpans(r.parts, t, t + 1e-3)[0]?.at ?? null : null;
    },
    canvas: () => this.preview.pictureCanvas(),
    typeAt: (e, x, y) => this.typeText(e, x, y),
    fonts: () => this.fonts,
    media: (l) => this.reelPage.player.layerMedia(l),
    render: () => { this.renderAside(); this.preview.drawCaps(); },
  });
  /** Captions in Reframe and Cut: the part Cut's Captions section shows, and a canvas to draw the rows on. */
  private capPart: number | null = null;
  private capCanvas = document.createElement('canvas');
  private copies = new CopyWatch(() => this.path, (ready) => {
    this.renderHeader();
    if (this.reelPage.isOpen) this.reelPage.renderHeading();
    if (ready && this.preview.video.dataset.path === this.path) reloadAt(this.preview.video, copyUrl(this.path));
    if (ready) this.video.layers.reload(this.path);
  });
  private codec: SourceCodec = 'other';
  /** The opened file's length (s) and its picture's size as the preview first played it. */
  private duration = 0;
  private mainDims = { w: 0, h: 0 };
  /** The sequence's own clock and the timeline's width in seconds (the sequence and some room after it). */
  private clock = new SeqClock();
  /** The clock's jumps the big picture has followed. */
  private mainJumps = -1;
  private span = 1;
  /** Zoomed out past 1×: the timeline shows this many times its usual length. */
  private stretch = 1;
  private fps = 25;
  private mode: ToolMode = 'cut';
  private prefs: Prefs = { ...DEFAULT_PREFS };
  private loadToken = 0;

  // Marks (saved per video)
  private inS = 0;
  private outS = 0;
  private volume = 100;
  private mute = false;
  private rotate = 0;
  /** Cut: the parts list (Trim's In / Out parts and the Clips list together). */
  private clips: Clip[] = [];
  private nextNum = 1;
  /** A part's range when its end began to be dragged (its own edits move from it when let go). */
  private edgeFrom: { id: number; inS: number; outS: number } | null = null;
  /** Reframe keyframes selected (of the framed clip), and its motion when a ◆ drag began. */
  private selKeys = new Set<number>();
  private keyDragBase: Motion | null = null;
  private keyRows: KeyRows;
  /** Sound tracks, added sounds and Detach audio. */
  private sound: SoundEditor;
  /** Video tracks: V1 and the videos and photos laid over it. */
  private video: VideoEditor;
  /** Reel edit: the parts, their speeds and the colour look; null until Reel edit is first opened. */
  private reel: ReelState | null = null;
  private reelPage: ReelPage;
  /** Split screen: the selected video clips side by side, in its own tab beside Reframe. */
  /** Video transform in Cut. */
  private cutBox!: CutTransform;
  /** The original has a turn an older version wrote into it, which can be taken back. */
  private fileUndo = false;
  /** The Cut part being edited in the Reel edit page, or null for the Reframe tab's reel. */
  private editingId: number | null = null;
  /** Requests of Cut parts kept as filmed (their clips are laid by place and size, not framed). */
  private asFilmed = new WeakSet<ExportRequest>();
  /**
   * The text layers row: every part's own texts on the timeline, each a block to select, move or trim; the
   * keys of its blocks; and the parts already seen (a new one gets its "Part N" text).
   */
  private textRow!: CaptionRow;
  private textKeys = new Map<number, { clip: number; text: number }>();
  private textDragBase: ReelText[] | null = null;
  private knownParts = new Set<number>();
  /** Which reel each export request was made from (for its text and sticker pictures). */
  private reelOf = new WeakMap<ExportRequest, ReelState>();
  /** Small pictures along the whole video (the timeline strip's), also used by Reel edit. */
  private thumbUrls: string[] = [];
  /** Play a clip from the list and stop at its end. */
  private stopAt: number | null = null;
  /** Export ids added from this screen, for the status line. */
  private lastExport: number[] = [];
  private lastExportError = '';
  /** Undo / Redo for edits on this video (session only; a new video starts fresh). */
  private history = new UndoHistory<EditState>();
  /** The edit state after the last recorded step (JSON, so in-place changes are caught). */
  private lastState = '';
  private undoBtn = h('button', { class: 'icon-btn sm', 'aria-label': 'Undo', title: 'Undo (Ctrl+Z)', onClick: () => this.undoRedo('undo') }, icon('undo', 15));
  private redoBtn = h('button', { class: 'icon-btn sm', 'aria-label': 'Redo', title: 'Redo (Ctrl+Y)', onClick: () => this.undoRedo('redo') }, icon('redo', 15));

  private header = h('header', { class: 'vt-header' });
  private preview = new Preview();
  private transport = h('div', { class: 'vt-box vt-transport' });
  private playBtn = h('button', { class: 'vt-play', 'aria-label': 'Play' });
  private tcLabel = h('span', { class: 'mono vt-tcl' });
  private timeline: Timeline;
  private clipList = h('section', { class: 'vt-box vt-cliplist', 'aria-label': 'Clip list' });
  /** The In / Out list is open: closed until its button on the icon bar is pressed. */
  private listOpen = false;
  private aside = h('aside', { class: 'vt-aside', 'aria-label': 'Settings for this mode' });
  /** The right rail: Cut, Reframe, Reel edit; clicking the open one again hides its panel. */
  private railSlot = h('div', { class: 'vt-rail-slot' });
  /**
   * Split into parts: its panel open in Cut in place of Output size and Cut's settings, and its choices (the
   * quick window's too: one set, remembered).
   */
  private partsOpen = false;
  /** The gap picked in a track, closed by Delete. */
  private gap: { kind: 'video' | 'sound'; track: number; start: number; end: number } | null = null;
  private splitPrefs = loadSplitPrefs();
  /** Where the parts were when the panel last made them, the list's scroll and the row marked as playing. */
  private partsAuto = '';
  private partsScroll = 0;
  private partsRow = -2;
  /** Split only between In and Out (off, the whole video, unless ticked); the own parts the user chose to keep. */
  private partsInOut = false;
  private partsKept = '';
  /** The editor's track rows. */
  private lanes!: TrackLanes;
  private asideOpen = true;
  private main = h('main', { class: 'vt-main' });
  /**
   * A shortened timeline said plainly when a video opens: its saved edit shows only part
   * of the video, with Show the whole video again or Keep it as it is.
   */
  private shortBar = h('div', { class: 'vt-short hidden', role: 'status' });
  private empty = h('div', { class: 'vt-empty hidden' });

  /** The clip Reframe's panel shows, to see when the playhead moves on to another. */
  private framedId: number | null = null;
  /** Reframe per clip: each clip's pose, and Auto · follow person per file. */
  private clipFrames: ClipFraming;
  /** Auto Reframe all clips in one step. */
  private autoAll: AutoAll;
  /** The Captions row on the timeline, and the captions as they were when a drag began. */
  private capRow: CaptionRow;
  private capDragBase: ReelText[] | null = null;
  /** Auto sync and Auto edit at the top of Reframe. */
  private podcast: Podcast;

  constructor(private readonly host: VideoToolHost) {
    this.clipFrames = new ClipFraming({
      out: () => { const o = this.reframeSize(); return { w: o.w, h: o.h, fit: this.prefs.fill !== 'crop' }; },
      smooth: () => this.prefs.smooth,
      sizeOf: (c) => { if (c.path === this.path) return this.srcSize(null); const s = this.video.layers.sizeOf(c); return s.w && s.h ? s : null; },
      clipOf: (path) => { const f = this.fclip(); return f?.path === path ? f : this.video.clips.find((c) => c.path === path && c.frame?.mode === 'auto') ?? null; },
      keepBoth: () => this.prefs.autoBoth,
      setKeepBoth: (on) => { this.prefs.autoBoth = on; this.changed(); },
      refresh: () => { if (this.mode === 'reframe') { this.renderTimeline(); this.renderReframeView(); this.renderAside(); } },
      convert: (pos) => { this.motion = { pos: pos.map((k) => ({ ...k, id: newKeyId() })), scale: [], rot: [] }; this.rfMode = 'manual'; this.changed(); toast('Changed to Manual: the keyframes can now be changed.', 2400); },
    });
    this.autoAll = new AutoAll({
      clips: () => this.video.clips,
      locked: (tr) => this.video.isLocked(tr),
      autoFor: (path) => this.clipFrames.auto(path),
      smooth: () => this.prefs.smooth,
      setSmooth: (v) => { this.prefs.smooth = v; this.changed(); },
      remember: () => this.commit(),
      setClips: (clips) => this.video.setClips(clips),
      changed: () => this.changed(),
      redraw: () => { if (this.mode === 'reframe') this.renderAside(); },
    });
    this.capRow = new CaptionRow({
      select: (id) => { this.items.sel = { kind: 'text', id }; this.video.pick = null; this.sound.pick = null; this.renderAside(); this.renderTimeline(); },
      move: (id, dt, edge, done) => {
        const r = this.capReel();
        if (!r) return;
        this.capDragBase ??= r.texts.map((t) => ({ ...t }));
        this.setCapReel({ ...r, texts: nudgeCaption(this.capDragBase, r.parts, id, dt, edge, reelLength(r.parts)) });
        if (done) { this.capDragBase = null; this.changed(); } else { this.renderTimeline(); this.renderPreviewState(); }
      },
      seek: (from) => this.seek(from),
    });
    this.textRow = new CaptionRow({
      select: (key) => this.selectTextLayer(key),
      move: (key, dt, edge, done) => {
        const k = this.textKeys.get(key), c = k ? this.clips.find((x) => x.id === k.clip) : null, r = c?.edit?.reel;
        if (!k || !c?.edit || !r) return;
        this.textDragBase ??= r.texts.map((x) => ({ ...x }));
        c.edit = { ...c.edit, reel: { ...r, texts: nudgeCaption(this.textDragBase, r.parts, k.text, dt, edge, reelLength(r.parts)) } };
        if (done) { this.textDragBase = null; this.changed(); } else { this.renderTimeline(); this.renderPreviewState(); }
      },
      seek: (from) => this.seek(from),
    }, 'T', 'text-row');
    this.keyRows = new KeyRows({
      select: (ids) => { this.selKeys = ids; this.sound.pick = null; this.video.pick = null; this.renderTimeline(); this.renderAside(); },
      move: (dt, done) => {
        this.keyDragBase ??= cloneMotion(this.motion);
        this.motion = moveKeys(this.keyDragBase, this.selKeys, dt, this.fclip()?.fileDur ?? this.duration);
        if (done) { this.keyDragBase = null; this.changed(); } else { this.renderKeyRows(); this.renderReframeView(); }
      },
      seek: (t) => this.seek(t),
      add: (prop) => this.addKey(prop),
    });
    this.sound = new SoundEditor({
      duration: () => this.span,
      fps: () => this.fps,
      playhead: () => this.snap(this.t),
      tc: (t) => this.tc(t),
      changed: (opts) => { this.linkUp('sound', true); this.changed(opts); },
      redraw: () => { this.linkUp('sound', false); this.renderTimeline(); },
      picked: () => { this.selKeys = new Set(); this.video.pick = null; this.renderTimeline(); this.renderPreviewState(); this.renderAside(); },
      allTracks: () => this.allTracks(),
      snapPoints: (id) => this.snapPoints('sound', id),
      editAudio: (id) => this.editAudio(id),
      cleanVoice: (id) => void this.cleanVoice(id),
      clipMenu: (id, e) => this.clipMenu('sound', id, e),
      trackMenu: (i, e) => showContextMenu(e, [{ label: 'Track volume…', run: () => openTrackVolumeDialog(`A${i + 1}`, this.sound.trackVolume(i), (v) => this.sound.setTrackVolume(i, v)) }]),
      trackPick: (id, all) => this.trackPick('sound', id, all),
    }, this.clock);
    this.video = new VideoEditor({
      // Right-click a picture clip: its linked sound's Edit audio and Clean voice.
      clipMenu: (id, e) => this.clipMenu('video', id, e),
      addText: () => this.addTextClip(50, 50),
      textPanel: (c) => this.textClipPanel(c),
      allTracks: () => this.allTracks(),
      snapPoints: (id) => this.snapPoints('video', id),
      duration: () => this.span,
      fps: () => this.fps,
      playhead: () => this.snap(this.t),
      tc: (t) => this.tc(t),
      changed: (opts) => { this.linkUp('video', true); this.changed(opts); },
      redraw: () => { this.linkUp('video', false); this.renderTimeline(); },
      picked: () => { this.selKeys = new Set(); this.sound.pick = null; this.renderTimeline(); this.renderPreviewState(); this.renderAside(); },
      addSound: (path, start, length, fileDur, link, onV1) => (onV1 && this.sound.addClip(path, start, length, fileDur, 0, link)) || this.sound.addClip(path, start, length, fileDur, 1, link),
      trackPick: (id, all) => this.trackPick('video', id, all),
      reframe: () => this.mode === 'reframe',
    }, this.preview, this.clock);
    this.podcast = new Podcast({
      selected: () => this.video.clips.filter((c) => this.video.picks.has(c.id) && !c.image),
      all: () => this.video.clips.filter((c) => !c.image && !this.video.isHidden(c.track)),
      shiftClips: (by) => this.shiftClips(by),
      cutByShots: (shots, camOf, camOfSound) => this.cutByShots(shots, camOf, camOfSound),
      redraw: () => { if (this.mode === 'reframe') this.renderAside(); },
    });
    this.reelPage = new ReelPage({
      duration: () => this.duration,
      reel: () => this.curReel(),
      setReel: (r, record) => { this.setCurReel(r); this.changed({ record, aside: record }); },
      resetReel: () => { const c = this.editingPart(); this.setCurReel(c ? freshPartReel(c.inS, c.outS) : this.freshReel()); this.changed(); },
      thumbs: () => this.thumbUrls,
      exportReel: () => { const c = this.editingPart(); void (c ? this.exportParts([c]) : this.prefs.join === 'separate' && this.curReel().parts.length > 1 ? this.exportEachPart() : this.doExport()); },
      undoRedo: (w) => { this.undoRedo(w); this.reelPage.render(); },
      // A Cut part's edit goes back to Cut; the editor itself goes back to the Organizer.
      close: () => {
        const part = this.editingPart();
        this.reelPage.close(); this.clock.release(); this.editingId = null; this.renderAll();
        if (!part) this.host.backToOrganizer();
      },
      frame: () => this.frame,
      tc: (t) => this.tc(t),
      seq: (src, speed, playing, next) => {
        // Reel's next part is made ready on a second player.
        this.video.layers.hint = next ?? null;
        if (src === null) { this.clock.drive(this.t, false, 1); this.followMain(); } else this.clock.drive(src, playing, speed);
      },
      pictureTime: () => this.video.layers.leaderTime(),
      videoPanel: () => this.video.panel(),
      lanes: (pps) => this.lanes.lanes(pps),
      grabLayer: (e, canvas) => {
        if (!this.video.layers.grabOnCanvas(e, canvas)) return false;
        this.reelPage.tool = 'video';
        this.reelPage.render();
        return true;
      },
      exportChoice: () => ({ join: this.prefs.join === 'join', pattern: this.prefs.pattern, format: this.prefs.format, part: !!this.editingPart() }),
      setExportChoice: (ch) => {
        if (ch.join !== undefined) this.prefs.join = ch.join ? 'join' : 'separate';
        if (ch.pattern) this.prefs.pattern = ch.pattern;
        if (ch.format) this.prefs.format = ch.format;
        savePrefs(this.prefs);
      },
      heading: () => this.reelHeading(),
      // The rail in Reel edit: Cut or Reframe closes it and opens that mode.
      switchTo: (m) => { this.reelPage.close(); this.clock.release(); this.editingId = null; this.asideOpen = true; this.mode = m; this.renderAll(); },
      source: () => this.path,
      sequence: () => this.seqSource(),
      seqSound: (a, b, clean) => void this.seqSound(a, b, clean),
      editAudio: (f) => { this.clock.pause(); this.host.editAudio({ ...f, done: (r) => { f.done(r); this.reelPage.render(); } }); },
      sourceHasSound: () => this.probe?.hasAudio ?? true,
      // R8: Reframe's settings in Reel edit (a Cut part's shape is chosen in the header instead).
      reframeControls: () => (this.editingPart() ? this.reframePanel().slice(1) : this.reframePanel()),
    }, this.preview);
    this.lanes = this.trackLanes();
    // Light mode: the opened video's clips play from its small editing copy once it is there.
    // Video transform in Cut: the selected clip's move / scale / turn box, and the picture's right-click menu.
    this.cutBox = new CutTransform(this.preview.pictureBox, this.video.layers.layer, {
      clip: () => {
        const id = this.video.pick, c = id === null ? undefined : this.video.clips.find((x) => x.id === id);
        // A clip in a grid box is placed by its box.
        return this.mode === 'cut' && !this.reelPage.isOpen && c && !c.cell && !c.text && this.t >= c.start && this.t < c.start + c.length && !this.video.isLocked(c.track) ? c : null;
      },
      natural: (c) => (c.path === this.path ? this.srcSize() : this.video.layers.sizeOf(c)),
      set: (id, change, done) => this.video.set(id, change, done),
      pickAt: (e) => {
        if (this.mode !== 'cut') return null;
        const hit = this.video.layers.hitAt(e, this.video.layers.layer);
        if (hit) { this.video.select(hit.c.id); this.renderTimeline(); this.renderAside(); }
        return hit?.c ?? null;
      },
    });
    this.video.layers.afterPaint = () => this.cutBox.refresh(true);
    // Split screen's grid: a clip in a box is framed inside it, in Cut too.
    this.video.layers.cellPose = (c, t) => this.clipFrames.poseAt(c, t);
    this.video.layers.urlFor = (p) => (p === this.path && this.copies.ready ? copyUrl(p) : api.mediaUrl(p));
    this.preview.captions = (ctx, W, H) => this.drawCaptionsOn(ctx, W, H);
    this.preview.onPicture = (e) => this.items.click(e);
    void pcFonts().then((f) => { this.fonts = f; });
    // The picture takes clicks for Type and Shapes, and the panel shows the shapes to choose from.
    // The clips show their Pen lines while Pen is on.
    onTlTool((t) => { this.preview.el.dataset.tool = t; this.items.sel = null; if (this.path) { this.renderAside(); this.renderTimeline(); } });
    // Reframe: dragging the frame or the Output preview, and the wheel, move / zoom the picture.
    this.preview.setPoseListener((p, done) => {
      this.setFramePose(p);
      if (done) { this.changed(); return; }
      this.renderReframeView();
      this.syncPositionSlider();
    });
    this.timeline = new Timeline({
      // Razor on V1: Cut's part split there; Shift: every track.
      razor: (t, all) => { if (all) this.allTracks().razor(t); else if (this.mode === 'cut') this.splitHere(t); },
      seek: (t) => this.seek(t),
      stretch: (times) => { this.stretch = times; this.fitSpan(Math.abs(this.outS - this.clock.end) < this.frame / 2); this.renderTimeline(); },
      setIn: (t) => { this.inS = Math.min(this.snap(t), this.outS - this.frame); this.changed({ record: false }); },
      setOut: (t) => { this.outS = Math.min(this.seqEnd, Math.max(this.snap(t), this.inS + this.frame)); this.changed({ record: false }); },
      clipClick: (i) => { const c = this.clips[i]; if (c) this.seek(c.inS); },
      // A part's end dragged on the ranges row: one Undo step when let go.
      partEdge: (i, edge, t, done) => {
        const c = this.clips[i];
        if (!c) return;
        // The range when the drag began: the part's own edits move from it once, when the end is let go.
        if (!this.edgeFrom || this.edgeFrom.id !== c.id) this.edgeFrom = { id: c.id, inS: c.inS, outS: c.outS };
        const s = this.snap(t);
        if (edge === 'start') c.inS = Math.max(0, Math.min(s, c.outS - this.frame));
        else c.outS = Math.min(this.seqEnd, Math.max(s, c.inS + this.frame));
        if (done) {
          const from = this.edgeFrom;
          this.edgeFrom = null;
          if (c.edit) this.refitEdit(c, from.inS, from.outS);
        }
        this.changed({ record: done });
      },
      dragEnd: () => this.commit(),
      rangesMenu: (e, part, pin) => this.rangesMenu(e, part, pin),
      boxSelect: (v, s, add) => { this.gap = null; this.boxPick(v, s, add); },
      emptyClick: (row, t) => this.pickGap(row, t),
    });
    // The timeline tools column beside the timeline; Pen, Type and Shapes come in later steps.
    this.main.append(this.shortBar, this.preview.el, this.transport,
      h('div', { class: 'vt-tlwrap' }, toolColumn(BUILT_TOOLS), this.timeline.el), this.clipList);
    this.el.append(this.header, h('div', { class: 'vt-body' }, this.projectPanel.el, this.main, this.aside, this.railSlot), this.empty, this.reelPage.el);
    this.wireTimelineDrop();
    // Everything follows the sequence's clock; the sound comes from the sound clips, not from the video itself.
    this.preview.video.muted = true;
    this.preview.follow(this.clock);
    this.clock.onTime(() => this.onTime());
    // Smooth preview: while playing, the clock follows the picture on screen, so the timeline never runs ahead of it.
    this.clock.leader = () => this.video.layers.leaderTime();
    this.clock.onPlay(() => { if (!this.clock.playing) this.stopAt = null; this.renderTransport(); this.followMain(); });
    document.addEventListener('keydown', (e) => { if (this.active) this.onKey(e); });
    onExportsChange(() => { if (this.active) this.renderSaveStatus(); });
    onFfmpegChange(() => { if (this.active) this.renderAside(); });
    void loadPrefs().then((p) => { this.prefs = p; });
  }

  setActive(on: boolean): void {
    this.active = on;
    if (!on) { this.clock.pause(); this.preview.video.pause(); this.preview.stop(); this.sound.stop(); this.video.tick(); flushMarks(); }
    else this.renderAll();
  }

  /**
   * Opens `path` (from the Organizer) with its own kept edit, or
   * (`given`) with a project's edit (null: a new, empty one).
   */
  async open(path: string, at = 0, size = 0, given?: { marks: VideoMarks | null }): Promise<void> {
    // Video edit opens videos only (QA): a photo or a sound file picked by "All files" would make an empty timeline.
    const kind = kindOf(name(path));
    if (kind !== 'video') {
      toast('Video edit opens videos only.', 3000);
      return;
    }
    // The Playback pack: said when this video cannot play properly without it.
    void tellIfPackNeeded(path);
    // A project open with unsaved changes asks first; a plain video then ends the project.
    if (!given && !(await this.projects.leaveForVideo())) return;
    flushMarks();
    this.podcast.dispose();
    const token = ++this.loadToken;
    // Another video: the whole of it is split, nothing kept from the last one.
    if (path !== this.path) { this.partsInOut = false; this.partsAuto = ''; this.partsKept = ''; }
    this.path = path;
    this.size = size;
    this.prefs = await loadPrefs();
    const [probe, marks, fileUndo] = await Promise.all([api.probe(path).catch(() => null), given ? Promise.resolve(given.marks) : api.videoMarksLoad(path).catch(() => null), api.fileRotateCanUndo(path).catch(() => false)]);
    this.fileUndo = fileUndo;
    if (token !== this.loadToken) return;
    this.probe = probe;
    this.fileProbe = probe?.width || !light() ? null : await api.probeFull(path).catch(() => null);
    if (token !== this.loadToken) return;
    void this.copies.open(path);
    this.codec = sourceCodec(probe?.videoCodec);
    this.fps = probe?.fps && probe.fps > 1 ? probe.fps : 25;
    this.duration = probe?.durationSec ?? 0;
    this.mode = 'cut';
    this.clipFrames.reset();
    this.lastExport = [];
    this.lastExportError = '';
    const v = this.preview.video;
    v.src = api.mediaUrl(path);
    v.dataset.path = path;
    await new Promise<void>((res) => { v.onloadedmetadata = () => res(); v.onerror = () => res(); });
    if (token !== this.loadToken) return;
    if (Number.isFinite(v.duration) && v.duration > 0) this.duration = v.duration;
    this.mainDims = { w: v.videoWidth, h: v.videoHeight };
    this.applyMarks(marks);
    // The opened video is in the Project panel too, as a clip of the project.
    if (!this.project.some((x) => x.toLowerCase() === path.toLowerCase())) { this.project = [path, ...this.project]; this.projectPanel.render(); }
    this.knownParts = new Set(this.clips.map((c) => c.id));
    const movedTexts = await this.moveOldTexts(!!given);
    if (token !== this.loadToken) return;
    void this.scenes.load(marks?.scenes);
    this.fitSpan(false);
    if (!this.outS || this.outS > this.seqEnd) this.outS = this.seqEnd;
    this.inS = Math.min(this.inS, Math.max(0, this.outS - this.frame));
    this.clock.pause();
    this.clock.seek(Math.min(Math.max(0, at), this.seqEnd));
    this.history.clear();
    this.lastState = JSON.stringify(this.editState());
    // The moved texts are saved at once, so the old ones are not moved again.
    if (movedTexts) this.store();
    this.renderAll();
    this.renderShortBar();
    this.loadStrip(token);
  }

  /** The opened video's own pieces on V1. */
  private ownPiecesOnV1(): VideoClip[] {
    const path = this.path.toLowerCase();
    return this.video.clips.filter((x) => x.track === 0 && !x.image && x.path.toLowerCase() === path);
  }

  /** Shown when the video opens with a saved edit that leaves more than a second of it out. */
  private renderShortBar(): void {
    const pieces = this.ownPiecesOnV1(), full = pieces[0]?.fileDur ?? 0;
    const shown = pieces.reduce((s, x) => s + fileSpan(x), 0);
    if (!pieces.length || full - shown <= 1) { this.shortBar.classList.add('hidden'); return; }
    fill(this.shortBar,
      h('span', { title: 'Shortened or cut in an earlier edit, saved with the video' }, h('b', null, `Showing ${clockText(shown)} of ${clockText(full)}`)),
      h('button', { class: 'btn accent sm', onClick: () => this.wholeAgain() }, 'Show whole video'),
      h('button', { class: 'btn sm', onClick: () => this.shortBar.classList.add('hidden') }, 'Keep as is'));
    this.shortBar.classList.remove('hidden');
  }

  /** The whole video back on V1 with its own sound; other tracks and the parts stay. One Undo step. */
  private wholeAgain(): void {
    if (this.video.isLocked(0)) { toast('V1 is locked: unlock it first.', 3000); return; }
    const path = this.path.toLowerCase();
    const w = wholeVideo(this.video.clips, this.sound.clips, (x: VideoClip) => x.track === 0 && !x.image && x.path.toLowerCase() === path);
    if (!w) { toast('V1 has other clips or a sped-up or reversed piece: the whole video cannot be put back.', 5000); return; }
    this.video.setClips(w.video);
    this.sound.setClips(w.sound);
    this.inS = 0;
    this.outS = this.seqEnd;
    this.shortBar.classList.add('hidden');
    this.changed();
    this.renderAll();
    toast(`The whole video (${clockText(this.seqEnd)}) is on the timeline again.`, 3600);
  }

  /** Culling: the clip's kept parts become its Cut parts. Asks before replacing parts already there. */
  async openWithParts(path: string, size: number, ranges: Array<{ from: number; to: number }>): Promise<void> {
    await this.open(path, 0, size);
    if (this.path !== path || !ranges.length) return;
    const n = ranges.length, s = n === 1 ? '' : 's';
    if (this.clips.length && !(await confirmDialog('Replace the parts?',
      `This video already has ${this.clips.length} part${this.clips.length === 1 ? '' : 's'}. Replace them with the ${n} kept part${s}?`, 'Replace'))) return;
    if (this.path !== path) return;
    this.mode = 'cut';
    this.clips = ranges
      .map((r, i) => ({ id: i + 1, name: `Part ${i + 1}`, inS: this.snap(r.from), outS: this.snap(Math.min(r.to, this.seqEnd || r.to)), on: true }))
      .filter((p) => p.outS > p.inS);
    this.nextNum = this.clips.length + 1;
    this.changed();
    this.renderAll();
    toast(`${n} kept part${s} added to Cut.`, 2000);
  }

  /** Markers: places in the opened video added by hand, in seconds of the file. */
  private markers: number[] = [];

  /** The opened video's pieces on V1. */
  private ownPieces(): VideoClip[] {
    const p = this.path.toLowerCase();
    return this.video.clips.filter((c) => c.track === 0 && !c.image && c.path.toLowerCase() === p).sort((a, b) => a.start - b.start);
  }

  /** Add marker: at the playhead's frame of the opened video; again on the same frame takes it away. One Undo step. */
  private addMarker(): void {
    const t = this.t, c = this.ownPieces().find((x) => t >= x.start && t < x.start + x.length);
    if (!c) { toast('Put the playhead on the video to add a marker.', 2200); return; }
    const r = toggleMarker(this.markers, onFrame(fileTime(c, t), this.fps), this.fps);
    this.markers = r.markers;
    this.changed();
    toast(r.added ? `Marker ${r.markers.length === 1 ? 'added' : `added (${r.markers.length})`}.` : 'Marker removed.', 1200);
  }

  /** Snapshot all: the ticked parts, else the pieces on the timeline, and the markers. */
  private snapshotAll(): void {
    const pieces = this.ownPieces(), on = this.clips.filter((c) => c.on), parts = on.length > 0;
    const size = this.srcSize();
    openSnapshotAll({
      path: this.path, fps: this.fps, width: size.w, height: size.h, fromParts: parts, markers: [...this.markers], pieces,
      spans: parts ? on.map((c) => ({ from: c.inS, to: c.outS })) : pieces.map((c) => ({ from: c.start, to: c.start + c.length })),
    });
  }

  /** Scene split: the camera cuts of the opened video, marked on the timeline. */
  private scenes = new SceneSplit({
    path: () => this.path,
    pieces: () => this.video.clips.filter((c) => c.track === 0 && !c.image && c.path.toLowerCase() === this.path.toLowerCase()),
    time: () => this.t,
    seek: (t) => { this.clock.pause(); this.seek(t); },
    changed: () => { this.renderTransport(); this.renderTimeline(); },
    stored: () => this.store(),
    toParts: (shots) => void this.shotsToParts(shots),
    apply: (choice, cuts, shots, setMarkers) => this.applyScenes(choice, cuts, shots, setMarkers),
  });

  /**
   * Send to Clips: each shot becomes a Cut part ("Shot 1"…), to export as separate files. Parts already there:
   * asks whether to replace them or add the shots to them. One Undo step.
   */
  private async shotsToParts(shots: Array<{ from: number; to: number }>): Promise<void> {
    const how = await this.askParts(shots.length);
    if (!how) return;
    const made = this.putParts(shots, how);
    this.changed();
    this.renderAll();
    toast(`${made} shots sent to Clips.`, 2400);
  }

  /** A question with Cancel and two answers; null when cancelled or closed. */
  private askReplace(title: string, text: string, add: string): Promise<'replace' | 'add' | null> {
    return new Promise((resolve) => {
      let answered = false;
      const done = (v: 'replace' | 'add' | null, close: () => void) => { answered = true; resolve(v); close(); };
      const m = openModal(title, h('p', null, text), (close) => [
        h('button', { class: 'btn', onClick: () => done(null, close) }, 'Cancel'),
        h('button', { class: 'btn', onClick: () => done('add', close) }, add),
        h('button', { class: 'btn accent', onClick: () => done('replace', close) }, 'Replace'),
      ]);
      const watch = new MutationObserver(() => { if (!document.body.contains(m.body)) { watch.disconnect(); if (!answered) resolve(null); } });
      watch.observe(document.body, { childList: true });
    });
  }

  /** With parts already there: replace them with the shots, or add the shots to them? */
  private askParts(shots: number): Promise<'replace' | 'add' | null> {
    const n = this.clips.length;
    if (!n) return Promise.resolve('replace');
    return this.askReplace('Send shots to Clips', `Replace the ${n} part${n === 1 ? '' : 's'} with the ${shots} shots, or add the shots after ${n === 1 ? 'it' : 'them'}?`, 'Add to them');
  }

  /** The shots as Cut's parts; how many were made. The caller records the Undo step. */
  private putParts(shots: Array<{ from: number; to: number }>, how: 'replace' | 'add'): number {
    const keep = how === 'add' ? this.clips : [];
    let id = keep.reduce((x, c) => Math.max(x, c.id), 0);
    const made = shots.map((s, i) => ({ id: ++id, name: `Shot ${i + 1}`, inS: this.snap(s.from), outS: this.snap(s.to), on: true }))
      .filter((p) => p.outS - p.inS >= this.frame);
    this.mode = 'cut';
    this.clips = [...keep, ...made].sort((a, b) => a.inS - b.inS);
    this.nextNum = this.clips.reduce((n, c) => Math.max(n, c.id + 1), this.clips.length + 1);
    this.listOpen = true;
    return made.length;
  }

  /**
   * Scene detect: every question first, then the cuts on V1 (each picture's
   * own sound cut with it), the parts and the marks, as one Undo step. Only the opened video's pieces on V1 are cut.
   */
  private async applyScenes(c: SceneChoice, cuts: number[], shots: Array<{ from: number; to: number }>, setMarkers: () => void): Promise<boolean> {
    const path = this.path, mine = (x: VideoClip) => x.track === 0 && !x.image && x.path.toLowerCase() === path.toLowerCase();
    let video = this.video.clips, sound = this.sound.clips;
    if (c.cut) {
      if (this.video.isLocked(0)) { toast('V1 is locked: unlock it to cut the timeline.', 3000); return false; }
      const pieces = video.filter(mine);
      if (!pieces.length) { toast('The opened video is not on V1, so there is nothing to cut.', 3000); return false; }
      const edited = pieces.length > 1 || pieces[0].offset > this.frame || Math.abs(fileSpan(pieces[0]) - pieces[0].fileDur) > this.frame;
      if (edited) {
        const how = await this.askReplace('The timeline already has edits', 'Add the shot cuts to your edits, or replace V1 with the whole video cut at every shot?', 'Add the cuts');
        if (!how || path !== this.path) return false;
        if (how === 'replace') {
          const whole = wholeVideo(this.video.clips, this.sound.clips, mine);
          if (!whole) { toast('V1 has other clips or a sped-up or reversed piece: it cannot be replaced.', 4000); return false; }
          video = whole.video; sound = whole.sound;
          shots = shotsOf(cuts, whole.video.find(mine)?.fileDur ?? 0).filter((s) => s.to - s.from > 0.02);
        }
      }
    }
    const partsHow = c.clips ? await this.askParts(shots.length) : null;
    if (path !== this.path || (c.clips && !partsHow)) return false;
    if (c.cut) {
      const r = relink(splitAtShots(video, mine, cuts, SEQ_IDS.video), sound, SEQ_IDS);
      this.video.setClips(r.video);
      this.sound.setClips(r.sound);
    }
    if (partsHow) this.putParts(shots, partsHow);
    setMarkers();
    this.changed();
    this.renderAll();
    return true;
  }

  private applyMarks(m: VideoMarks | null): void {
    const fin = (n: unknown, d: number) => (typeof n === 'number' && Number.isFinite(n) ? n : d);
    this.project = Array.isArray(m?.project) ? m.project.filter((p): p is string => typeof p === 'string').slice(0, 500) : [];
    this.markers = Array.isArray(m?.markers) ? m.markers.filter((x): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0).sort((a, b) => a - b) : [];
    this.projectPanel.render();
    this.inS = Math.max(0, fin(m?.inS, 0));
    this.outS = fin(m?.outS, 0);
    if (m?.fadeIn !== undefined) this.prefs.fadeIn = fin(m.fadeIn, 0);
    if (m?.fadeOut !== undefined) this.prefs.fadeOut = fin(m.fadeOut, 0);
    this.volume = Math.min(200, Math.max(0, fin(m?.volume, 100)));
    this.mute = !!m?.mute;
    this.rotate = [0, 90, 180, 270].includes(m?.rotate ?? 0) ? m?.rotate ?? 0 : 0;
    // Saved Trim parts and Clips (before) become one list; a part's own edits come back with it.
    this.clips = mergeParts(m?.clips, m?.trimParts).map((c) => {
      const edit = partEditFromSaved(c.edit, this.duration || 1e7);
      const { edit: _raw, ...part } = c;
      return edit ? { ...part, edit } : part;
    });
    this.editingId = null;
    this.nextNum = this.clips.reduce((n, c) => Math.max(n, c.id + 1), this.clips.length + 1);
    this.selKeys = new Set();
    // Reframe from before the sequence: the opened video's framing (its clip's own).
    const motion = m?.motion ? motionFromSaved(m.motion) : motionFromKeys(Array.isArray(m?.keys) ? m!.keys : []);
    const pose = clampPose({ x: fin(m?.position, 50), y: fin(m?.positionY ?? m?.position, 50), z: fin(m?.zoom, 100), r: fin(m?.rotation, 0) });
    this.loadSequence(m, newFrame(m?.rfMode === 'manual' || m?.rfMode === 'auto' ? m.rfMode : 'centre', pose, motion));
    this.reel = reelFromSaved(m?.reel, this.duration);
    if (m?.smooth !== undefined) this.prefs.smooth = fin(m.smooth, 50);
  }

  /**
   * The sequence from the saved marks: as saved, or an edit from before it read in — the opened video as the
   * first clip on V1 with its sound on A1, everything else where it was.
   */
  private loadSequence(m: VideoMarks | null, frame: ClipFrame): void {
    const vt = vTracksFromSaved(m?.videoTracks), st = tracksFromSaved(m?.soundTracks);
    if (m?.seq) {
      const video = vClipsFromSaved(m.videoClips, vt.length, newVideoId, 0), sound = clipsFromSaved(m.sounds, st, false, newSoundId);
      noteLinks([...video, ...sound]);
      // Pieces saved sharing one link (an all-tracks Razor cut before) are paired again, each with its own.
      const r = relink(video, sound, SEQ_IDS);
      this.video.load(vt, r.video);
      this.sound.load(st, r.sound);
      return;
    }
    const detached = m?.detached === true;
    const old = { video: vClipsFromSaved(m?.videoClips, vt.length, newVideoId), sound: clipsFromSaved(m?.sounds, st, !detached, newSoundId) };
    const seq = seqFromOld(this.path, this.duration, SEQ_IDS, { ...old, detached, volume: this.volume, mute: this.mute, hasSound: this.probe?.hasAudio ?? true, hidden: false });
    this.video.load(vt, seq.video.map((c) => (c.path === this.path && c.track === 0 ? { ...c, frame } : c)));
    this.sound.load(st, seq.sound);
    this.volume = 100;
    this.mute = false;
  }

  private marks(): VideoMarks {
    return {
      seq: 1, inS: this.inS, outS: this.outS, fadeIn: this.prefs.fadeIn, fadeOut: this.prefs.fadeOut, volume: this.volume, mute: this.mute,
      rotate: this.rotate, ...this.sound.saved(), ...this.video.saved(), ...(this.project.length ? { project: [...this.project] } : {}),
      clips: this.clips.map(({ edit, ...c }) => (edit ? { ...c, edit: { shape: edit.shape, reel: reelToSaved(edit.reel) } } : c)),
      reel: this.reel ? reelToSaved(this.reel) : undefined, smooth: this.prefs.smooth, scenes: this.scenes.saved(), markers: [...this.markers],
    };
  }

  /** Small pictures along the whole video, for Reel edit (V1's clips show their own). */
  private loadStrip(token: number): void {
    const stale = () => token !== this.loadToken;
    this.thumbUrls = [];
    // Light mode: half as many small pictures to take.
    void timelineThumbs(api.mediaUrl(this.path), this.duration, light() ? 12 : 24, (all) => { if (!stale()) { this.thumbUrls = all; this.reelPage?.thumbsChanged(); } }, stale);
  }

  // ---------- time helpers ----------

  private get frame(): number { return 1 / this.fps; }
  /** The playhead: the sequence's time. */
  private get t(): number { return this.clock.t; }
  private snap(t: number): number { return Math.max(0, Math.min(this.span, Math.round(t * this.fps) / this.fps)); }
  private tc(t: number): string { return timecode(t, this.fps); }

  /** Where the sequence ends: the end of its last clip. */
  private get seqEnd(): number { return seqLength({ video: [...this.video.clips], sound: [...this.sound.clips] }); }

  /**
   * The timeline's width: the sequence and room after it, so a clip can be moved past the end (worked out again
   * after each change, not while dragging). An Out at the end stays at the end (`atEnd`).
   */
  private fitSpan(atEnd: boolean): void {
    const end = this.seqEnd;
    this.span = Math.max(1, end + Math.max(5, end * 0.15)) * this.stretch;
    this.clock.end = end;
    if (atEnd || this.outS > end) this.outS = end;
    if (this.inS > this.outS - this.frame) this.inS = Math.max(0, this.outS - this.frame);
  }

  private seek(t: number): void {
    this.clock.seek(Math.max(0, Math.min(this.span, t)));
  }

  private togglePlay(): void {
    this.clock.end = this.seqEnd;
    this.clock.toggle();
  }

  private onTime(): void {
    const t = this.t;
    if (this.stopAt !== null && t >= this.stopAt) { const at = this.stopAt; this.stopAt = null; this.clock.pause(); this.seek(at); return; }
    this.followMain();
    this.preview.setTimecode(this.tc(t));
    this.tcLabel.replaceChildren(this.tc(t), h('span', { class: 'muted' }, ` / ${this.tc(this.seqEnd)}`));
    this.timeline.setTime(t);
    this.markPartsRow();
    if (this.mode === 'reframe') {
      const f = this.fclip()?.id ?? null;
      if (f !== this.framedId) { this.framedId = f; this.selKeys = new Set(); this.renderAside(); this.renderTimeline(); }
      this.renderReframeView();
      this.syncPositionSlider();
    }
    else if (this.editingId !== null) this.renderReframeView();
    this.video.tick();
    // Cut's Captions section follows the part at the playhead.
    const part = this.mode === 'cut' ? this.partAt(t)?.id ?? null : null;
    if (part !== this.capPart) { this.capPart = part; this.renderAside(); }
  }

  /**
   * Snapshot: Cut saves the sequence's picture at the video's full size — the original's frame by FFmpeg when
   * only the opened video shows, as filmed — and Reframe the output picture as the export makes it, with its
   * texts and shapes. Named by the sequence's time.
   */
  private async takeStill(): Promise<void> {
    const v = this.preview.video, t = this.t;
    if (this.mode === 'reframe') {
      const o = this.outSize(), c = document.createElement('canvas');
      c.width = o.w; c.height = o.h;
      if (!this.preview.drawFrame(c)) { toast('There is no picture to save yet.', 2000); return; }
      this.drawCaptionsOn(c.getContext('2d')!, c.width, c.height);
      await saveStill(c, this.path, t, this.fps);
      return;
    }
    const seen = seenAt(this.video.clips, (tr) => this.video.isHidden(tr), t), one = seen.length === 1 ? seen[0].clip : null;
    if (one && one.path === this.path && one.x === 50 && one.y === 50 && one.size === 100 && one.opacity === 100 && !one.pts?.length) {
      const url = await api.grabStill(this.path, fileTime(one, t));
      if (url) { await saveStill(url, this.path, t, this.fps); return; }
    }
    const real = this.srcSize(), c = document.createElement('canvas');
    c.width = real.w; c.height = real.h;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, c.width, c.height);
    this.video.layers.drawOn(ctx, c.width, c.height, false);
    await saveStill(v.videoWidth ? c : null, this.path, t, this.fps);
  }

  // ---------- the Project panel on the timeline ----------

  /**
   * A file onto the timeline at video time `t`: a video or photo on a V2 … track (its sound on a sound track), a sound
   * on an A … track; `track` is the row it was dropped on (null: the first free one).
   */
  /** A file put on the timeline at `t`; how long it is there (0: not placed). */
  private async placeFile(path: string, t: number, track: number | null): Promise<number> {
    const kind = kindOf(name(path));
    if (kind === 'video' || kind === 'image') return this.video.insert(path, t, track ?? undefined);
    if (kind !== 'audio') return 0;
    const dur = (await api.probeFull(path).catch(() => null))?.durationSec ?? 0;
    if (dur < 0.05) { toast('This file has no sound the app can read.', 2400); return 0; }
    if (!this.sound.addClip(path, t, dur, dur, track ?? 1)) { toast('All sound tracks are taken here.', 2400); return 0; }
    this.changed();
    return dur;
  }

  /** Drops on the timeline: a Project item, or files from Windows / the Organizer (they join the Project too). */
  private wireTimelineDrop(): void {
    const el = this.timeline.el;
    const accepts = (e: DragEvent) => !!e.dataTransfer && (e.dataTransfer.types.includes(PROJECT_DRAG) || e.dataTransfer.types.includes('Files'));
    el.addEventListener('dragover', (e) => { if (accepts(e)) { e.preventDefault(); el.classList.add('drop-target'); } });
    el.addEventListener('dragleave', () => el.classList.remove('drop-target'));
    el.addEventListener('drop', (e) => {
      if (!accepts(e)) return;
      e.preventDefault();
      el.classList.remove('drop-target');
      // From the Project panel one file or several (in its order); from Windows or the gallery, files.
      const own = e.dataTransfer!.getData(PROJECT_DRAG), paths = own ? projectDragPaths(own) : droppedMedia(e);
      if (!own) this.projectPanel.add(paths);
      const target = e.target as HTMLElement, vrow = target.closest<HTMLElement>('[data-vtrack]'), arow = target.closest<HTMLElement>('[data-atrack]');
      const lane = (vrow ?? arow)?.querySelector<HTMLElement>('.sr-lane') ?? el.querySelector<HTMLElement>('.tl-tracks');
      const r = lane?.getBoundingClientRect(), t = r ? this.snap(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * this.span) : this.t;
      const track = vrow ? Number(vrow.dataset.vtrack) : arow ? Number(arow.dataset.atrack) : null;
      // Several files: one after another from where they were dropped, on an empty timeline on V1.
      const row = track ?? (paths.length > 1 && !this.video.clips.length ? 0 : null);
      void (async () => { let at = t; for (const p of paths) { const len = await this.placeFile(p, at, row); if (len > 0) at += len; } })();
    });
  }

  // ---------- captions in Reframe and Cut ----------

  /** Type and Shapes' reel: Reframe the video's; Cut the part at the playhead's (`make`: given its own edits). */
  private pictureReel(make: boolean): ReelState | null {
    if (this.mode !== 'cut') return this.curReel();
    let part = this.partAt(this.t);
    if (!part) {
      if (!make) return null;
      // No part here: one is made from In to Out (the whole timeline when the playhead is
      // outside them), in the same Undo step as the text or shape put on it.
      const end = this.outS || this.seqEnd, inside = this.t >= this.inS && this.t < end;
      const a = inside ? this.inS : 0, b = inside ? end : this.seqEnd;
      if (b - a < this.frame) return null;
      const id = this.nextNum++;
      part = { id, name: `Part ${this.clips.length + 1}`, inS: a, outS: b, on: true };
      this.clips = [...this.clips, part].sort((x, y) => x.inS - y.inS);
      this.renumberParts();
      toast(`${part.name} made (${hms(a)} → ${hms(b)}) for it.`, 2200);
    }
    if (make && !part.edit) part.edit = { shape: 'original', reel: freshPartReel(part.inS, part.outS) };
    return part.edit?.reel ?? null;
  }

  /** The Cut part under video time `t`, or null. */
  private partAt(t: number): Clip | null {
    return this.clips.find((c) => t >= c.inS && t < c.outS) ?? null;
  }

  /** The Captions section: Reframe the video's reel captions (Reel's too), Cut the part at the playhead's own. */
  private captionsPanel(): HTMLElement {
    const cut = this.mode === 'cut', part = cut ? this.partAt(this.t) : null, shown = cut ? this.cutCaptions() : null;
    const reel = () => (cut ? (shown?.video ? this.reel : part?.edit?.reel) ?? null : this.curReel());
    return captionsSection({
      reel,
      setReel: (r) => {
        if (!cut) this.setCurReel(r);
        else if (shown?.video) this.reel = r;
        else if (part) part.edit = { shape: part.edit?.shape ?? 'original', reel: r };
        this.changed();
      },
      make: () => void (cut ? this.captionParts() : this.captionReel()),
      makeLabel: cut ? 'Auto captions · ticked parts' : 'Auto captions',
      makeThunglish: () => void this.thunglish(),
      whose: part && !shown?.video ? `Part ${this.clips.indexOf(part) + 1}` : '',
      seek: (rt) => { const r = reel(), s = r ? sourceAt(r.parts, rt) : null; if (s) this.seek(s.t); },
      // Times on the video's own clock, as on the timeline (a part's captions count from its own start).
      tc: (rt) => { const r = reel(), s = r ? sourceAt(r.parts, rt) : null; return this.tc(s ? s.t : rt); },
    });
  }

  /** The reel whose captions the timeline shows: Reframe the video's, Cut the part at the playhead's. */
  private capReel(): ReelState | null {
    return this.mode === 'cut' ? this.cutCaptions()?.reel ?? null : this.curReel();
  }

  private setCapReel(r: ReelState): void {
    if (this.mode !== 'cut') { this.setCurReel(r); return; }
    if (this.cutCaptions()?.video) { this.reel = r; return; }
    const part = this.partAt(this.t);
    if (part) part.edit = { shape: part.edit?.shape ?? 'original', reel: r };
  }

  /** The Captions row drawn: the current reel's captions on the video's clock; none: the row is not shown. */
  private renderCaptionRow(): boolean {
    const r = this.capReel(), blocks = r ? captionBlocks(r.texts, r.parts) : [];
    if (!blocks.length) return false;
    const sel = this.items.sel?.kind === 'text' ? this.items.sel.id : null;
    this.capRow.render(blocks, sel, this.span, this.fps);
    return true;
  }

  /** Delete on a selected caption: it is taken out; one Undo step. */
  private deleteSelectedCaption(): boolean {
    const sel = this.items.sel, r = this.capReel();
    if (sel?.kind !== 'text' || !r || !r.texts.some((t) => t.id === sel.id && t.caption)) return false;
    this.items.sel = null;
    this.setCapReel({ ...r, texts: r.texts.filter((t) => t.id !== sel.id) });
    this.changed();
    return true;
  }

  /** Reframe's Auto captions: the video's reel listened to, its captions made (the same as Reel's). */
  private async captionReel(): Promise<void> {
    const r0 = this.curReel(), { jobs, index } = captionJobs(r0.parts, this.path, this.probe?.hasAudio ?? true, seqSounds(this.seqSource()));
    const fonts = await pcFonts();
    await openCaptionsDialog(jobs, (srt) => {
      const r = this.curReel(), made = withCaptions(r.texts, r.parts, srt, index, fonts.includes('Segoe UI') ? 'Segoe UI' : fonts[0]);
      if (!made.added.length) { toast('No speech was found.', 2600); return; }
      const next = { ...r, texts: made.texts };
      this.setCurReel({ ...next, ...settleRows(next) });
      this.changed();
      toast(`${made.added.length} captions added.`, 2200);
    });
  }

  /**
   * Thunglish caption: the whole
   * video is captioned, in Cut as in Reframe — no parts needed. Cut shows these captions too and its exports carry
   * them. Its old Thunglish captions are replaced; one Undo step.
   */
  private async thunglish(): Promise<void> {
    const fonts = await pcFonts(), font = fonts.includes('Segoe UI') ? 'Segoe UI' : fonts[0], sounds = seqSounds(this.seqSource());
    const hasSound = this.probe?.hasAudio ?? true;
    const make = (get: () => ReelState, put: (r: ReelState) => void, label: string): ThunglishTarget => {
      const { jobs, index } = captionJobs(get().parts, this.path, hasSound, sounds);
      return {
        label, jobs, apply: (words, n) => {
          const r = get(), made = withThunglish(r.texts, r.parts, words, index, font, n);
          if (!made.added.length) return 0;
          const next = { ...r, texts: made.texts };
          put({ ...next, ...settleRows(next) });
          return made.added.length;
        },
      };
    };
    const done = () => { this.changed(); this.renderAll(); };
    await openThunglish([make(() => this.reel ?? this.freshReel(), (r) => { this.reel = r; }, 'the video')], done);
  }

  /**
   * In Cut, whose captions show at time `t`: a part's own when it has some (Auto captions · ticked parts), else
   * the video's Thunglish captions; null when there are none.
   */
  private cutCaptions(t = this.t): { reel: ReelState; video: boolean } | null {
    const p = this.partAt(t), own = p?.edit?.reel;
    if (own?.texts.some((x) => x.caption)) return { reel: own, video: false };
    if (hasThunglish(this.reel)) return { reel: this.reel!, video: true };
    return own ? { reel: own, video: false } : null;
  }

  /**
   * A Cut part's edits for saving: its own; with the video's Thunglish captions in its stretch when it has no
   * captions of its own. Undefined: saved as it is.
   */
  private saveEdit(c: Clip): Clip['edit'] | undefined {
    const v = hasThunglish(this.reel) ? this.reel! : null, reel = c.edit?.reel ?? freshPartReel(c.inS, c.outS);
    if (!v || reel.texts.some((t) => t.caption)) return c.edit;
    const caps = mapCaptions(v.texts, v.parts, reel.parts);
    if (!caps.length) return c.edit;
    const next = { ...reel, texts: [...reel.texts, ...caps] };
    return { shape: c.edit?.shape ?? 'original', reel: { ...next, ...settleRows(next) } };
  }

  /** Cut's Auto captions: every ticked part captioned, each with its own (nothing exported). */
  private async captionParts(): Promise<void> {
    await captionAndExportAll({ ...this.batchHost(), exportPart: undefined });
  }

  /** The rows over the picture at the playhead, on a W × H canvas (Preview › captions). */
  private drawCaptionsOn(ctx: CanvasRenderingContext2D, W: number, H: number): void {
    this.drawCutCaptions(ctx, W, H);
  }

  /** The part's own text layers drawn over the picture, as in the export. */
  private drawReelOn(ctx: CanvasRenderingContext2D, W: number, H: number, reel: ReelState, t: number): void {
    const at = reelSpans(reel.parts, t, t + 1e-3)[0]?.at;
    if (at === undefined) return;
    const { over } = seenRows(reel, at, at + 1e-3);
    if (!over.length) return;
    if (this.capCanvas.width !== W || this.capCanvas.height !== H) { this.capCanvas.width = W; this.capCanvas.height = H; }
    drawRows(this.capCanvas, reel, over, at, this.items.sel, (l) => this.reelPage.player.layerMedia(l));
    ctx.drawImage(this.capCanvas, 0, 0);
  }

  /** The T row: every part's own texts (not captions) as blocks on the timeline. */
  private renderTextRow(): boolean {
    if (this.mode !== 'cut') return false;
    this.textKeys = new Map();
    const blocks: Array<{ id: number; text: string; from: number; to: number }> = [];
    let key = 0, selKey: number | null = null;
    const here = this.partAt(this.t);
    for (const c of this.clips) {
      const r = c.edit?.reel;
      if (!r) continue;
      for (const x of r.texts) {
        if (x.caption) continue;
        const a = sourceAt(r.parts, x.start), b = sourceAt(r.parts, x.start + x.length);
        if (!a) continue;
        this.textKeys.set(++key, { clip: c.id, text: x.id });
        blocks.push({ id: key, text: x.text, from: a.t, to: Math.max(a.t + 0.05, b ? b.t : a.t + x.length) });
        if (c === here && this.items.sel?.kind === 'text' && this.items.sel.id === x.id) selKey = key;
      }
    }
    if (!blocks.length) return false;
    this.textRow.render(blocks.sort((p, q) => p.from - q.from), selKey, this.span, this.fps);
    return true;
  }

  /** A block on the T row clicked: the playhead into its part and the text chosen, its settings in the panel. */
  private selectTextLayer(key: number): void {
    const k = this.textKeys.get(key), c = k ? this.clips.find((x) => x.id === k.clip) : null;
    if (!k || !c) return;
    if (this.partAt(this.t) !== c) this.seek(c.inS + this.frame / 2);
    this.items.sel = { kind: 'text', id: k.text };
    this.video.pick = null;
    this.sound.pick = null;
    this.renderAside();
    this.renderTimeline();
  }

  /**
   * The parts' texts: text layers on each part, on the T row, changed like any text. Where they sit and how
   * they look: in the Reel layout's space above and below the picture, else near the frame's top and bottom edges.
   */
  private partTextLook(kind: 'title' | 'number'): Pick<ReelText, 'size' | 'y' | 'color' | 'style'> {
    const p = this.splitPrefs, size = { s: 5, m: 6.3, l: 8 }[p.textSize], fit = this.prefs.fill !== 'crop' && this.prefs.ratio !== 'original';
    let y = kind === 'title' ? 7 : 88;
    if (fit) {
      const o = this.outSize(), picH = Math.min(o.h, o.w / aspectOf(this.srcSize())), bar = (o.h - picH) / 2;
      if (bar > (o.w * size / 100) * 1.6) { const cy = (bar / 2 / o.h) * 100; y = kind === 'title' ? cy : 100 - cy; }
    }
    const light = (c: string) => { const n = parseInt(c.slice(1), 16); return ((n >> 16) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11) > 180; };
    const dark = fit && this.prefs.fill === 'color' && light(this.prefs.color);
    return { size, y, color: dark ? '#111111' : '#FFFFFF', style: dark ? 'plain' : 'outline' };
  }

  /** A part's own text clips: its number text and top text, on a video track over the part. */
  private partClips(c: Clip, kind?: 'title' | 'number'): VideoClip[] {
    return this.video.clips.filter((v) => !!v.text && v.part?.id === c.id && (!kind || (kind === 'number' ? !!v.text.partNo : !!v.text.partTitle)));
  }

  /** Every text clip changed by `f` (null: taken off). No Undo step: the caller records it. */
  private mapTextClips(f: (v: VideoClip) => VideoClip | null): void {
    this.video.setClips(this.video.clips.map((v) => (v.text ? f(v) : v)).filter((v): v is VideoClip => !!v));
  }

  /** The words of these text clips. */
  private setWords(list: readonly VideoClip[], words: string, extra: Partial<ReelText> = {}): void {
    if (list.length) this.mapTextClips((v) => (list.includes(v) ? { ...v, name: words, text: { ...v.text!, text: words, ...extra } } : v));
  }

  /** A part's number or top text as a text clip over the part, looking as the parts' texts look. */
  private putPartText(c: Clip, kind: 'title' | 'number', words: string, auto = true): void {
    const look = this.partTextLook(kind), len = c.outS - c.inS;
    if (len <= 0) return;
    const text: ReelText = { ...newText(0, len, 'Segoe UI'), text: words, length: len, size: look.size, color: look.color, style: look.style, ...(kind === 'number' ? { partNo: true, auto } : { partTitle: true }) };
    // Beside the other parts' texts of that kind when there is room there.
    const prefer = this.video.clips.find((v) => v.part && v.text && (kind === 'number' ? v.text.partNo : v.text.partTitle))?.track;
    this.video.placeText(text, c.inS, len, 50, look.y, prefer, { id: c.id, from: c.inS, to: c.outS });
  }

  /** A part's number text, following the pattern (numbered when the parts are counted again). */
  private addPartText(c: Clip, n: number): void {
    const on = this.clips.filter((x) => x.on);
    if (!this.partClips(c, 'number').length) this.putPartText(c, 'number', partText(this.splitPrefs.bottom || 'Part {part}', n, Math.max(n, on.length)));
  }

  /** The top text on every part: changed, added, or taken off when empty. */
  private setTitleAll(text: string): void {
    for (const c of this.clips) {
      const has = this.partClips(c, 'title');
      if (!text.trim()) { if (has.length) this.mapTextClips((v) => (has.includes(v) ? null : v)); continue; }
      if (has.length) this.setWords(has, text); else this.putPartText(c, 'title', text);
    }
  }

  /** The parts' texts take the look chosen (size, place, colour). */
  private restylePartTexts(): void {
    const n = this.partTextLook('number'), t = this.partTextLook('title');
    this.mapTextClips((v) => {
      const l = !v.part ? null : v.text!.partNo ? n : v.text!.partTitle ? t : null;
      return l ? { ...v, y: l.y, text: { ...v.text!, size: l.size, color: l.color, style: l.style } } : v;
    });
  }

  /** The parts' texts redrawn on the picture and the timeline while typing (the Undo step comes when the box is left). */
  private partTextsShown(): void {
    this.video.syncPreview();
    this.preview.drawCaps();
    this.renderTimeline();
  }

  /**
   * The parts' texts follow their parts: a part's In / Out moved, its texts move with it; its part gone, they go.
   * A text moved or trimmed in time by hand is a text clip of its own from then on.
   */
  private syncPartClips(): void {
    const near = (x: number, y: number) => Math.abs(x - y) < 1e-3;
    let changed = false;
    const next: VideoClip[] = [];
    for (const v of this.video.clips) {
      if (!v.text || !v.part) { next.push(v); continue; }
      const c = this.clips.find((p) => p.id === v.part!.id), len = c ? c.outS - c.inS : 0;
      if (!c || len <= 0) { changed = true; continue; }
      if (near(v.start, c.inS) && near(v.length, len)) {
        if (near(v.part.from, c.inS) && near(v.part.to, c.outS)) next.push(v);
        else { next.push({ ...v, part: { id: c.id, from: c.inS, to: c.outS } }); changed = true; }
        continue;
      }
      changed = true;
      if (near(v.start, v.part.from) && near(v.length, v.part.to - v.part.from)) next.push({ ...v, start: c.inS, length: len, part: { id: c.id, from: c.inS, to: c.outS } });
      else { const { part: _p, ...own } = v; next.push(own); }
    }
    if (!changed) return;
    this.video.setClips(next);
    // A text moved onto a taken place on its track goes to a free upper track.
    for (const v of next) {
      if (!v.part || !v.text) continue;
      const tr = this.video.freeTrack(v.start, v.start + v.length, v.id, v.track);
      if (tr >= 0 && tr !== v.track) this.video.setClips(this.video.clips.map((x) => (x.id === v.id ? { ...x, track: tr } : x)));
    }
  }

  /**
   * Texts on the parts from older projects (the T row's: the parts' number and top texts, and texts typed on a part in
   * Cut) become text clips on a video track over their part, once, when the video is opened; a copy of the saved edit
   * is kept first. Captions stay where they are.
   */
  private async moveOldTexts(given: boolean): Promise<boolean> {
    const old = this.clips.filter((c) => c.edit?.reel.texts.some((x) => !x.caption));
    if (!old.length) return false;
    if (!given) await api.videoMarksKeepCopy(this.path, 'before-text-clips').catch(() => false);
    for (const c of old) {
      const r = c.edit!.reel;
      for (const x of r.texts) {
        if (x.caption) continue;
        const a = sourceAt(r.parts, x.start), b = sourceAt(r.parts, x.start + x.length);
        const from = Math.max(c.inS, Math.min(c.outS - 0.05, a ? a.t : c.inS)), to = Math.min(c.outS, Math.max(from + 0.05, b ? b.t : from + x.length));
        const whole = Math.abs(from - c.inS) < 1e-3 && Math.abs(to - c.outS) < 1e-3;
        this.video.placeText({ ...x, start: 0, length: to - from }, from, to - from, x.x, x.y, undefined, (x.partNo || x.partTitle) && whole ? { id: c.id, from, to } : undefined);
      }
      c.edit = { ...c.edit!, reel: { ...r, texts: r.texts.filter((x) => x.caption) } };
    }
    return true;
  }

  /** A number text that still follows the pattern (or an older "Part N", which did). */
  private static autoNumber(x: ReelText): boolean {
    return !!x.partNo && (x.auto === true || (x.auto === undefined && /^Part \d+$/.test(x.text)));
  }

  /**
   * Before every Undo step (the texts are clips on a video track): the parts' texts follow their parts;
   * a new part gets its number text (and the top text) when that is on; a part's own bottom text from an older project becomes its
   * number text; and every number text still following the pattern is numbered by the part's place among the ticked
   * parts ("Part 3 of 5").
   */
  private numberParts(): void {
    const fresh = this.clips.filter((c) => !this.knownParts.has(c.id));
    for (const c of this.clips) this.knownParts.add(c.id);
    const p = this.splitPrefs, pattern = p.bottom || 'Part {part}';
    this.syncPartClips();
    if (fresh.length && p.autoText && this.mode === 'cut') {
      for (const c of fresh) {
        this.addPartText(c, this.clips.indexOf(c) + 1);
        if (p.title.trim() && !this.partClips(c, 'title').length) this.putPartText(c, 'title', p.title);
      }
    }
    const on = this.clips.filter((c) => c.on), total = on.length;
    for (const c of this.clips) {
      // An older project's own bottom text, once, as the part's own number text.
      if (c.bottom !== undefined) {
        const own = c.bottom, has = this.partClips(c, 'number');
        delete c.bottom;
        if (has.length) this.setWords(has, own, { auto: false }); else this.putPartText(c, 'number', own, false);
      }
      const k = on.indexOf(c);
      if (k < 0) continue;
      const want = partText(pattern, k + 1, total);
      this.setWords(this.partClips(c, 'number').filter((v) => VideoTool.autoNumber(v.text!) && (v.text!.text !== want || v.text!.auto !== true)), want, { auto: true });
    }
  }

  private drawCutCaptions(ctx: CanvasRenderingContext2D, W: number, H: number): void {
    const t = this.t;
    // In Cut the video's Thunglish captions show where a part has none of its own — only the captions.
    const shown = this.mode === 'cut' ? this.cutCaptions(t) : null;
    const reel = this.mode === 'cut' ? (shown?.video ? { ...shown.reel, texts: shown.reel.texts.filter((x) => x.caption), stickers: [], layers: [] } : this.partAt(t)?.edit?.reel) : this.curReel();
    // The part's own text layers show over the video's Thunglish captions too.
    if (shown?.video) { const own = this.partAt(t)?.edit?.reel; if (own && own.texts.some((x) => !x.caption)) this.drawReelOn(ctx, W, H, { ...own, texts: own.texts.filter((x) => !x.caption) }, t); }
    const at = reel ? reelSpans(reel.parts, t, t + 1e-3)[0]?.at : undefined;
    if (!reel || at === undefined) return;
    const { over } = seenRows(reel, at, at + 1e-3);
    if (!over.length) return;
    if (this.capCanvas.width !== W || this.capCanvas.height !== H) { this.capCanvas.width = W; this.capCanvas.height = H; }
    drawRows(this.capCanvas, reel, over, at, this.items.sel, (l) => this.reelPage.player.layerMedia(l));
    ctx.drawImage(this.capCanvas, 0, 0);
  }

  // ---------- state changes ----------

  /** Everything an Undo step brings back: the marks plus the choices made in the right panel. */
  private editState(): EditState {
    const p = this.prefs;
    return {
      inS: this.inS, outS: this.outS, volume: this.volume, mute: this.mute, rotate: this.rotate,
      clips: this.clips.map(copyClip), nextNum: this.nextNum,
      sound: this.sound.state(), video: this.video.state(),
      reel: this.reel ? copyReel(this.reel) : null,
      prefs: { ...p },
      shotFlags: this.scenes.flags,
      markers: [...this.markers],
    };
  }

  private applyEditState(s: EditState): void {
    Object.assign(this, {
      inS: s.inS, outS: s.outS, volume: s.volume, mute: s.mute, rotate: s.rotate, clips: s.clips.map(copyClip),
      nextNum: s.nextNum,
    });
    this.sound.apply(s.sound);
    this.video.apply(s.video);
    this.reel = s.reel ? copyReel(s.reel) : null;
    this.prefs = { ...s.prefs };
    this.scenes.flags = !!s.shotFlags;
    this.markers = [...(s.markers ?? [])];
  }

  /** Records one Undo step if anything changed since the last one. */
  private commit(): void {
    const now = JSON.stringify(this.editState());
    if (now !== this.lastState) {
      if (this.lastState) this.history.record(JSON.parse(this.lastState) as EditState);
      this.lastState = now;
    }
    this.undoBtn.disabled = !this.history.canUndo;
    this.redoBtn.disabled = !this.history.canRedo;
  }

  private undoRedo(which: 'undo' | 'redo'): void {
    if (!this.path) return;
    this.commit();
    const cur = JSON.parse(this.lastState) as EditState;
    const s = which === 'undo' ? this.history.undo(cur) : this.history.redo(cur);
    if (!s) { toast(which === 'undo' ? 'Nothing to undo.' : 'Nothing to redo.', 1600); return; }
    this.applyEditState(s);
    this.lastState = JSON.stringify(s);
    this.store();
    savePrefs(this.prefs);
    this.renderAll();
  }

  /**
   * Saves the marks and redraws. `aside: false` while a slider is being dragged (no Undo step yet —
   * the step is recorded when the slider is let go); `record: false` while a timeline handle is dragged.
   */
  private changed(opts: { aside?: boolean; record?: boolean } = {}): void {
    if (opts.record !== false) this.gap = null;
    this.numberParts();
    this.fitSpan(Math.abs(this.outS - this.clock.end) < this.frame / 2);
    this.renumberParts();
    if (opts.record ?? opts.aside !== false) this.commit();
    this.store();
    savePrefs(this.prefs);
    this.renderTransport();
    this.renderTimeline();
    this.renderClipList();
    this.renderPreviewState();
    if (opts.aside !== false) this.renderAside();
  }

  private setMode(m: ToolMode): void {
    if (m !== 'cut') this.partsOpen = false;
    this.mode = m;
    this.renderAll();
  }

  /**
   * Auto edit: the cameras' clips cut where the speaker changes, and their sound clips the same way (the
   * sound follows the picture: the camera on screen is heard, with a short fade at each cut); one Undo step.
   */
  private cutByShots(shots: IdShot[], camOf: (c: VideoClip) => string | null, camOfSound: (s: SoundClip) => string | null): boolean {
    if (this.video.clips.some((c) => camOf(c) !== null && this.video.isLocked(c.track))) { toast('A camera is on a locked track.', 2400); return false; }
    this.commit();
    this.video.setClips(cutByShots(this.video.clips, camOf, shots, newVideoId));
    this.sound.setClips(cutByShots(this.sound.clips, camOfSound, shots, newSoundId, true));
    this.changed();
    return true;
  }

  /** Sync: clips moved in time, with their linked sound; one Undo step. False when a place is taken. */
  private shiftClips(by: Map<number, number>): boolean {
    const moved = this.video.clips.map((c) => (by.has(c.id) ? { ...c, start: c.start + by.get(c.id)! } : c));
    if (overlapping(moved)) { toast('Those places on the timeline are taken: make room first.', 3000); return false; }
    if (moved.some((c) => by.has(c.id) && this.video.isLocked(c.track))) { toast('A camera is on a locked track.', 2400); return false; }
    this.commit();
    this.video.setClips(moved);
    this.linkUp('video', true);
    this.changed();
    return true;
  }

  private setIn(): void {
    this.markIn(this.snap(this.t));
    this.changed();
  }

  private setOut(): void {
    this.markOut(this.snap(this.t));
    this.changed();
  }

  /**
   * Clear In / Out: the In back to the start of the timeline, the Out back to its end. One Undo
   * step.
   */
  private clearInOut(inToo: boolean, outToo: boolean): void {
    if (inToo) this.inS = 0;
    if (outToo) this.outS = this.seqEnd;
    this.changed();
  }

  /** Right-click on the ranges row: clear In / Out; on a part also Delete part (Undo brings it back). */
  private rangesMenu(e: MouseEvent, part: number | null, pin?: number): void {
    const c = part === null ? null : this.clips[part];
    // A marker: where it is on the timeline, back to its place in the file.
    const on = pin === undefined ? undefined : this.ownPieces().find((x) => pin >= x.start - 1e-6 && pin < x.start + x.length);
    const markerItems = [
      ...(on ? [{ label: 'Remove this marker', run: () => { this.markers = toggleMarker(this.markers, onFrame(fileTime(on, pin!), this.fps), this.fps).markers; this.changed(); } }] : []),
      ...(this.markers.length ? [{ label: `Remove all ${this.markers.length} markers`, run: () => { this.markers = []; this.changed(); } }] : []),
    ];
    showContextMenu(e, [
      ...(markerItems.length ? [...markerItems, 'separator' as const] : []),
      { label: 'Clear In', keys: keysOf('edit.clearIn'), run: () => this.clearInOut(true, false) },
      { label: 'Clear Out', keys: keysOf('edit.clearOut'), run: () => this.clearInOut(false, true) },
      { label: 'Clear In and Out', keys: keysOf('edit.clearInOut'), run: () => this.clearInOut(true, true) },
      ...(c ? ['separator' as const, { label: `Delete part ${part! + 1}`, run: () => { this.clips = this.clips.filter((x) => x !== c); this.changed(); } }] : []),
    ]);
  }

  /** In at `t`. Past the current Out, the Out moves to the end (as in editing programs), so the next part can be marked anywhere. */
  private markIn(t: number): void {
    const at = Math.min(t, this.seqEnd - this.frame);
    if (at >= this.outS - this.frame / 2) this.outS = this.seqEnd;
    this.inS = at;
  }

  /** Out at `t`. Before the current In, the In moves to the start. */
  private markOut(t: number): void {
    const at = Math.max(t, this.frame);
    if (at <= this.inS + this.frame / 2) this.inS = 0;
    this.outS = at;
  }

  /** Cut: keeps the current In / Out as a part in the list, so the next In / Out can be marked. */
  private addPart(): void {
    if (this.outS - this.inS < this.frame) { toast('Set In (I) and Out (O) first.'); return; }
    if (this.clips.some((p) => Math.abs(p.inS - this.inS) < this.frame / 2 && Math.abs(p.outS - this.outS) < this.frame / 2)) {
      toast('This In / Out is already in the list.');
      return;
    }
    const id = this.nextNum++;
    this.clips = [...this.clips, { id, name: `Part ${this.clips.length + 1}`, inS: this.inS, outS: this.outS, on: true }].sort((a, b) => a.inS - b.inS);
    this.changed();
    // Said at once when the new part shares footage with one already there.
    const i = this.clips.findIndex((p) => p.id === id), over = overlapsOf(this.clips, this.frame / 2)[i] ?? [];
    const also = over.length ? ` Shares footage with ${over.map((j) => this.clips[j].name).join(', ')}.` : '';
    toast(`${this.clips[i].name} added: ${hms(this.inS)} → ${hms(this.outS)}.${also}`, over.length ? 4200 : 2600);
  }

  /** The names the app gave follow time order, changed on the parts themselves (others may hold them). */
  private renumberParts(): void {
    renumber(this.clips).forEach((p, i) => { if (p !== this.clips[i]) this.clips[i].name = p.name; });
  }

  /** Tidy up…: the parts that share footage, joined or one kept, as one Undo step. */
  private tidyParts(): void {
    openTidy(this.clips, (t) => this.tc(t), this.frame, (choices, groups) => {
      const before = this.clips.length;
      this.clips = applyTidy(this.clips, groups, choices);
      this.changed();
      const gone = before - this.clips.length;
      toast(gone ? `Tidied: ${gone} part${gone === 1 ? '' : 's'} fewer, ${this.clips.length} left.` : 'Nothing changed: every part was kept.', 3200);
    });
  }

  /**
   * Snapping: where a dragged clip's ends snap — the playhead, In / Out, the parts' and every other clip's ends
   * (not those of the clip `except` on `side`, nor of its linked partner, which moves with it).
   */
  private snapPoints(side: 'video' | 'sound', except: number): number[] {
    const me = (side === 'video' ? this.video.clips : this.sound.clips).find((c) => c.id === except);
    const ends = (list: readonly VideoClip[] | typeof this.sound.clips, own: boolean) => list
      .filter((c) => !(own && c.id === except) && !(me?.link !== undefined && c.link === me.link))
      .flatMap((c) => [c.start, c.start + c.length]);
    return [this.snap(this.t), this.inS, this.outS, ...this.clips.flatMap((c) => [c.inS, c.outS]), ...ends(this.video.clips, side === 'video'), ...ends(this.sound.clips, side === 'sound')];
  }

  // ---------- linked clips ----------

  /**
   * After a change on one side, linked clips are put together again: a Razor cut on one side cuts its partner too,
   * and the partner takes the clip's place. When that would put it on a taken place (or move a picture on a locked
   * track), the change is undone.
   */
  private linkUp(side: 'video' | 'sound', done: boolean): void {
    const r = relink(this.video.clips, this.sound.clips, SEQ_IDS);
    const v = side === 'sound' ? followLinks(r.sound, r.video) : r.video, s = side === 'video' ? followLinks(r.video, r.sound) : r.sound;
    const lockedMoved = v.some((c) => this.video.isLocked(c.track) && JSON.stringify(c) !== JSON.stringify(this.video.clips.find((x) => x.id === c.id)));
    if (done && (overlapping(v) || overlapping(s) || lockedMoved) && this.lastState) {
      this.applyEditState(JSON.parse(this.lastState) as EditState);
      toast(lockedMoved ? 'Its picture is on a locked track.' : 'Its linked clip would land on a taken place.', 2400);
      return;
    }
    this.video.setClips(v);
    this.sound.setClips(s);
  }

  /** Whether clip `id` on `side` has its partner on the other side. */
  private isLinked(side: 'video' | 'sound', id: number): boolean {
    const me = (side === 'video' ? this.video.clips : this.sound.clips).find((c) => c.id === id);
    const other: ReadonlyArray<{ link?: number }> = side === 'video' ? this.sound.clips : this.video.clips;
    return me?.link !== undefined && other.some((c) => c.link === me.link);
  }

  /** Unlink: the clip and its partner move apart from now on. */
  private unlink(side: 'video' | 'sound', id: number): void {
    const me = (side === 'video' ? this.video.clips : this.sound.clips).find((c) => c.id === id), l = me?.link;
    if (l === undefined) return;
    const drop = <T extends { link?: number }>(list: readonly T[]) => list.map((c) => { if (c.link !== l) return c; const { link: _x, ...rest } = c; return rest as T; });
    this.video.setClips(drop(this.video.clips));
    this.sound.setClips(drop(this.sound.clips));
    this.changed();
  }

  /**
   * Reframe (and Reel edit) frames every clip by its own pose on the Output preview, and the big picture shows the
   * framed clip's file at its time, following the clock. In Cut every clip is laid on the black picture.
   */
  private followMain(): void {
    // Reel edit shows the sequence through Reframe's framing (a Cut part's too). A Cut part kept as filmed lays its
    // clips by their places and sizes, as Cut does.
    const framed = this.mode === 'reframe' || !!this.reelPage?.isOpen, asFilmed = this.editingPart()?.edit?.shape === 'original';
    // One shape: Cut's picture in the shape is framed as Reframe frames it (Split into parts keeps its own look).
    const cutFramed = this.mode === 'cut' && this.prefs.ratio !== 'original';
    this.video.layers.framer = framed || cutFramed ? {
      poseAt: (c, t) => (asFilmed ? this.clipFrames.layerPoseOf(c) : this.clipFrames.poseAt(c, t)),
      fit: this.prefs.fill !== 'crop', blur: this.prefs.fill === 'blur' && !asFilmed,
    } : null;
    // The big picture shows the framed clip's own file, with the frame over it.
    const v = this.preview.video, c = framed ? this.fclip() : null;
    const shown = !!c && !c.image && canPreviewNatively(c.path);
    this.preview.setMainHidden(!shown);
    if (!c || !shown) { if (!v.paused) v.pause(); return; }
    if (v.dataset.path !== c.path) { v.dataset.path = c.path; v.src = this.video.layers.urlFor(c.path); }
    const pos = Math.max(c.offset, Math.min(c.offset + fileSpan(c) - 0.01, fileTime(c, this.t)));
    // A clip at another speed plays that much faster or slower. While playing it glides into step: a
    // little faster or slower, a jump only when far out or after the clock jumped.
    const rate = this.clock.rate * speedOf(c), jumped = this.mainJumps !== this.clock.jumps;
    this.mainJumps = this.clock.jumps;
    v.playbackRate = rate;
    const off = Math.abs((v.currentTime || 0) - pos);
    if (!this.clock.playing || jumped ? off > 0.04 : glide(v, v.currentTime || 0, pos, rate)) seekTo(v, pos); else seekCancel(v);
    if (this.clock.playing && v.paused) void v.play().catch(() => undefined);
    if (!this.clock.playing && !v.paused) v.pause();
  }

  /**
   * Nudging the selected clip: Alt+← / Alt+→ one frame (with Shift five), Alt+↑ / Alt+↓ a track
   * up or down; every clip, the opened video's too. False when nothing is selected.
   */
  private nudge(key: string, five: boolean): boolean {
    const n = (five ? 5 : 1) * this.frame, dt = key === 'ArrowLeft' ? -n : key === 'ArrowRight' ? n : 0;
    const vp = this.video.pick, v = vp !== null ? this.video.clips.find((c) => c.id === vp) : undefined;
    if (v) { this.video.move(v.id, dt, key === 'ArrowUp' ? v.track + 1 : key === 'ArrowDown' ? Math.max(0, v.track - 1) : v.track, true); return true; }
    const sp = this.sound.pick, s = typeof sp === 'number' ? this.sound.state().clips.find((c) => c.id === sp) : undefined;
    // Sound tracks: A1 at the top, the next ones under it.
    if (s) { this.sound.move(s.id, dt, key === 'ArrowDown' ? s.track + 1 : key === 'ArrowUp' ? Math.max(0, s.track - 1) : s.track, true); return true; }
    return false;
  }

  /** Shift with Razor or Track select: every track — Cut's parts on V1, the video tracks and the sound tracks. */
  private allTracks(): { razor(t: number): void; moveAfter(t: number, dt: number, done: boolean): void } {
    return {
      razor: (t) => {
        const a = this.video.tools.splitAllAt(t), b = this.sound.tools.splitAllAt(t);
        // Each new picture piece is paired with its sound piece again, as a one-track Razor cut does; else the
        // pieces share one link and the next move pulls the sound away from its picture.
        if (a || b) { const r = relink(this.video.clips, this.sound.clips, SEQ_IDS); this.video.setClips(r.video); this.sound.setClips(r.sound); }
        if (this.mode === 'cut' && this.clips.some((c) => c.inS + this.frame <= t && c.outS - this.frame >= t)) this.splitHere(t);
        else if (a || b) this.changed();
      },
      moveAfter: (t, dt, done) => { this.video.tools.moveAfter(t, dt, done); this.sound.tools.moveAfter(t, dt, done); },
    };
  }

  private splitHere(at = this.t): void {
    const t = this.snap(at);
    const hit = this.clips.find((c) => c.inS + this.frame <= t && c.outS - this.frame >= t);
    if (!hit) { toast('Put the playhead inside a part to split it.'); return; }
    const first: Clip = { ...hit, outS: t }, second: Clip = { ...hit, id: this.nextNum++, name: `${hit.name} (2)`, inS: t };
    // Each half keeps only its own footage of the part's edits (audit fix, 16 Nov 2026): both kept the whole range.
    if (hit.edit) { this.refitEdit(first, hit.inS, hit.outS); this.refitEdit(second, hit.inS, hit.outS); }
    this.clips = this.clips.flatMap((c) => (c === hit ? [first, second] : [c]));
    this.changed();
  }

  /** The part's own edits moved from its range [fromIn, fromOut] to its range now; none left when no footage is. */
  private refitEdit(c: Clip, fromIn: number, fromOut: number): void {
    if (!c.edit) return;
    const reel = reelToRange(c.edit.reel, fromIn, fromOut, c.inS, c.outS);
    if (reel) c.edit = { ...c.edit, reel };
    else delete c.edit;
  }

  // ---------- Reframe per clip ----------

  /** The clip Reframe works on: the selected video clip, else the lowest one seen at the playhead. */
  private fclip(): VideoClip | null {
    // A text clip is placed on the output frame, never framed: the picture under it is.
    const p = this.video.pick, sel = p === null ? undefined : this.video.clips.find((c) => c.id === p && !c.text);
    return sel ?? seenAt(this.video.clips.filter((c) => !c.text), (tr) => this.video.isHidden(tr), this.t)[0]?.clip ?? null;
  }

  /** The playhead on the framed clip's own clock (its file's time), kept inside the clip. */
  private get ct(): number {
    const c = this.fclip();
    return c ? Math.max(c.offset, Math.min(c.offset + fileSpan(c), clipClock(c, this.t))) : this.t;
  }

  /** The framed clip's place on its clock, to a frame. */
  private snapC(t: number): number { return Math.round(t * this.fps) / this.fps; }

  /** The framed clip's framing: a clip without one shows the place its position and size give (Manual). */
  private get rfMode(): RfMode { const c = this.fclip(); return c?.frame?.mode ?? (c ? 'manual' : 'centre'); }
  private set rfMode(mode: RfMode) { this.setFrame({ mode }); }
  private get pose(): FramePose { const c = this.fclip(); return c?.frame?.pose ?? (c ? this.clipFrames.layerPoseOf(c) : { ...CENTRE }); }
  private set pose(pose: FramePose) { this.setFrame({ pose }); }
  private get motion(): Motion { return this.fclip()?.frame?.motion ?? EMPTY_MOTION; }
  private set motion(motion: Motion) { this.setFrame({ motion }); }

  /** Changes the framed clip's framing (one without it gets one first, where it is now). */
  private setFrame(change: Partial<ClipFrame>): void {
    const c = this.fclip();
    if (!c) return;
    const base = c.frame ?? newFrame('manual', this.clipFrames.layerPoseOf(c));
    this.video.setClips(this.video.clips.map((x) => (x.id === c.id ? { ...x, frame: { ...base, ...change } } : x)));
  }

  /** Where the framed clip is at the playhead: Centre, its keyframes, its one pose, or Auto's path. */
  private framePose(): FramePose {
    const c = this.fclip();
    return c ? this.clipFrames.poseAt(c, this.t) : { ...CENTRE };
  }

  /** Auto · follow person's path for the framed clip as Position keyframes (read only until changed). */
  private autoMotion(): Motion {
    const c = this.fclip();
    return c ? this.clipFrames.autoMotion(c) : EMPTY_MOTION;
  }

  /** The framed clip's picture size, once known. */
  private fclipSize(): { w: number; h: number } | undefined {
    const c = this.fclip(), s = c ? this.video.layers.sizeOf(c) : null;
    return s?.w && s.h ? s : undefined;
  }

  /** The output size framed for: the edited Cut part's shape (Reel edit), else Reframe's. */
  private reframeSize(): { w: number; h: number } {
    const part = this.editingPart(), v = this.srcSize();
    return part ? shapeSize(part.edit?.shape ?? 'original', v.w, v.h) : this.outSize();
  }

  /** Where Auto found nobody in the framed clip's file, on the sequence's clock. */
  private autoGaps(): Array<{ from: number; to: number }> {
    const c = this.fclip();
    if (!c) return [];
    const d = c.start - c.offset;
    return this.clipFrames.auto(c.path).result().gaps.map((g) => ({ from: g.from + d, to: g.to + d }));
  }

  /** A framed clip's key times on the sequence's clock (for the rows under the timeline). */
  private keysInSeq(m: Motion): Motion {
    const c = this.fclip(), d = c ? c.start - c.offset : 0;
    const sh = <K extends { t: number }>(list: K[]) => list.map((k) => ({ ...k, t: k.t + d }));
    return { pos: sh(m.pos), scale: sh(m.scale), rot: sh(m.rot) };
  }

  /** Auto → Manual: the path becomes normal Position keyframes that can be edited. */
  private autoToManual(): void {
    const a = this.autoMotion();
    this.motion = { ...this.motion, pos: a.pos.map((k) => ({ ...k, id: newKeyId() })) };
    this.rfMode = 'manual';
  }

  /**
   * Moves the picture (drag, sliders, wheel). With keyframes, the position at the playhead is saved as a ◆
   * keyframe — added, or the one here updated — so it never jumps back.
   * Without keyframes it is the position for the whole video.
   */
  /**
   * Moves, scales or turns the picture (drag, sliders, wheel). Each property is handled on its own: if it has
   * keyframes, the value at the playhead is saved as a ◆ for that property (added or updated); otherwise it is the
   * value for the whole video.
   */
  private setFramePose(p: FramePose): void {
    const v = clampPose(p);
    if (this.rfMode === 'centre') { this.rfMode = 'manual'; this.pose = v; return; }
    if (this.rfMode === 'auto') {
      // Scale or rotation only: Auto keeps following.
      if (!changedProps(this.framePose(), v).includes('pos')) { this.pose = { ...this.pose, z: v.z, r: v.r }; return; }
      // A hand-made fix: the auto path becomes keyframes (Manual), then this move is saved as one.
      this.autoToManual();
      toast('Changed to Manual: your move is saved as a keyframe.', 2400);
    }
    for (const prop of changedProps(this.framePose(), v)) {
      if (this.motion[prop].length) this.motion = putKey(this.motion, prop, this.snapC(this.ct), v, this.frame);
      else if (prop === 'pos') this.pose = { ...this.pose, x: v.x, y: v.y };
      else if (prop === 'scale') this.pose = { ...this.pose, z: v.z };
      else this.pose = { ...this.pose, r: v.r };
    }
  }

  /** ◆ at the playhead: for one property, or (the main button) for every property that has keyframes — Position if none. */
  private addKey(prop?: MotionProp): void {
    if (this.rfMode === 'auto') this.autoToManual();
    if (!this.fclip()) { toast('There is no clip at the playhead.', 2000); return; }
    const p = this.framePose(), t = this.snapC(this.ct);
    const props = prop ? [prop] : PROPS.filter((x) => this.motion[x].length);
    for (const x of props.length ? props : ['pos' as const]) this.motion = putKey(this.motion, x, t, p, this.frame);
    this.rfMode = 'manual';
    this.video.openKeys();
    this.changed();
  }

  private renderKeyRows(): void {
    const m = this.rfMode === 'auto' ? this.autoMotion() : this.rfMode === 'manual' ? this.motion : EMPTY_MOTION;
    this.keyRows.render(this.keysInSeq(m), this.selKeys, this.span, this.fps);
  }

  private deleteSelectedKeys(): void {
    if (!this.selKeys.size) return;
    this.motion = deleteKeys(this.motion, this.selKeys);
    this.selKeys = new Set();
    this.changed();
  }

  // ---------- rendering ----------

  private renderAll(): void {
    const has = !!this.path;
    this.empty.classList.toggle('hidden', has);
    this.el.querySelector('.vt-body')?.classList.toggle('hidden', !has);
    if (!has) {
      fill(this.header, this.backBtn(), this.fileBtn(), h('div', null, h('div', { class: 'muted vt-crumb' }, 'Video edit'), h('h1', null, 'No video open')));
      fill(this.empty, h('div', { class: 'tool-card' },
        h('div', { class: 'tool-title' }, 'Open a video'),
        h('div', { style: { display: 'flex', gap: '8px', marginTop: '16px', justifyContent: 'center' } },
          h('button', { class: 'btn accent', onClick: () => void this.pickFile() }, 'Choose a video…'),
          h('button', { class: 'btn', onClick: () => void this.projects.open() }, 'Open project…'))));
      return;
    }
    this.renderHeader();
    this.renderTransport();
    this.renderTimeline();
    this.renderClipList();
    this.renderPreviewState();
    this.renderAside();
    this.onTime();
  }

  private async pickFile(): Promise<void> {
    const p = await api.pickVideoFile();
    if (p) await this.open(p);
  }

  /** The File menu: New, Open, Recent, Save, Save as, Close project. */
  private fileBtn(): HTMLElement {
    return h('button', { class: 'btn', title: 'Project: New, Open, Recent, Save, Save as, Close', onClick: (e: MouseEvent) => void this.projects.menu(e) }, 'File');
  }

  /** Where the edit goes after a change: the open project (unsaved until Save), else the video's own (V7). */
  private store(): void {
    if (!this.path) return;
    if (this.projects.isOpen || this.projects.loading) this.projects.changed();
    else saveMarksSoon(this.path, this.marks());
  }

  /** Opens `video` with a project's edit (`marks`; null: a new one); true when it opened. */
  private async openWith(video: string, marks: VideoMarks | null): Promise<boolean> {
    await this.open(video, 0, 0, { marks });
    return this.path === video;
  }

  /** Close project: back to an empty Video edit. */
  private closeVideo(): void {
    flushMarks();
    ++this.loadToken;
    if (this.reelPage.isOpen) this.reelPage.close();
    this.clock.pause();
    this.preview.video.pause();
    this.preview.stop();
    this.sound.stop();
    this.preview.video.removeAttribute('src');
    this.preview.video.load();
    this.path = '';
    this.history.clear();
    this.lastState = '';
    this.renderAll();
  }

  private backBtn(): HTMLElement {
    return backButton('the gallery', 'edit.back', () => this.host.backToOrganizer());
  }

  private renderHeader(): void {
    this.undoBtn.disabled = !this.history.canUndo;
    this.redoBtn.disabled = !this.history.canRedo;
    const pj = this.projects;
    fill(this.header, this.backBtn(), this.fileBtn(),
      h('div', { style: { minWidth: '0' } },
        h('div', { class: 'muted vt-crumb ell', title: this.path }, pj.isOpen ? `Project · ${name(this.path)}` : 'Video edit'),
        h('h1', { class: 'ell', title: pj.isOpen ? pj.path ?? 'Not saved yet' : this.path }, pj.isOpen ? `${pj.name}${pj.dirty ? ' •' : ''}` : name(this.path))),
      this.copies.badge(),
      h('span', { class: 'spacer' }),
      h('div', { class: 'vt-undo' }, this.undoBtn, this.redoBtn));
    this.renderRail();
  }

  /** The right rail: the open mode is pressed while its panel shows. */
  private renderRail(): void {
    this.aside.classList.toggle('hidden', !this.asideOpen);
    const on = (id: VideoScreen) => id === 'parts' ? this.partsShown : !this.partsShown && this.mode === id;
    fill(this.railSlot, iconRail<VideoScreen>('Video tool', VIDEO_RAIL, (id) => id !== 'reel' && this.asideOpen && on(id), (id) => {
      // Reel edit draws through Reframe's framing, so Reframe is the mode behind it.
      if (id === 'reel') { if (this.mode !== 'reframe') this.setMode('reframe'); this.openReel(); return; }
      // Split into parts: its panel in Cut, in place of Output size and Cut's settings.
      if (id === 'parts') {
        if (this.partsShown && this.asideOpen) { this.asideOpen = false; this.renderRail(); return; }
        this.splitPrefs = loadSplitPrefs();
        this.partsOpen = true;
        this.asideOpen = true;
        if (this.mode !== 'cut') this.setMode('cut'); else this.renderAll();
        // The parts appear at once: nothing to find or switch on first.
        void this.makeSplitParts('open');
        return;
      }
      const wasParts = this.partsShown;
      this.partsOpen = false;
      if (this.mode === id && this.asideOpen && !wasParts) { this.asideOpen = false; this.renderRail(); return; }
      this.asideOpen = true;
      if (this.mode !== id) this.setMode(id); else if (wasParts) this.renderAll(); else this.renderRail();
    }));
  }

  private renderTransport(): void {
    const paused = !this.clock.playing;
    fill(this.playBtn, icon(paused ? 'play' : 'pause', 18));
    this.playBtn.setAttribute('aria-label', paused ? 'Play (Space)' : 'Pause (Space)');
    this.playBtn.onclick = () => this.togglePlay();
    const step = (n: number) => () => { this.clock.pause(); this.seek(this.snap(this.t) + n * this.frame); };
    // One row of icons under the picture, like a video editor's monitor; each says what it
    // does and its key when pointed at.
    const b = (glyph: IconName, label: string, run: () => void, cls = '') =>
      h('button', { class: 'vt-tbtn ' + cls, 'aria-label': label, title: label, onClick: run }, icon(glyph, 17));
    const sep = () => h('span', { class: 'vt-sep', 'aria-hidden': 'true' });
    const edit = this.mode === 'cut'
      ? [b('addPart', withKey('Add part — keep this start / end as a part', 'edit.addPart'), () => this.addPart(), 'accent'),
        this.clips.length ? b('split', withKey('Split the part under the playhead', 'edit.split'), () => this.splitHere()) : null]
      : [b('keyAdd', 'Add keyframe here', () => this.addKey(), 'accent')];
    fill(this.transport,
      this.tcLabel,
      h('span', { class: 'spacer' }),
      h('div', { class: 'vt-tgroup' },
        b('markIn', withKey('Set start', 'edit.markIn'), () => this.setIn()),
        b('markOut', withKey('Set end', 'edit.markOut'), () => this.setOut()),
        b('clearInOut', withKey('Clear In and Out', 'edit.clearInOut'), () => this.clearInOut(true, true))),
      sep(),
      h('div', { class: 'vt-tgroup' },
        b('goIn', withKey('Go to start', 'edit.goIn'), () => this.seek(this.inS)),
        b('stepBack', withKey('Back one frame', 'edit.frameBack'), step(-1)),
        this.playBtn,
        b('stepFwd', withKey('Forward one frame', 'edit.frameFwd'), step(1)),
        b('goOut', withKey('Go to end', 'edit.goOut'), () => this.seek(this.outS))),
      sep(),
      h('div', { class: 'vt-tgroup' }, edit),
      sep(),
      b('snapshot', withKey('Snapshot — save this frame as a picture', 'edit.still'), () => void this.takeStill()),
      b('marker', withKey('Add marker at this frame', 'edit.marker'), () => this.addMarker()),
      b('snapshots', 'Snapshot all — a picture of every In / Out clip and marker', () => this.snapshotAll()),
      // Edit audio: the sound at the playhead in the Audio tool; Done comes back here.
      b('wave', 'Edit audio — the sound at the playhead, in the Audio tool', () => this.editAudioHere()),
      sep(),
      this.scenes.buttons(b),
      h('span', { class: 'spacer' }),
      // The In / Out list: hidden until asked for; the count says how many parts there are.
      h('span', { class: 'vt-tright' }, this.mode === 'cut' ? h('button', {
        class: 'vt-tbtn vt-listbtn', 'aria-pressed': String(this.listOpen), 'aria-label': `In / Out list (${this.clips.length})`, title: `In / Out list (${this.clips.length})`,
        onClick: () => { this.listOpen = !this.listOpen; this.renderTransport(); this.renderClipList(); },
      }, icon('list', 17), this.clips.length ? h('span', { class: 'vt-count' }, String(this.clips.length)) : null) : null));
    this.onTime();
  }

  private renderTimeline(): void {
    // Keyframe rows only when opened from V1 (or by adding a keyframe).
    const keys = this.mode === 'reframe' && this.video.keysOpen;
    // The Captions row above the keyframe and sound rows, when there are captions.
    const caps = [...(this.renderTextRow() ? [this.textRow.el] : []), ...(this.renderCaptionRow() ? [this.capRow.el] : [])];
    this.timeline.setRows(keys ? [...caps, this.keyRows.el, this.sound.rows.el] : [...caps, this.sound.rows.el]);
    if (keys) this.renderKeyRows();
    this.sound.renderRows();
    this.timeline.setAbove([this.video.rows.el]);
    this.video.renderRows();
    const main = this.video.mainLabel();
    this.timeline.setMain(main.label, main.lane, main.thin, main.hidden);
    this.timeline.setModel({
      mode: this.mode, duration: this.span, fps: this.fps, inS: this.inS, outS: this.outS,
      fadeIn: this.prefs.fadeIn, fadeOut: this.prefs.fadeOut,
      clips: this.clips.map((c, i) => ({ num: i + 1, name: c.name, color: CLIP_COLORS[i % CLIP_COLORS.length], on: c.on, inS: c.inS, outS: c.outS })),
      keys: [],
      gaps: this.rfMode === 'auto' && this.fclip() ? this.autoGaps() : [],
      shots: this.scenes.marks(),
      pins: shotMarks(this.ownPieces(), this.markers),
    });
    this.drawGap();
    // The one editor shows the same tracks: keep its timeline and panels in step.
    if (this.reelPage?.isOpen) this.reelPage.render();
  }

  /**
   * A gap picked: a click on empty space in a track between two clips,
   * or before the first, picks that gap; Delete closes it.
   */
  private pickGap(row: { kind: 'video' | 'sound'; track: number } | null, t: number): void {
    this.gap = null;
    if (row) {
      const clips = row.kind === 'video' ? this.video.clips.filter((c) => c.track === row.track) : this.sound.clips.filter((c) => c.track === row.track);
      let from = 0, to = Infinity, inside = false;
      for (const c of clips) {
        const end = c.start + c.length;
        if (c.start < t && end > t) inside = true;
        if (end <= t + 1e-6) from = Math.max(from, end);
        if (c.start >= t - 1e-6) to = Math.min(to, c.start);
      }
      if (!inside && Number.isFinite(to) && to - from >= this.frame) this.gap = { kind: row.kind, track: row.track, start: from, end: to };
    }
    this.drawGap();
  }

  /** The picked gap lit in its track. */
  private drawGap(): void {
    this.timeline.el.querySelectorAll('.tl-pickgap').forEach((x) => x.remove());
    const g = this.gap;
    // A clip selected since: the gap is let go.
    if (g && (this.video.pick !== null || this.video.picks.size || this.sound.pick !== null || this.sound.picks.size)) this.gap = null;
    if (!this.gap || !this.span) return;
    const lane = g!.kind === 'video'
      ? (g!.track === 0 ? this.timeline.el.querySelector<HTMLElement>('.vr-mainlane') : this.timeline.el.querySelector<HTMLElement>(`[data-vtrack="${g!.track}"] .sr-lane`))
      : this.timeline.el.querySelector<HTMLElement>(`[data-atrack="${g!.track}"] .sr-lane`);
    lane?.append(h('div', { class: 'tl-pickgap', 'aria-hidden': 'true', style: { left: `${(g!.start / this.span) * 100}%`, width: `${((g!.end - g!.start) / this.span) * 100}%` } }));
  }

  /**
   * Delete on a picked gap: everything after it moves up on every track, so the clips join and stay in sync;
   * when a clip on another track is inside the gap, or a track is locked, nothing moves (said).
   */
  private closeGap(): void {
    const g = this.gap;
    if (!g) return;
    const across = (c: { start: number; length: number }) => c.start < g.end - 1e-3 && c.start + c.length > g.start + 1e-3;
    if (this.video.clips.some(across) || this.sound.clips.some(across)) { toast('A clip on another track is in this gap.', 2400); return; }
    const lockedV = this.video.clips.find((c) => c.start >= g.end - 1e-3 && this.video.isLocked(c.track));
    if (lockedV) { toast(`V${lockedV.track + 1} is locked.`, 2000); return; }
    this.gap = null;
    this.cutTime([{ start: g.start, end: g.end }]);
  }

  /** The editor's track rows: the tracks on the reel's clock, edited by the track editors. */
  private trackLanes(): TrackLanes {
    const open = (tool: 'video' | 'reframe') => { this.reelPage.tool = tool; this.reelPage.render(); };
    return new TrackLanes({
      parts: () => this.curReel().parts,
      video: () => { const st = this.video.state(); return { clips: st.clips, tracks: st.tracks, pick: this.video.pick }; },
      sound: () => { const st = this.sound.state(); return { ...st, linkedMute: this.mute, pick: this.sound.pick }; },
      videoPath: () => this.path,
      keys: () => { const m = this.keysInSeq(this.motion); return this.rfMode === 'manual' ? [...new Set([...m.pos, ...m.scale, ...m.rot].map((k) => k.t))] : []; },
      selectVideo: (id) => { this.video.select(id); open('video'); },
      moveVideo: (id, dt, dRow, done) => this.video.moveBy(id, dt, dRow, done),
      trimVideo: (id, edge, dt, done) => this.video.trim(id, edge, dt, done),
      toggleVideo: (t, what) => this.video.toggle(t, what),
      selectSound: (pick) => { this.sound.select(pick); open('video'); },
      moveSound: (id, dt, done) => { const c = this.sound.state().clips.find((x) => x.id === id); if (c) this.sound.move(id, dt, c.track, done); },
      trimSound: (id, edge, dt, done) => this.sound.trim(id, edge, dt, done),
      toggleSound: (t, what) => this.sound.toggleTrack(t, what),
      seekVideo: (k) => { const sp = reelSpans(this.curReel().parts, k, k + 1e-3)[0]; if (sp) this.reelPage.player.seek(sp.at); open('reframe'); },
      addKey: () => this.addKey(),
    });
  }

  private renderPreviewState(): void {
    // One shape for all of Video edit: Cut and Parts show the shape chosen in Reframe, framed as there.
    const shaped = this.mode === 'cut' && this.prefs.ratio !== 'original';
    // The frame's label as the button says it ("Reel 9:16").
    this.preview.setShape(shaped ? { ...this.outSize(), label: RATIOS.find((x) => x.id === this.prefs.ratio)?.label ?? '' } : null, this.prefs.safeZone);
    this.preview.setRotation(this.mode === 'cut' ? this.rotate : 0);
    this.preview.drawCaps();
    const f: string[] = [];
    if (this.mode === 'cut' && this.prefs.fadeIn) f.push(`Fade in ${this.prefs.fadeIn} s`);
    if (this.mode === 'cut' && this.prefs.fadeOut) f.push(`Fade out ${this.prefs.fadeOut} s`);
    this.preview.setFadeBadge(f.join(' · '));
    // The video's own sound and the sound tracks are used in every mode.
    this.sound.syncPreview();
    this.video.syncPreview();
    this.followMain();
    this.renderReframeView();
    this.cutBox.refresh(true);
  }

  /** The output size for a ratio (the chosen one by default; Original: the video's own size). */
  private outSize(ratio = this.prefs.ratio): { w: number; h: number; label: string } {
    const r = RATIOS.find((x) => x.id === ratio) ?? RATIOS[1];
    if (r.id === 'original') {
      const v = this.srcSize(), even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
      return { w: even(v.w), h: even(v.h), label: 'original' };
    }
    return r.id === 'custom' ? { w: this.prefs.customW, h: this.prefs.customH, label: 'Custom' } : { w: r.w, h: r.h, label: r.id };
  }

  private renderReframeView(): void {
    // A Cut part in Reel edit: its shape — Original as filmed, or a reel shape with Reframe's framing.
    const part = this.editingPart();
    if (part) {
      const shape = part.edit?.shape ?? 'original', v = this.srcSize(), s = shapeSize(shape, v.w, v.h);
      const label = SHAPES.find(([id]) => id === shape)?.[1] ?? '';
      this.preview.setReframe(shape === 'original'
        ? { ...s, fill: 'crop', color: this.prefs.color, pose: { x: 50, y: 50, z: 100, r: 0 }, safe: false, label }
        : { ...s, fill: this.prefs.fill, color: this.prefs.color, pose: this.framePose(), safe: false, label, src: this.fclipSize() });
      return;
    }
    if (this.mode !== 'reframe') { this.preview.setReframe(null); return; }
    const o = this.outSize(), b = this.fclip()?.cell;
    // A clip in a grid box is framed inside it.
    const cell = b ? { x: (o.w * b.x) / 100, y: (o.h * b.y) / 100, w: (o.w * b.w) / 100, h: (o.h * b.h) / 100 } : undefined;
    this.preview.setReframe({ w: o.w, h: o.h, fill: this.prefs.fill, color: this.prefs.color, pose: this.framePose(), safe: this.prefs.safeZone, label: o.label, src: this.fclipSize(), ...(cell ? { cell } : {}) });
  }

  /** Cut: the parts list, shown when the list button on the icon bar is pressed. */
  private renderClipList(): void {
    const show = this.mode === 'cut' && this.clips.length > 0 && this.listOpen;
    this.main.classList.toggle('clips', show);
    this.clipList.classList.toggle('hidden', !show);
    if (!show) return;
    cutList(this.clipList, this.clips, (t) => this.tc(t), (c, i) => this.partFile(c, i), {
      editPart: (c) => this.openPart(c),
      batch: () => void this.captionAll(),
      changed: () => this.changed(),
      play: (c) => { this.seek(c.inS); this.stopAt = c.outS; this.clock.end = this.seqEnd; this.clock.play(); },
      edit: async (c) => {
        if (c.edit && !(await confirmDialog('Back into In / Out?', 'Its own edits (Reel edit) will be removed.', 'Remove edits'))) return;
        this.inS = c.inS; this.outS = c.outS; this.clips = this.clips.filter((x) => x !== c); this.changed(); this.seek(c.inS);
      },
      remove: (c) => { this.clips = this.clips.filter((x) => x !== c); this.changed(); },
      clear: () => { this.clips = []; this.changed(); },
      csv: () => void this.exportCsv(),
      tidy: () => this.tidyParts(),
    }, this.frame);
  }

  /** The file a ticked part saves as: by the name pattern, or "" when the parts are joined. */
  private partFile(c: Clip, i: number): string {
    if (this.joined()) return '';
    return patternName(this.prefs.pattern, { file: splitExt(name(this.path)).base, number: i + 1, name: c.name, total: this.clips.length }) + this.exportExtGuess();
  }

  private async exportCsv(): Promise<void> {
    const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const rows = [['Number', 'Name', 'In', 'Out', 'Length (s)', 'Save'].join(',')]
      .concat(this.clips.map((c, i) => [i + 1, q(c.name), this.tc(c.inS), this.tc(c.outS), (c.outS - c.inS).toFixed(3), c.on ? 'yes' : 'no'].join(',')));
    const base = splitExt(this.path).base;
    const saved = await api.saveTextFile(rows.join('\r\n') + '\r\n', `${base}_parts.csv`, 'CSV file', 'csv');
    if (saved) toast(`Saved ${name(saved)}`);
  }

  // ---------- right panel ----------

  private section(title: string, ...children: Child[]): HTMLElement {
    return h('section', { class: 'vt-sec' }, h('div', { class: 'section-label' }, title), ...children);
  }

  /** Toggle buttons where one is pressed (fades, fill). */
  private choice<T>(label: string, opts: Array<[T, string]>, current: T, pick: (v: T) => void, off: (v: T) => string | null = () => null): HTMLElement {
    return h('div', { class: 'fp-choice', role: 'group', 'aria-label': label, style: { gridTemplateColumns: `repeat(${opts.length}, minmax(0, 1fr))` } },
      opts.map(([v, text]) => {
        const why = off(v);
        return h('button', { 'aria-pressed': String(current === v), disabled: !!why && current !== v, title: why ?? undefined, onClick: () => pick(v) }, text);
      }));
  }

  /** The rows' pictures and layers (reel-pictures.ts) for each request, from its own reel at its own picture size. */
  private async withTextPictures(reqs: ExportRequest[]): Promise<ExportRequest[]> {
    return Promise.all((await Promise.all(reqs.map(async (r) => this.withTextClips(await this.withClipSizes(r))))).map(async (r) => {
      const reel = this.reelOf.get(r) ?? (r.reel ? this.reel : null);
      if (!r.reel || !reel || !r.reframe) return r;
      return { ...r, reel: { ...r.reel, texts: await reelPictures(reel, r.reframe.width, r.reframe.height, (l) => this.layerSize(l)) } };
    }));
  }

  /**
   * Text clips: each one's words drawn at the export's size into a picture in the app's temporary folder, laid
   * like a photo filling the frame in its track's place. An animated text comes in and goes out as frames, 30 a
   * second, drawn as the preview draws them, with the still picture between; the clip's fades go on its first and last
   * pieces. The request keeps its reel.
   */
  private async withTextClips(r: ExportRequest): Promise<ExportRequest> {
    type Clip = NonNullable<ExportRequest['seq']>['clips'][number] & { text?: ReelText };
    const seq = r.seq;
    if (!seq || !(seq.clips as Clip[]).some((c) => c.text)) return r;
    const W = Math.max(2, Math.round(seq.width / 2) * 2), H = Math.max(2, Math.round(seq.height / 2) * 2);
    const made = await Promise.all((seq.clips as Clip[]).map(async ({ text, ...c }) => {
      if (!text) return [c];
      const tx = { ...text, start: 0 }, { din, dout } = animDurs(tx, tx.length);
      const runs = await Promise.all(textFrames(tx, W, H).map(async (r) => ({ from: r.start, to: r.end, path: await api.writeTempSeq(r.frames).catch(() => null), frames: true })));
      const still = tx.length - din - dout > 1e-3
        ? [{ from: din, to: tx.length - dout, path: await api.writeTempPng(textPicture(tx, W, H)).catch(() => null), frames: false }] : [];
      const pieces = [...runs, ...still].filter((p) => p.path && p.to - p.from > 1e-3).sort((a, b) => a.from - b.from);
      return pieces.map((p, k) => ({
        ...c, path: p.path!, image: true, offset: p.from, start: c.start + p.from, length: p.to - p.from, x: 50, y: 50, size: 100,
        fadeIn: k === 0 ? c.fadeIn : 0, fadeOut: k === pieces.length - 1 ? c.fadeOut : 0, ...(p.frames ? { frames: true } : {}),
      }));
    }));
    const clips = made.flat();
    const out = { ...r, seq: { ...seq, clips } }, reel = this.reelOf.get(r);
    if (reel) this.reelOf.set(out, reel);
    if (this.asFilmed.has(r)) this.asFilmed.add(out);
    return out;
  }

  /** Type tool: a click on a text clip selects it; elsewhere a new text clip goes down there. */
  private typeText(e: MouseEvent, x: number, y: number): void {
    const hit = this.video.layers.hitAt(e, this.preview.pictureCanvas());
    if (hit?.c.text) { this.video.select(hit.c.id); return; }
    this.addTextClip(x, y);
  }

  /** A new text clip at the playhead: "Your text", 5 s, on a free upper track. */
  private addTextClip(x: number, y: number): void {
    const font = this.fonts.includes('Segoe UI') ? 'Segoe UI' : this.fonts[0] ?? 'Segoe UI';
    this.video.addText(newText(0, TEXT_SECONDS, font), this.snap(this.t), x, y);
  }

  /** A text clip's own settings: the words, font, style and animation, as Reel's texts have them. */
  private textTab: TextTab = 'style';
  private textSide: AnimSide = 'in';
  private textClipPanel(c: VideoClip): HTMLElement[] {
    const t = c.text!;
    return [textSheet({ ...t, start: 0, length: c.length }, this.fonts, {
      set: (ch, done) => {
        const now = this.video.clips.find((x) => x.id === c.id)?.text;
        if (!now) return;
        const { start: _s, length: _l, ...rest } = ch;
        const text = { ...now, ...rest };
        this.video.set(c.id, { text, name: text.text }, done);
        if (!done) this.preview.drawCaps();
      },
      remove: () => { this.video.pick = c.id; this.video.deleteSelected(); },
    }, {
      tab: this.textTab, side: this.textSide,
      setTab: (x) => { this.textTab = x; this.renderAside(); },
      setSide: (x) => { this.textSide = x; this.renderAside(); },
      showAnim: () => undefined,
    })];
  }

  /**
   * A turned clip is placed by its picture size: sizes the preview has not loaded yet are read from the file.
   * The request keeps its reel.
   */
  private async withClipSizes(r: ExportRequest): Promise<ExportRequest> {
    const need = (c: NonNullable<ExportRequest['seq']>['clips'][number]) => !!c.frame && !c.frame.srcW && (!!c.frame.r || c.frame.motion.rot.length > 0);
    if (!r.seq?.clips.some(need)) return r;
    const clips = await Promise.all(r.seq.clips.map(async (c) => {
      if (!need(c)) return c;
      const p = await api.probeFull(c.path).catch(() => null), side = p?.rotation === 90 || p?.rotation === 270;
      return p?.width && p.height ? { ...c, frame: { ...c.frame!, srcW: side ? p.height : p.width, srcH: side ? p.width : p.height } } : c;
    }));
    const out = { ...r, seq: { ...r.seq, clips } }, reel = this.reelOf.get(r);
    if (reel) this.reelOf.set(out, reel);
    return out;
  }

  /** A layer file's picture size: from the reel's player when it has loaded it, else from FFmpeg. */
  private async layerSize(l: ReelLayer): Promise<{ w: number; h: number } | null> {
    const m = mediaSize(this.reelPage.player.layerMedia(l));
    if (m.w && m.h) return m;
    const p = await api.probeFull(l.path).catch(() => null);
    return p?.width && p.height ? { w: p.width, h: p.height } : null;
  }

  /** The first reel: the Reframe start and end as one part (the whole video if they are not set). */
  private freshReel(): ReelState {
    const out = this.outS > this.inS ? this.outS : this.seqEnd;
    const r = this.reel;
    return { parts: reelFromRange(this.outS > this.inS ? this.inS : 0, out), look: { ...(r?.look ?? NO_LOOK) }, music: r?.music ?? [], texts: r?.texts ?? [], stickers: r?.stickers ?? [], layers: r?.layers ?? [], mainRow: r?.mainRow ?? 0, videoVolume: r?.videoVolume ?? 1, cover: null };
  }

  /** Under the Output preview: Reel edit, and what the reel is now. */
  private renderReelButton(): void {
    const r = this.reel;
    const len = r ? reelLength(r.parts) : 0;
    fill(this.preview.outActions,
      h('button', { class: 'btn accent rp-open', onClick: () => this.openReel() }, icon('reel', 15), 'Reel edit'),
      r ? h('div', { class: 'mono muted vt-small' }, `${r.parts.length} part${r.parts.length === 1 ? '' : 's'} · ${Math.floor(len / 60)}:${String(Math.round(len % 60)).padStart(2, '0')}`) : null);
  }

  /**
   * Clips chosen together in the gallery: a new, untitled project with an empty timeline
   * and all of them in the Project panel, to be dragged in. Each video's own saved edit is left as it is.
   */
  async openClean(paths: string[]): Promise<void> {
    const first = paths.find((p) => kindOf(name(p)) === 'video');
    if (!first || !(await this.projects.newFrom(first)) || this.path !== first) return;
    this.video.setClips([]);
    this.sound.setClips([]);
    this.clips = [];
    this.reel = null;
    this.markers = [];
    this.inS = 0;
    this.outS = 0;
    this.project = [...paths];
    this.projectPanel.render();
    this.projectPanel.unfold();
    this.changed();
    this.renderAll();
    this.history.clear();
    this.lastState = JSON.stringify(this.editState());
  }

  /** Clips chosen together in the gallery: all in the Project panel (the ones there already are kept). */
  addToProject(paths: string[]): void {
    if (!this.path || !paths.length) return;
    this.projectPanel.add(paths);
    this.projectPanel.unfold();
  }

  openAdvanced(path: string): void {
    if (this.path !== path || !this.duration) return;
    if (this.reelPage.isOpen) { this.reelPage.close(); this.clock.release(); this.editingId = null; }
    this.asideOpen = true;
    this.setMode('cut');
  }

  openReelEdit(path: string): void {
    if (this.path !== path || !this.duration) return;
    this.setMode('reframe');
    this.openReel();
  }

  private openReel(): void {
    if (!this.reel) { this.reel = this.freshReel(); this.changed(); }
    this.clock.pause();
    this.preview.video.pause();
    this.reelPage.open();
  }

  private renderAside(): void {
    if (!this.path) return;
    // Reframe's panel: the shape (Portrait / Landscape) first, then the rest.
    const rf = this.mode === 'cut' ? [] : this.reframePanel();
    const parts = this.mode === 'cut' ? (this.partsOpen ? this.partsPanelEls() : this.cutPanel()) : [...rf.slice(0, 1), this.podcast.section(), ...rf.slice(1)];
    // The one Export, the same at the bottom of every panel.
    fill(this.aside, this.items.section(), parts, this.captionsPanel(), this.video.panel(), this.saveSection());
    this.renderReelButton();
    // Reel edit's Reframe tool shows the same settings: keep them in step.
    if (this.reelPage.isOpen && this.reelPage.tool === 'reframe') this.reelPage.render();
  }

  /** Split into parts' panel shows: open, and in Cut. */
  private get partsShown(): boolean {
    return this.partsOpen && this.mode === 'cut';
  }

  /** The parts Make parts would make: In to Out of the timeline, each the chosen length. */
  private partsPlan(): SplitPart[] {
    const r = this.partsRange();
    return splitPlan(r.from, r.to, this.splitPrefs.len, this.splitPrefs.last);
  }

  /** In / Out when they mark a stretch of at least a second that is not the whole timeline; else null. */
  private partsInOutRange(): { from: number; to: number } | null {
    const end = this.seqEnd, a = this.inS, b = this.outS || end;
    if (b - a < 1 || (a < this.frame && Math.abs(b - end) < this.frame)) return null;
    return { from: a, to: b };
  }

  /** What is split: the whole video, or In to Out when that is ticked. */
  private partsRange(): { from: number; to: number } {
    const io = this.partsInOut ? this.partsInOutRange() : null;
    return io ?? { from: 0, to: this.seqEnd };
  }

  /** Why no parts can be made now (null: they can), said in the panel instead of nothing happening. */
  private partsCannot(plan: SplitPart[]): string | null {
    if (plan.length) return null;
    return this.seqEnd < 0.1 ? 'There is nothing on the timeline to split yet.' : 'This stretch is too short to split.';
  }

  /** The part at `t` for the Reel layout's text: its place among the ticked parts, or in the plan before any are made. */
  private partNumberAt(t: number): { n: number; total: number; clip?: Clip } {
    const on = this.clips.filter((c) => c.on);
    if (on.length) {
      const i = on.findIndex((c) => t >= c.inS && t < c.outS);
      return { n: i >= 0 ? i + 1 : Math.max(1, on.filter((c) => c.inS <= t).length), total: on.length, ...(i >= 0 ? { clip: on[i] } : {}) };
    }
    const plan = this.partsPlan(), j = plan.findIndex((x) => t >= x.start && t < x.end);
    return { n: j >= 0 ? j + 1 : 1, total: Math.max(1, plan.length) };
  }

  private partsPanelEls(): HTMLElement[] {
    const p = this.splitPrefs, plan = this.partsPlan(), equal = this.partsEqual(plan);
    queueMicrotask(() => this.renderSaveStatus());
    const els = partsPanel({
      prefs: p, inOut: this.partsInOutRange(), onlyInOut: this.partsInOut && !!this.partsInOutRange(), plan,
      rows: this.clips.map((c) => ({ from: c.inS, to: c.outS, on: c.on })), equal,
      earlier: !this.partsAuto, kept: !equal && this.partsKey() === this.partsKept, cannot: this.partsCannot(plan),
      current: this.clips.findIndex((c) => this.t >= c.inS && this.t < c.outS), 
      // The part's number text layer: its own words, or the pattern's.
      bottom: (() => {
        const at = this.partNumberAt(this.t), t = at.clip ? this.partClips(at.clip, 'number')[0]?.text : undefined;
        return at.clip ? { n: at.n, total: at.total, text: t?.text ?? partText(p.bottom, at.n, at.total), own: !!t && !VideoTool.autoNumber(t) } : null;
      })(),
      own: this.clips.filter((c) => this.partClips(c, 'number').some((v) => !VideoTool.autoNumber(v.text!))).length,
      setBottom: (text, done) => {
        const at = this.partNumberAt(this.t), c = at.clip;
        if (!c) return;
        // The automatic text typed back, or nothing: the part follows the pattern again.
        const auto = !text.trim() || text === partText(p.bottom, at.n, at.total), words = auto ? partText(p.bottom, at.n, at.total) : text;
        const has = this.partClips(c, 'number');
        if (has.length) this.setWords(has, words, { auto }); else this.putPartText(c, 'number', words, auto);
        if (done) this.changed(); else this.partTextsShown();
      },
      resetBottoms: () => {
        this.mapTextClips((v) => (v.part && v.text!.partNo ? { ...v, text: { ...v.text!, auto: true } } : v));
        this.changed();
        toast('Every part shows its automatic number text again.', 3200);
      },
      base: splitExt(name(this.path)).base,
      section: (title, ...children) => this.section(title, ...children),
      choice: (label, opts, current, pick) => this.choice(label, opts, current, pick),
      planChanged: () => { saveSplitPrefs(p); void this.makeSplitParts('plan'); },
      // A look choice (shape, space, size): the parts' texts take it; one Undo step.
      changed: () => { saveSplitPrefs(p); this.restylePartTexts(); this.changed(); this.renderPreviewState(); },
      // Typing the top text or the pattern: every part's text follows at once; the Undo step when the box is left.
      typed: () => { saveSplitPrefs(p); this.setTitleAll(p.title); this.numberParts(); this.partTextsShown(); },
      textDone: () => this.changed(),
      // Replace was asked for in the panel's own words: no second question (Ctrl+Z brings the parts back).
      remake: () => void this.makeSplitParts('remake'),
      keep: () => { this.partsKept = this.partsKey(); this.renderAside(); },
      setOnlyInOut: (on) => { this.partsInOut = on; void this.makeSplitParts('plan'); },
      play: (i) => { const c = this.clips[i]; if (!c) return; this.seek(c.inS); this.stopAt = c.outS; this.clock.end = this.seqEnd; this.clock.play(); },
      tick: (i, on) => { const c = this.clips[i]; if (c) { c.on = on; this.changed(); } },
      tickAll: (on) => { this.clips.forEach((c) => { c.on = on; }); this.changed(); },
      exportAll: () => void this.doExport(),
      lookText: this.lookWords(), isReel: this.prefs.ratio === '9:16' && this.prefs.fill !== 'crop',
      makeReel: () => { this.useFraming('9:16', this.prefs.fill === 'crop' ? 'blur' : this.prefs.fill); },
      openReframe: () => this.openReframePanel(),
      oldReel: this.oldReelOffer(),
      useOldReel: () => { const sp = this.splitPrefs.space; this.markOldReel(); this.useFraming('9:16', sp === 'black' ? 'black' : sp === 'white' ? 'color' : 'blur', sp === 'white' ? '#FFFFFF' : undefined); },
      keepFraming: () => { this.markOldReel(); this.renderAside(); },
    });
    // The list keeps its place when the panel is drawn again (a tick, a choice).
    const list = els[1].querySelector<HTMLElement>('.vt-pp-list');
    if (list) {
      list.addEventListener('scroll', () => { this.partsScroll = list.scrollTop; });
      queueMicrotask(() => { list.scrollTop = this.partsScroll; });
    }
    // Marked as drawn, so the panel is drawn again only when the playhead goes into another part.
    this.partsRow = this.clips.findIndex((c) => this.t >= c.inS && this.t < c.outS);
    return els;
  }

  /** The parts on the timeline are the plan's equal parts. */
  private partsEqual(plan = this.partsPlan()): boolean {
    const made = this.planClips(plan);
    return made.length === this.clips.length && made.every((m, i) => Math.abs(m.inS - this.clips[i].inS) < this.frame / 2 && Math.abs(m.outS - this.clips[i].outS) < this.frame / 2);
  }

  private planClips(plan: SplitPart[]): Array<{ inS: number; outS: number }> {
    return plan.map((x) => ({ inS: this.snap(x.start), outS: this.snap(x.end) })).filter((c) => c.outS - c.inS >= this.frame);
  }

  /** Where the parts are now, to tell whether they were changed by hand since the panel made them. */
  private partsKey(): string {
    return this.clips.map((c) => `${c.inS.toFixed(3)}-${c.outS.toFixed(3)}`).join(',');
  }

  /**
   * The equal parts put on the timeline, one Undo step: at once when the panel opens on a video with no parts,
   * and again when the length changes, as long as nobody changed them by hand; otherwise only after asking.
   */
  private async makeSplitParts(why: 'open' | 'plan' | 'remake'): Promise<void> {
    const plan = this.partsPlan(), n = this.clips.length, mine = n > 0 && this.partsKey() !== this.partsAuto;
    if (why === 'open' && n) return;
    if (!plan.length) { const why2 = this.partsCannot(plan); if (why2 && why !== 'open') toast(why2, 3600); this.renderAside(); return; }
    if (mine && why !== 'remake' && !(await confirmDialog('Replace your parts?',
      `Replace your ${n} part${n === 1 ? '' : 's'} with ${plan.length} equal part${plan.length === 1 ? '' : 's'} of ${Math.round(this.splitPrefs.len)} s?`, 'Replace'))) { this.renderAside(); return; }
    let id = this.clips.reduce((x, c) => Math.max(x, c.id), 0);
    this.clips = this.planClips(plan).map((c, i) => ({ id: ++id, name: `Part ${i + 1}`, inS: c.inS, outS: c.outS, on: true }));
    this.nextNum = this.clips.reduce((x, c) => Math.max(x, c.id + 1), this.clips.length + 1);
    this.partsAuto = this.partsKey();
    this.partsKept = '';
    this.partsScroll = 0;
    this.changed();
    if (mine) toast(`Replaced with ${this.clips.length} equal part${this.clips.length === 1 ? '' : 's'}.`, 3600);
  }

  /** The part under the playhead marked in the panel's list while it plays. */
  private markPartsRow(): void {
    if (!this.partsShown) return;
    const i = this.clips.findIndex((c) => this.t >= c.inS && this.t < c.outS);
    if (i === this.partsRow) return;
    this.partsRow = i;
    const list = this.aside.querySelector<HTMLElement>('.vt-pp-list');
    if (!list) return;
    list.querySelectorAll('.vt-pp-row').forEach((r, k) => r.classList.toggle('on', k === i));
    if (this.splitPrefs.shape === 'reel' && !isTyping(document.activeElement)) { this.renderAside(); return; }
    const row = list.children[i] as HTMLElement | undefined;
    // Only the list scrolls, never the panel around it.
    if (row && (row.offsetTop < list.scrollTop || row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight)) list.scrollTop = row.offsetTop - list.clientHeight / 3;
  }

  /**
   * Export all parts: the ticked parts in order, each its own file in a "<video> - parts" folder
   * (<video>_Part_01…), in the shape chosen; the Reel layout with its texts ("Part 3 of 66" for the third).
   */
  /** The one shape and how the picture sits in it, in words. */
  private lookWords(): string {
    if (this.prefs.ratio === 'original') return 'Original (as filmed)';
    const name = this.prefs.ratio === '9:16' ? 'Portrait 9:16' : this.prefs.ratio === '16:9' ? 'Landscape 16:9' : RATIOS.find((x) => x.id === this.prefs.ratio)?.label ?? this.prefs.ratio;
    const fill = this.prefs.fill === 'crop' ? 'filling the frame (sides cut off)' : `the whole picture, ${({ blur: 'blurred', black: 'black', color: this.prefs.color.toUpperCase() === '#FFFFFF' ? 'white' : 'coloured' } as Record<string, string>)[this.prefs.fill] ?? ''} space`;
    return `${name} · ${fill}`;
  }

  /** The shape and fill set (Reframe's own settings); the parts' texts move to the new space; one Undo step. */
  private useFraming(ratio: string, fill: Prefs['fill'], color?: string): void {
    this.prefs.ratio = ratio;
    this.prefs.fill = fill;
    if (color) this.prefs.color = color;
    this.restylePartTexts();
    this.changed();
    toast(`Shape: ${this.lookWords()}.`, 4000);
  }

  /** The Parts panel's Reel look was used in an older project and Reframe does not fit the picture: offered once. */
  private oldReelOffer(): string | null {
    let asked = false;
    try { asked = localStorage.getItem('visai.reelLookMoved') === '1'; } catch { /* asked this time */ }
    if (asked || this.splitPrefs.shape !== 'reel' || (this.prefs.ratio === '9:16' && this.prefs.fill !== 'crop')) return null;
    return `Portrait 9:16, the whole picture, ${({ blur: 'blurred', black: 'black', white: 'white' } as Record<string, string>)[this.splitPrefs.space] ?? 'blurred'} space`;
  }

  private markOldReel(): void {
    try { localStorage.setItem('visai.reelLookMoved', '1'); } catch { /* shown again next time */ }
  }

  private cutPanel(): HTMLElement[] {
    // The safe zone guide for Cut's own shape too: the same choice as Reframe's.
    const safe = this.prefs.ratio !== 'original' ? h('label', { class: 'fp-check vt-cut-safe' }, h('input', {
      type: 'checkbox', checked: this.prefs.safeZone, onChange: (e: Event) => { this.prefs.safeZone = (e.target as HTMLInputElement).checked; this.changed(); },
    }), 'Safe zone guide') : null;
    return [this.shapeLine(), ...(safe ? [safe] : []), ...this.cutPanelBody(), ...(this.clips.length ? [this.partTextSection()] : [])];
  }

  /** Cut's Shape: the one shape of Video edit, chosen in Reframe; Change opens the Reframe panel. */
  private shapeLine(): HTMLElement {
    const r = RATIOS.find((x) => x.id === this.prefs.ratio), o = this.outSize();
    const name = this.prefs.ratio === 'original' ? 'Original (as filmed)' : this.prefs.ratio === '9:16' ? 'Portrait 9:16' : this.prefs.ratio === '16:9' ? 'Landscape 16:9' : r?.label ?? this.prefs.ratio;
    return this.section('Shape',
      h('div', { class: 'vt-shape-line' },
        h('span', null, h('b', null, name), h('span', { class: 'muted mono' }, ` · ${o.w}×${o.h}`)),
        h('button', { class: 'btn sm', onClick: () => this.openReframePanel() }, 'Change in Reframe')),
);
  }

  /** The Reframe panel opened, as from the rail. */
  private openReframePanel(): void {
    this.partsOpen = false;
    this.asideOpen = true;
    this.setMode('reframe');
  }

  /**
   * Text on each part: every In / Out part has its own "Part N" text layer, on the T row
   * of the timeline, each changed on its own; made by itself for new parts (can be turned off), added to the parts
   * without one, or all taken off.
   */
  private partTextSection(): HTMLElement {
    const p = this.splitPrefs, has = (c: Clip) => this.partClips(c, 'number').length > 0;
    const missing = this.clips.filter((c) => !has(c)).length, made = this.video.clips.some((v) => !!v.part && !!v.text && (!!v.text.partNo || !!v.text.partTitle));
    const box = (label: string, value: string, placeholder: string, put: (v: string) => void) => h('input', {
      class: 'input sm dark vt-pp-text', value, placeholder, 'aria-label': label,
      onInput: (e: Event) => { put((e.target as HTMLInputElement).value); saveSplitPrefs(p); this.setTitleAll(p.title); this.numberParts(); this.partTextsShown(); },
      onChange: () => this.changed(),
    });
    return this.section('Text on each part',
      h('label', { class: 'fp-check' }, h('input', {
        type: 'checkbox', checked: p.autoText, onChange: (e: Event) => { p.autoText = (e.target as HTMLInputElement).checked; saveSplitPrefs(p); this.renderAside(); },
      }), 'Texts on new parts'),
      h('div', { class: 'vt-pp-label' }, 'Top text'),
      box('Top text', p.title, 'Title', (v) => { p.title = v; }),
      h('div', { class: 'vt-pp-label', title: '{part} = the part’s number · {total} = the number of ticked parts' }, 'Numbering'),
      box('Number text', p.bottom, 'Part {part} of {total}', (v) => { p.bottom = v; }),
      missing ? h('button', { class: 'btn sm vt-pp-make', onClick: () => {
        this.clips.forEach((c, i) => { if (!has(c)) this.addPartText(c, i + 1); });
        if (p.title.trim()) this.setTitleAll(p.title);
        this.changed();
        toast(`Texts added to ${missing} part${missing === 1 ? '' : 's'}.`, 3000);
      } }, `Add the texts to ${missing === this.clips.length ? 'every part' : `the ${missing} part${missing === 1 ? '' : 's'} without them`}`) : null,
      made ? h('div', { class: 'vt-pp-actions' }, h('button', { class: 'link-btn', onClick: () => {
        this.mapTextClips((v) => (v.part && (v.text!.partNo || v.text!.partTitle) ? null : v));
        if (this.video.pick !== null && !this.video.clips.some((v) => v.id === this.video.pick)) this.video.pick = null;
        this.changed();
        toast('The part texts are taken off.', 3000);
      } }, 'Remove the part texts')) : null);
  }

  /** Output size: Reframe's (`ratio`) or Cut's own (`cutRatio`) choice. */
  private sizeSection(key: 'ratio' | 'cutRatio'): HTMLElement {
    return outputSizeSection({
      prefs: this.prefs, current: this.prefs[key], original: this.outSize('original'),
      pick: (id) => { this.prefs[key] = id; if (key === 'ratio') this.restylePartTexts(); this.changed(); },
      section: (title, ...children) => this.section(title, ...children),
      // Reframe's panel: Portrait and Landscape first.
      featured: key === 'ratio',
    });
  }

  /**
   * Save turned copy (was Rotate and apply): Cut's turn saved as a new copy, the original never written;
   * or a turn an older version wrote into the file taken back, and the video opened again as it now plays.
   */
  private async turnFile(undo: boolean): Promise<void> {
    const path = this.path, at = this.t, deg = this.rotate;
    this.clock.pause();
    // Save turned copy: a new file next to the video; the original and this edit stay as they are.
    if (!undo) { await saveTurnedCopy(path, name(path), deg); return; }
    const done = await undoTurnOnFile(path, name(path));
    if (!done || this.path !== path) return;
    if (!undo) { this.rotate = 0; this.changed(); }
    flushMarks();
    await this.open(path, at, this.size);
  }

  private cutPanelBody(): HTMLElement[] {
    return cutPanel({
      // The timeline's length, not the first video's: "removes" and Reset to full length (check).
      inS: this.inS, outS: this.outS, duration: this.seqEnd || this.duration, frame: this.frame, rotate: this.rotate, prefs: this.prefs,
      parts: this.clips.length, joinBlocked: this.prefs.join === 'join' && !this.joined(), base: splitExt(name(this.path)).base, ext: this.exportExtGuess(), firstName: this.clips[0]?.name ?? 'Intro',
      tc: (t) => this.tc(t),
      section: (title, ...children) => this.section(title, ...children),
      choice: (label, opts, current, pick) => this.choice(label, opts, current, pick),
      setRange: (a, b) => { this.inS = a; this.outS = b; this.changed(); },
      setRotate: (deg) => { this.rotate = deg; this.changed(); },
      applyRotate: () => void this.turnFile(false),
      undoFileRotate: this.fileUndo ? () => void this.turnFile(true) : null,
      // Remove silence: the silent stretches between In and Out are cut out of every track, gaps closed.
      removeSilence: () => void removeCutSilence({
        seq: () => this.seqSource(), length: () => this.seqEnd, range: () => ({ from: this.inS, to: this.outS || this.seqEnd }),
        cut: (spans) => this.cutTime(spans),
      }),
      setPrefs: (change, typing) => { Object.assign(this.prefs, change); if (typing) savePrefs(this.prefs); else this.changed(); },
    });
  }

  private reframePanel(): HTMLElement[] {
    const smoothName = (v: number) => (v < 34 ? 'Quick' : v < 67 ? 'Balanced' : 'Very smooth');
    const smoothText = h('span', { class: 'muted' }, smoothName(this.prefs.smooth));
    const modes: Array<[string, string, string, string | null]> = [
      ['centre', 'Centre', 'Frame stays in the middle', null],
      ['manual', 'Manual + keyframes', 'Move the frame, add ◆ keyframes', null],
      ['auto', 'Auto · follow person', 'Finds people and keeps them in frame', null],
    ];
    const fc = this.fclip();
    return [
      this.sizeSection('ratio'),
      this.autoAll.section(),
      this.section('Reframe mode',
        h('div', { class: 'mono muted vt-small ell vt-framed', title: this.fclip()?.path ?? '' }, this.fclip()?.name ?? 'No clip at the playhead'),
        h('div', { class: 'vt-radios', role: 'radiogroup', 'aria-label': 'Reframe mode' }, modes.map(([id, label, hint, flag]) => h('label', {
          class: 'vt-radio' + (this.rfMode === id ? ' on' : '') + (flag ? ' off' : ''),
        },
        h('input', { type: 'radio', name: 'vt-rf', checked: this.rfMode === id, disabled: !!flag, onChange: () => { this.rfMode = id as RfMode; this.changed(); } }),
        h('span', { style: { flex: '1' }, title: hint }, h('b', null, label)),
        flag ? h('span', { class: `vt-flag ${flag === 'LATER' ? 'later' : ''}` }, flag) : null)))),
      ...(this.rfMode === 'auto' && fc ? [this.clipFrames.auto(fc.path).section(), offsetSection(fc, (shift, done) => {
        this.setFrame({ shift });
        if (done) this.changed(); else { this.renderReframeView(); this.renderTimeline(); }
      })] : []),
      this.section('Frame',
        ([['x', 'Left / right', 0, 100, '%'], ['y', 'Up / down', 0, 100, '%'], ['z', 'Scale', ZOOM_MIN, ZOOM_MAX, '%'], ['r', 'Rotation', -180, 180, '°']] as const).map(([f, label, lo, hi, unit]) => {
          const val = Math.round(this.framePose()[f]);
          const text = h('span', { class: 'mono muted' }, `${val}${unit}`);
          return h('label', { class: 'vt-slider' }, h('span', { class: 'row-between' }, h('span', null, label), text),
            h('input', {
              type: 'range', min: String(lo), max: String(hi), step: '1', value: String(val), class: 'vt-pose', 'data-field': f, 'aria-label': label,
              onInput: (e: Event) => {
                const v = Number((e.target as HTMLInputElement).value);
                const wasCentre = this.rfMode === 'centre';
                this.setFramePose({ ...this.framePose(), [f]: v });
                text.textContent = `${v}${unit}`;
                this.changed({ aside: false });
                if (wasCentre) this.renderAside();
              },
              onChange: () => this.changed(),
            }));
        }),
        h('label', { class: 'vt-slider' }, h('span', { class: 'row-between' }, h('span', null, 'Smoothness'), smoothText),
          h('input', {
            type: 'range', min: '0', max: '100', step: '1', value: String(this.prefs.smooth), 'aria-label': 'Smoothness',
            onInput: (e: Event) => { this.prefs.smooth = Number((e.target as HTMLInputElement).value); smoothText.textContent = smoothName(this.prefs.smooth); this.changed({ aside: false }); },
            onChange: () => this.changed(),
          }))),
      this.section('Fit',
        this.choice<'crop' | 'fit'>('Fill or fit', [['crop', 'Fill'], ['fit', 'Whole picture']], this.prefs.fill === 'crop' ? 'crop' : 'fit', (v) => {
          this.prefs.fill = v === 'crop' ? 'crop' : this.prefs.fill === 'crop' ? 'blur' : this.prefs.fill; this.restylePartTexts(); this.changed();
        }),
        this.prefs.fill === 'crop' ? null : h('div', { class: 'vt-label' }, 'Space'),
        this.prefs.fill === 'crop' ? null : this.choice<string>('Space around the picture', [['blur', 'Blurred'], ['black', 'Black'], ['white', 'White'], ['color', 'Colour']],
          this.prefs.fill === 'color' && this.prefs.color.toUpperCase() === '#FFFFFF' ? 'white' : this.prefs.fill, (v) => {
            if (v === 'white') { this.prefs.fill = 'color'; this.prefs.color = '#FFFFFF'; } else this.prefs.fill = v as Prefs['fill'];
            this.restylePartTexts(); this.changed();
          }, (v) => {
          const caps = ffmpeg().caps;
          if (!caps?.listsRead) return null;
          const need = v === 'blur' ? ['split', 'boxblur', 'overlay'] : ['split', 'overlay', 'drawbox'];
          return need.every((f) => caps.filters.includes(f)) ? null : 'Your FFmpeg does not have the filter for this. Install a full FFmpeg build (Help › FFmpeg Setup).';
        }),
        this.prefs.fill === 'color' && this.prefs.color.toUpperCase() !== '#FFFFFF' ? h('label', { class: 'vt-row vt-small' }, 'Colour', h('input', {
          type: 'color', value: this.prefs.color, 'aria-label': 'Fill colour',
          onInput: (e: Event) => { this.prefs.color = (e.target as HTMLInputElement).value; this.changed({ aside: false }); },
          onChange: () => this.changed(),
        })) : null,
        h('label', { class: 'fp-check' }, h('input', {
          type: 'checkbox', checked: this.prefs.safeZone, onChange: (e: Event) => { this.prefs.safeZone = (e.target as HTMLInputElement).checked; this.changed(); },
        }), 'Show safe zone guide')),
      ...[keyEditor(this.motion, this.selKeys, this.fclip()?.fileDur ?? this.duration, {
        edit: (c) => { this.motion = editKeys(this.motion, this.selKeys, c); this.changed(); },
        nudge: (n) => { this.motion = moveKeys(this.motion, this.selKeys, n * this.frame, this.fclip()?.fileDur ?? this.duration); this.changed(); },
        remove: () => this.deleteSelectedKeys(),
        clear: () => { this.selKeys = new Set(); this.renderKeyRows(); this.renderAside(); },
      })].filter((x): x is HTMLElement => !!x),
    ];
  }

  /** Keeps the position and zoom sliders in step with the keyframes while playing. */
  private syncPositionSlider(): void {
    const pose = this.framePose();
    for (const s of this.aside.querySelectorAll<HTMLInputElement>('.vt-pose')) {
      if (document.activeElement === s) continue;
      const v = Math.round(pose[s.dataset.field as keyof FramePose]);
      s.value = String(v);
      syncRange(s);
      const label = s.parentElement?.querySelector('.mono');
      if (label) label.textContent = `${v}${s.dataset.field === 'r' ? '°' : '%'}`;
    }
  }

  // ---------- Save section & export ----------

  private exactReason(): string | null {
    const r = this.requests()[0];
    if (!r) return null;
    return exactReason(r, this.codec, ffmpeg().caps);
  }

  private exportExtGuess(): string {
    if (this.prefs.format === 'mov') return '.mov';
    if (this.prefs.format !== 'same') return '.mp4';
    return splitExt(name(this.path)).ext.toLowerCase() || '.mp4';
  }

  private exportLabel(): string {
    const what = this.exportWhat();
    if (what !== 'whole') {
      const ticked = this.clips.filter((c) => c.on);
      if (what === 'joined') return `Export joined video (${lengthText(ticked.reduce((a, c) => a + c.outS - c.inS, 0))})`;
      return `Export ${ticked.length} part${ticked.length === 1 ? '' : 's'}`;
    }
    if (this.mode === 'reframe' || this.prefs.ratio !== 'original') {
      const o = this.outSize();
      const r = RATIOS.find((x) => x.id === this.prefs.ratio);
      const word = this.prefs.ratio === '9:16' ? 'portrait' : this.prefs.ratio === '16:9' ? 'landscape' : (r?.label.split(' ')[0] ?? 'Custom').toLowerCase();
      return `Export ${word} video · ${o.w}×${o.h}`;
    }
    return 'Export the whole video';
  }

  /** What would be exported now (one request per file), made from the sequence. */
  private requests(): ExportRequest[] {
    return this.plainRequests().map((r) => this.fromSeq(r));
  }

  /**
   * Edit audio: the sound clip `id` in the Audio tool, zoomed to the stretch it uses (or `range`, file seconds);
   * Done brings the fix back. `from`: the editor it was asked from.
   */
  private editAudio(id: number, range?: [number, number], from = 'Video edit'): void {
    const c = this.sound.clips.find((x) => x.id === id);
    if (!c) return;
    this.clock.pause();
    this.host.editAudio({
      from, what: c.orig ? `Video sound · ${name(this.path)}` : c.name, orig: c.fix?.orig ?? c.path, ...(c.fix ? { fix: c.fix } : {}),
      range: range ?? [c.offset, c.offset + fileSpan(c)],
      done: (r) => { if (r) this.sound.setFix(id, r.path, r.fix); if (this.reelPage.isOpen) this.reelPage.render(); else this.renderAll(); },
    });
  }

  /** Clean voice: DeNoise from the quietest moment of clip `id`'s sound, added to its fix (one Undo step). */
  private async cleanVoice(id: number, range?: [number, number]): Promise<void> {
    const c = this.sound.clips.find((x) => x.id === id);
    if (!c) return;
    const [a, b] = range ?? [c.offset, c.offset + fileSpan(c)];
    const r = await cleanVoice(c.fix?.orig ?? c.path, c.fix, a, b);
    if (r && this.sound.clips.some((x) => x.id === id)) { this.sound.setFix(id, r.path, r.fix); if (this.reelPage.isOpen) this.reelPage.render(); }
  }

  /**
   * Time cut out of the timeline: every clip on every track loses it and what follows moves earlier; linked
   * pieces stay paired; Cut's parts, their reels, Reframe's reel and In / Out move with the cut. One Undo step.
   */
  private cutTime(cuts: Span[]): void {
    const m = mergeSpans(cuts);
    if (!m.length) return;
    const r = relink(cutClips(this.video.clips, m, SEQ_IDS.video), cutClips(this.sound.clips, m, SEQ_IDS.sound), SEQ_IDS);
    this.video.setClips(r.video);
    this.sound.setClips(r.sound);
    // The reels' pieces close up with the timeline, and their captions, texts and stickers move with them (audit fix).
    const reelAfter = (reel: ReelState): ReelState => reelAfterCut(reel, m);
    this.clips = this.clips.flatMap((c) => {
      const x = cutRange(c.inS, c.outS, m, this.frame);
      return x ? [{ ...c, inS: x[0], outS: x[1], ...(c.edit ? { edit: { ...c.edit, reel: reelAfter(c.edit.reel) } } : {}) }] : [];
    });
    if (this.reel) { const next = reelAfter(this.reel); this.reel = next.parts.length ? next : null; }
    const io = cutRange(this.inS, this.outS || this.seqEnd, m);
    this.inS = io ? io[0] : 0;
    this.outS = io ? io[1] : this.seqEnd;
    this.seek(Math.min(this.t, this.seqEnd));
    this.changed();
  }

  /**
   * A clip's right-click menu on the timeline: a picture's Speed/Duration…, a sound's Audio gain…
   * (a linked pair shows both), Edit audio… and Clean voice for the sound, Unlink for a linked pair, and Reveal in
   * Explorer (the clip's own file: a fixed sound's original, a reversed clip's original).
   */
  private clipMenu(side: 'video' | 'sound', id: number, e: MouseEvent): void {
    const mine = side === 'video' ? this.video.clips.find((c) => c.id === id) : this.sound.clips.find((c) => c.id === id);
    const l = mine?.link;
    const vc = side === 'video' ? this.video.clips.find((c) => c.id === id) : l === undefined ? undefined : this.video.clips.find((c) => c.link === l);
    const sc = side === 'sound' ? this.sound.clips.find((c) => c.id === id) : l === undefined ? undefined : this.sound.clips.find((c) => c.link === l);
    if (side === 'video' && vc?.text) {
      showContextMenu(e, [{ label: 'Delete', keys: keysOf('edit.delete'), run: () => { this.video.pick = vc.id; this.video.deleteSelected(); } }]);
      return;
    }
    const items: MenuEntry[] = [];
    // Scene detect: on the opened video's clip.
    if (vc && !vc.image && vc.track === 0 && vc.path.toLowerCase() === this.path.toLowerCase()) items.push({ label: 'Scene detect…', title: 'Find every shot and cut it automatically', run: () => this.scenes.open() });
    if (vc && !vc.image) items.push({ label: 'Speed/Duration…', keys: keysOf('edit.speed'), run: () => this.speedDialog(vc.id) });
    if (sc) items.push({ label: 'Audio gain…', keys: keysOf('edit.gain'), run: () => this.gainDialog(sc.id) });
    if (items.length) items.push('separator');
    items.push({ label: 'Edit audio…', disabled: !sc, run: () => { if (sc) this.editAudio(sc.id); } },
      { label: 'Clean voice', disabled: !sc, run: () => { if (sc) void this.cleanVoice(sc.id); } });
    if (this.isLinked(side, id)) items.push('separator', { label: 'Unlink', keys: keysOf('edit.unlink'), title: 'The picture and its sound move apart from now on', run: () => this.unlink(side, id) });
    const file = side === 'sound' ? (sc?.fix?.orig ?? sc?.path) : (vc?.rev?.path ?? vc?.path);
    if (file) items.push('separator', { label: 'Reveal in Explorer', title: file, run: () => void api.showInFolder(file) });
    showContextMenu(e, items);
  }

  /** Audio gain: the sound clip's volume set, adjusted or normalized in dB; one Undo step. */
  private gainDialog(id: number): void {
    const c = this.sound.clips.find((x) => x.id === id);
    if (!c) return;
    openGainDialog({
      volume: c.volume, peak: () => peakDb(c.path, c.offset, c.offset + fileSpan(c)),
      apply: (volume) => { this.sound.setClips(this.sound.clips.map((x) => (x.id === id ? { ...x, volume } : x))); this.changed(); },
    });
  }

  /** Speed / Duration for picture clip `id` and its linked sound. */
  private speedDialog(id: number): void {
    const v = this.video.clips.find((x) => x.id === id);
    if (!v) return;
    const s = v.link === undefined ? undefined : this.sound.clips.find((x) => x.link === v.link);
    openSpeedDialog({
      speed: speedOf(v), length: v.length, span: fileSpan(v), reversed: !!v.rev, keepPitch: s?.keepPitch !== false, hasSound: !!s, tc: (t) => this.tc(t),
      apply: (ch) => void this.applySpeed(id, ch),
    });
  }

  /**
   * The picture clip (and its linked sound) at another speed, reversed or not: the same stretch of the file, so
   * its length changes; with Ripple the clips after it on their tracks move along. One Undo step.
   */
  private async applySpeed(id: number, ch: SpeedChoice): Promise<void> {
    let v = this.video.clips.find((x) => x.id === id);
    if (!v) return;
    let s = v.link === undefined ? undefined : this.sound.clips.find((x) => x.link === v!.link);
    const old = { start: v.start, end: v.start + v.length };
    if (ch.reverse !== !!v.rev) {
      if (ch.reverse) {
        toast('Reversing the clip…', 6000);
        const r = await api.clipReverse(v.path, v.offset, fileSpan(v));
        if (!r.ok || !r.path) { toast(r.error ?? 'FFmpeg could not reverse the clip.', 3200); return; }
        const span = fileSpan(v);
        v = { ...v, path: r.path, offset: 0, fileDur: span, rev: { path: v.path, offset: v.offset, fileDur: v.fileDur } };
        if (s) { const { fix: _f, ...rest } = s; s = { ...rest, path: r.path, offset: 0, fileDur: span }; }
      } else if (v.rev) {
        const o = v.rev, { rev: _r, ...rest } = v;
        v = { ...rest, path: o.path, offset: o.offset, fileDur: o.fileDur };
        if (s) s = { ...s, path: o.path, offset: o.offset, fileDur: o.fileDur };
      }
    }
    v = withSpeed(v, ch.speed);
    if (s) { const { keepPitch: _k, ...rest } = withSpeed(s, ch.speed); s = { ...rest, ...(ch.keepPitch ? {} : { keepPitch: false }) }; }
    const delta = v.length - (old.end - old.start), after = (c: { track: number; start: number; id: number }, track: number, me: number) => c.id !== me && c.track === track && c.start >= old.end - 1e-6;
    const nv = v, ns = s;
    let video = this.video.clips.map((c) => (c.id === id ? nv : ch.ripple && after(c, nv.track, id) ? { ...c, start: c.start + delta } : c));
    let sound = this.sound.clips.map((c) => (ns && c.id === ns.id ? ns : ch.ripple && ns && after(c, ns.track, ns.id) ? { ...c, start: c.start + delta } : c));
    if (!ch.ripple && (overlapping(video) || overlapping(sound))) { toast('It would run into the next clip: tick Ripple, or make room first.', 3000); return; }
    const r = relink(video, sound, SEQ_IDS);
    video = r.video; sound = r.sound;
    this.video.setClips(video);
    this.sound.setClips(sound);
    this.changed();
    toast(`Speed ${Math.round(ch.speed * 100)} %${ch.reverse ? ', reversed' : ''}: the clip is ${this.tc(v.length)} long.`, 2400);
  }

  /**
   * Track select: the clip clicked and every clip that starts at or after it on its track are selected and shown so,
   * with their linked sound or picture (they move along); Shift: every clip from there on, on every track.
   */
  private trackPick(side: 'video' | 'sound', id: number, all: boolean): void {
    const vc = this.video.clips, sc = this.sound.clips, mine: readonly { id: number; start: number; link?: number }[] = side === 'video' ? vc : sc;
    const c = mine.find((x) => x.id === id);
    if (!c) return;
    let vIds: number[], sIds: number[];
    if (all) {
      vIds = vc.filter((x) => x.start >= c.start - 1e-6).map((x) => x.id);
      sIds = sc.filter((x) => x.start >= c.start - 1e-6).map((x) => x.id);
    } else {
      // A partner has the same link and plays at the same time (pieces cut from one pair share the link).
      const ids = clipsFrom(side === 'video' ? vc : sc, id, false), picked = (side === 'video' ? vc : sc).filter((x) => ids.includes(x.id) && x.link !== undefined);
      const partners = (side === 'video' ? sc : vc).filter((x) => x.link !== undefined
        && picked.some((y) => y.link === x.link && x.start < y.start + y.length - 1e-3 && y.start < x.start + x.length - 1e-3)).map((x) => x.id);
      [vIds, sIds] = side === 'video' ? [ids, partners] : [partners, ids];
    }
    this.selKeys = new Set();
    this.video.showSelected(vIds, side === 'video' ? id : null);
    this.sound.showSelected(sIds, side === 'sound' ? id : null);
    this.renderTimeline(); this.renderPreviewState(); this.renderAside();
  }

  /**
   * The selection box: the clips it touched are selected, with the linked sound or picture of each (they move together,
   * as with Track select); clips on locked tracks are left out. `add` (Shift / Ctrl): added to the
   * selection. An empty box clears it. Then Delete, moving, Copy… act on all of them.
   */
  private boxPick(vIds: number[], sIds: number[], add: boolean): void {
    const vc = this.video.clips, sc = this.sound.clips;
    const v = new Set([...(add ? this.video.picks : []), ...vIds].filter((id) => { const c = vc.find((x) => x.id === id); return !!c && !this.video.isLocked(c.track); }));
    const s = new Set([...(add ? this.sound.picks : []), ...sIds]);
    const overlap = (a: { start: number; length: number }, b: { start: number; length: number }) => a.start < b.start + b.length - 1e-3 && b.start < a.start + a.length - 1e-3;
    for (const x of vc) if (v.has(x.id) && x.link !== undefined) for (const y of sc) if (y.link === x.link && overlap(x, y)) s.add(y.id);
    for (const y of sc) if (s.has(y.id) && y.link !== undefined) for (const x of vc) if (x.link === y.link && overlap(x, y) && !this.video.isLocked(x.track)) v.add(x.id);
    this.selKeys = new Set();
    // A caption picked before is let go, so Delete acts on the boxed clips.
    this.items.sel = null;
    const vList = vc.filter((x) => v.has(x.id)).map((x) => x.id), sList = sc.filter((x) => s.has(x.id)).map((x) => x.id);
    this.video.showSelected(vList, vList[0] ?? null);
    this.sound.showSelected(sList, vList.length ? null : sList[0] ?? null);
    this.renderTimeline(); this.renderPreviewState(); this.renderAside();
    const n = vList.length + sList.length;
    if (n) toast(`${n} clip${n === 1 ? '' : 's'} selected.`, 1800);
  }

  /** The Edit audio icon under the preview: the sound clip at the playhead, the video's own first. */
  private editAudioHere(): void {
    const under = this.sound.clips.filter((x) => this.t >= x.start - 1e-6 && this.t < x.start + x.length);
    const c = under.find((x) => x.orig) ?? under[0];
    if (!c) { toast('There is no sound at the playhead.', 2000); return; }
    this.editAudio(c.id);
  }

  /** Reel: the sequence's sound under sequence time a … b — its own sound first — fixed or cleaned. */
  private seqSound(a: number, b: number, clean: boolean): void {
    const under = this.sound.clips.filter((x) => a >= x.start - 1e-6 && a < x.start + x.length);
    const c = under.find((x) => x.orig) ?? under[0];
    if (!c) { toast('There is no sound under this part.', 2000); return; }
    const range: [number, number] = [fileTime(c, a), fileTime(c, Math.min(b, c.start + c.length))];
    if (clean) void this.cleanVoice(c.id, range);
    else this.editAudio(c.id, range, 'Reel');
  }

  /** The sequence as an export sees it. */
  private seqSource(): SeqSource {
    return { path: this.path, video: this.video.clips, vtracks: this.video.state().tracks, sound: this.sound.clips, stracks: this.sound.state().tracks };
  }

  /**
   * A request written in sequence times made from the sequence: the video's own file when each part is one
   * untouched piece of it, else built from every clip (seq-request.ts). It keeps its reel for the text pictures.
   */
  private fromSeq(r: ExportRequest): ExportRequest {
    // Reframe frames each clip on its own; a Cut part kept as filmed lays them by their places, as Cut does.
    const own = !!r.reframe && !this.asFilmed.has(r);
    // Cut's own shape: its picture is built at that size.
    const shaped = !r.reframe && this.mode === 'cut' && this.prefs.ratio !== 'original';
    const v = shaped ? this.outSize() : this.srcSize();
    const out = fromSequence(r, this.seqSource(), { w: v.w, h: v.h, fps: this.fps, shaped, frameOf: (c) => (c.text ? null : own || c.cell ? this.clipFrames.out(c) : null) });
    const reel = this.reelOf.get(r);
    if (reel) this.reelOf.set(out, reel);
    return out;
  }

  /** The requests in sequence times. */
  private plainRequests(): ExportRequest[] {
    const base = splitExt(name(this.path)).base;
    // The sound goes with every export: the video's linked sound (with A1's volume, mute and solo) and
    // every clip that can be heard.
    const own = SILENT_OWN;
    const common = { source: this.path, format: this.prefs.format, fadeIn: 0, fadeOut: 0, volume: own.volume, mute: own.mute, rotate: 0, sounds: this.sound.mix(),
      overlays: this.video.overlays(), hideMain: this.video.mainHidden };
    // The one Export: what is saved follows What to save, in Cut, Parts and Reframe alike.
    const what = this.exportWhat();
    if (what !== 'whole' || (this.mode === 'cut' && !this.reel?.parts.length)) {
      // Fades and the turn go with every save. The whole video: a trim (name_trim); parts: the ticked ones, each
      // its own file named by the pattern, or joined into one video (name_joined).
      const plainCut = { ...common, save: this.prefs.save, fadeIn: this.prefs.fadeIn, fadeOut: this.prefs.fadeOut, rotate: this.rotate };
      // One shape: with a shape other than Original, Cut's saves are framed as Reframe frames the picture.
      const shaped = this.prefs.ratio !== 'original', o = this.outSize();
      const cut = shaped ? { ...plainCut, save: 'exact' as const, reframe: this.framing(o.w, o.h) } : plainCut;
      const one = shaped ? 'reframe' as const : null;
      if (what === 'whole') {
        // The whole video, with the video's Thunglish captions: the trim is saved with them.
        const whole = { id: -1, name: 'trim', inS: this.inS, outS: this.outS, on: true } as Clip, e = this.saveEdit(whole);
        if (e) return [this.partRequest(whole, e, `${base}_trim`)];
        return [{ ...cut, kind: one ?? 'trim', name: `${base}_trim`, segments: [{ start: this.inS, end: this.outS }] }];
      }
      const ticked = this.clips.filter((c) => c.on);
      if (what === 'joined') return ticked.length ? [{ ...cut, kind: 'join', name: `${base}_joined`, segments: ticked.map((c) => ({ start: c.inS, end: c.outS })) }] : [];
      // A part with its own edits is saved with them, in its shape; with the video's Thunglish captions.
      return ticked.map((c) => { const e = this.saveEdit(c); return e ? this.partRequest(c, e) : {
        ...cut, kind: one ?? 'clip' as const, segments: [{ start: c.inS, end: c.outS }],
        name: patternName(this.prefs.pattern, { file: base, number: this.clips.indexOf(c) + 1, name: c.name, total: this.clips.length }),
      }; });
    }
    const o = this.outSize();
    // With Reel edit: its parts in play order, each with its speed, and the colour look.
    const reel = this.reel?.parts.length ? this.reel : null;
    const req: ExportRequest = {
      ...common, kind: 'reframe', name: `${base}_reel`, save: 'exact', fadeIn: this.prefs.fadeIn, fadeOut: this.prefs.fadeOut,
      segments: [{ start: this.inS, end: this.outS }],
      // The texts' and stickers' pictures are made when exporting (withTextPictures).
      ...(reel ? reelFields(reel) : {}),
      reframe: this.framing(o.w, o.h),
    };
    if (reel) this.reelOf.set(req, reel);
    return [req];
  }

  /** The Reframe tab's framing (Centre, keyframes or Auto) for a picture `w` × `h`. */
  private framing(w: number, h: number): NonNullable<ExportRequest['reframe']> {
    return {
      width: w, height: h, fill: this.prefs.fill, color: this.prefs.color,
      position: this.rfMode === 'centre' ? 50 : this.pose.x, positionY: this.rfMode === 'centre' ? 50 : this.pose.y, zoom: this.rfMode === 'centre' ? 100 : this.pose.z,
      rotation: this.rfMode === 'centre' ? 0 : this.pose.r, keys: [],
      // Auto: straight between its keyframes, as in the preview.
      motion: this.rfMode === 'manual' ? this.motion : this.rfMode === 'auto' ? this.autoMotion() : EMPTY_MOTION, smooth: this.rfMode === 'auto' ? 0 : this.prefs.smooth,
      srcW: this.srcSize(null)?.w, srcH: this.srcSize(null)?.h,
    };
  }

  /**
   * The video's real picture size, upright (the preview may be playing a small editing copy in Light mode);
   * `fallback` when it is not known yet.
   */
  private srcSize(): { w: number; h: number };
  private srcSize(fallback: null): { w: number; h: number } | null;
  private srcSize(fallback: { w: number; h: number }): { w: number; h: number };
  private srcSize(fallback: { w: number; h: number } | null = { w: 1920, h: 1080 }): { w: number; h: number } | null {
    // The preview may show another clip's file in Reframe: the size seen when the video opened.
    return realSize(this.mainDims, this.fileProbe ?? this.probe) ?? fallback;
  }

  /** One Cut part with its own edits: its reel, in its shape — Original keeps the picture as filmed. */
  private partRequest(c: Clip, edit: NonNullable<Clip['edit']> = c.edit!, fileName?: string): ExportRequest {
    const base = splitExt(name(this.path)).base, own = SILENT_OWN;
    // One shape: a part left at Original follows Video edit's shape.
    const follow = edit.shape === 'original' && this.prefs.ratio !== 'original';
    const { w: vw, h: vh } = this.srcSize(), size = follow ? this.outSize() : shapeSize(edit.shape, vw, vh);
    const req: ExportRequest = {
      source: this.path, format: this.prefs.format, fadeIn: 0, fadeOut: 0, volume: own.volume, mute: own.mute, rotate: 0, sounds: this.sound.mix(),
      overlays: this.video.overlays(), hideMain: this.video.mainHidden, kind: 'reframe', save: 'exact',
      name: fileName ?? patternName(this.prefs.pattern, { file: base, number: this.clips.indexOf(c) + 1, name: c.name, total: this.clips.length }),
      ...reelFields(edit.reel),
      reframe: edit.shape === 'original' && !follow
        ? { width: size.w, height: size.h, fill: 'crop', color: this.prefs.color, position: 50, positionY: 50, zoom: 100, rotation: 0, keys: [], motion: EMPTY_MOTION, smooth: 50, srcW: vw, srcH: vh }
        : this.framing(size.w, size.h),
    };
    this.reelOf.set(req, edit.reel);
    if (edit.shape === 'original' && !follow) this.asFilmed.add(req);
    return req;
  }

  /** Join into one video, unless a ticked part has its own edits: those are saved one file each. */
  private joined(): boolean {
    return this.prefs.what === 'joined' && !this.clips.some((c) => c.on && this.saveEdit(c));
  }

  /** What is saved now: the choice, the whole video without ticked parts, each part when they cannot be joined. */
  private exportWhat(): Prefs['what'] {
    if (!this.clips.some((c) => c.on)) return 'whole';
    if (this.prefs.what === 'joined' && !this.joined()) return 'each';
    return this.prefs.what;
  }

  /** What to save, at the top of the one Export, the same in every panel. */
  private whatBlock(): Child[] {
    const ticked = this.clips.filter((c) => c.on), n = ticked.length, base = splitExt(name(this.path)).base, ext = this.exportExtGuess();
    const blocked = this.prefs.what === 'joined' && n > 0 && !this.joined(), now = this.exportWhat();
    const set = (v: Prefs['what']) => { this.prefs.what = v; this.prefs.join = v === 'joined' ? 'join' : 'separate'; this.changed(); };
    const opts: Array<[Prefs['what'], string, string, boolean]> = [
      ['whole', 'Whole video', `${lengthText(Math.max(0, (this.outS || this.seqEnd) - this.inS))}`, false],
      ['each', 'Each part', n ? `${n} part${n === 1 ? '' : 's'}` : '', !n],
      ['joined', 'Joined', n ? lengthText(ticked.reduce((a, c) => a + c.outS - c.inS, 0)) : '', !n],
    ];
    const example = h('div', { class: 'mono ell muted vt-small' });
    const show = () => { example.textContent = `${patternName(this.prefs.pattern, { file: base, number: 1, name: ticked[0]?.name ?? 'Part 1', total: n })}${ext}`; };
    show();
    const reelLook = false;
    return [
      h('div', { class: 'vt-radios', role: 'radiogroup', 'aria-label': 'What to save' }, opts.map(([id, label, hint, off]) => h('label', {
        class: 'vt-radio' + (now === id ? ' on' : '') + (off ? ' off' : ''), title: off ? 'Make In / Out parts first' : id === 'joined' && blocked ? 'Parts with their own text or edits are saved one file each' : undefined,
      }, h('input', { type: 'radio', name: 'vt-what', checked: now === id, disabled: off, onChange: () => set(id) }),
        h('span', null, h('b', null, label), h('span', { class: 'muted' }, hint))))),
      now === 'each' && !reelLook ? h('div', { class: 'vt-what-each' },
        h('label', { class: 'vt-label' }, 'File names'),
        h('input', {
          class: 'input sm dark mono vt-pattern', value: this.prefs.pattern, 'aria-label': 'File name pattern',
          title: '{file} = video name · {number} = part number · {name} = part name',
          onInput: (e: Event) => { this.prefs.pattern = (e.target as HTMLInputElement).value; savePrefs(this.prefs); show(); },
          onChange: () => this.changed(),
        }), example) : null,
      now === 'each' ? h('label', { class: 'fp-check' }, h('input', {
        type: 'checkbox', checked: this.prefs.partsFolder || reelLook, disabled: reelLook,
        onChange: (e: Event) => { this.prefs.partsFolder = (e.target as HTMLInputElement).checked; this.changed(); },
      }), `New “${base} - parts” folder`) : null,
    ];
  }

  // ---------- a Cut part in Reel edit ----------

  private editingPart(): Clip | null {
    return this.editingId === null ? null : this.clips.find((c) => c.id === this.editingId) ?? null;
  }

  /** The reel the Reel edit page works on: the edited part's, or the Reframe tab's. */
  private curReel(): ReelState {
    const c = this.editingPart();
    if (c) return c.edit?.reel ?? freshPartReel(c.inS, c.outS);
    return this.reel ?? this.freshReel();
  }

  private setCurReel(r: ReelState): void {
    const c = this.editingPart();
    if (c) c.edit = { shape: c.edit?.shape ?? 'original', reel: r };
    else this.reel = r;
  }

  private setShape(shape: PartShape): void {
    const c = this.editingPart();
    if (!c) return;
    c.edit = { shape, reel: c.edit?.reel ?? freshPartReel(c.inS, c.outS) };
    this.changed();
    this.renderReframeView();
    this.reelPage.reshape();
  }

  /** The Reel edit page's header: back to Cut, the part, and its Shape; or back to Reframe. */
  private reelHeading(): { back: string; title: string; extra: HTMLElement | null } {
    const c = this.editingPart();
    const pj = this.projects, title = pj.isOpen ? `${pj.name}${pj.dirty ? ' •' : ''}` : name(this.path);
    if (!c) return { back: 'Back to the gallery', title, extra: h('span', { class: 'rp-head-row' }, this.fileBtn(), this.shapeChooser(), this.copies.badge()) };
    const shape = c.edit?.shape ?? 'original';
    return {
      back: 'Back to Cut', title: `Part ${this.clips.indexOf(c) + 1} · ${c.name}`,
      extra: h('div', { class: 'seg dark rp-shape', role: 'group', 'aria-label': 'Shape' },
        SHAPES.map(([id, label]) => h('button', { 'aria-pressed': String(shape === id), onClick: () => this.setShape(id) }, label))),
    };
  }

  /** The editor's Shape for the whole video: Original, 9:16, 4:5, 1:1, 16:9 or Custom (W × H). */
  private shapeChooser(): HTMLElement {
    const set = (ratio: string) => { this.prefs.ratio = ratio; this.changed(); this.renderReframeView(); this.reelPage.reshape(); };
    const size = (field: 'customW' | 'customH', label: string) => h('input', {
      class: 'input sm dark mono rp-wh', type: 'number', min: '16', max: '8192', step: '2', value: String(this.prefs[field]), 'aria-label': label,
      onChange: (e: Event) => { this.prefs[field] = Math.min(8192, Math.max(16, Math.round((Number((e.target as HTMLInputElement).value) || 1080) / 2) * 2)); set('custom'); },
    });
    return h('div', { class: 'rp-shape-wrap' },
      h('div', { class: 'seg dark rp-shape', role: 'group', 'aria-label': 'Shape' },
        RATIOS.map((r) => h('button', { 'aria-pressed': String(this.prefs.ratio === r.id), title: r.label, onClick: () => set(r.id) }, r.id === 'original' ? 'Original' : r.id === 'custom' ? 'Custom' : r.id))),
      this.prefs.ratio === 'custom' ? [size('customW', 'Width'), '×', size('customH', 'Height')] : null);
  }

  /** Export › Each part as its own file: every part of the editor's reel alone, named by the pattern. */
  private async exportEachPart(): Promise<void> {
    if (!ffmpeg().found) { openFfmpegSetup(); return; }
    const reel = this.curReel(), base = splitExt(name(this.path)).base, o = this.outSize(), own = SILENT_OWN;
    const reqs = reel.parts.map((_p, i) => {
      const slice = partSlice(reel, i);
      const req: ExportRequest = {
        source: this.path, format: this.prefs.format, fadeIn: 0, fadeOut: 0, volume: own.volume, mute: own.mute, rotate: 0, sounds: this.sound.mix(),
        overlays: this.video.overlays(), hideMain: this.video.mainHidden, kind: 'reframe', save: 'exact',
        name: patternName(this.prefs.pattern, { file: base, number: i + 1, name: `part${i + 1}`, total: reel.parts.length }),
        ...reelFields(slice), reframe: this.framing(o.w, o.h),
      };
      this.reelOf.set(req, slice);
      return this.fromSeq(req);
    });
    const sent = await this.withTextPictures(reqs);
    flushMarks();
    const r = await api.exportAdd(sent);
    if (r.error) toast(r.error, 4000);
    else toast(`${r.items.length} file${r.items.length === 1 ? '' : 's'} added to the export queue.`, 2200);
    this.lastExport = r.items.map((i) => i.id);
    this.renderSaveStatus();
  }

  /** Edit part: the Reel edit page for this part only. */
  private openPart(c: Clip): void {
    this.editingId = c.id;
    if (!c.edit) { c.edit = { shape: 'original', reel: freshPartReel(c.inS, c.outS) }; this.changed(); }
    this.clock.pause();
    this.preview.video.pause();
    this.renderReframeView();
    this.reelPage.open();
  }

  /** Exports these parts (each with its edits, or as it is), one job each. */
  private async exportParts(parts: Clip[]): Promise<string | null> {
    if (!ffmpeg().found) { openFfmpegSetup(); return 'FFmpeg is not installed.'; }
    const base = splitExt(name(this.path)).base, own = SILENT_OWN;
    const reqs = await this.withTextPictures(parts.map((c) => { const e = this.saveEdit(c); return this.fromSeq(e ? this.partRequest(c, e) : {
      source: this.path, format: this.prefs.format, volume: own.volume, mute: own.mute, sounds: this.sound.mix(), overlays: this.video.overlays(), hideMain: this.video.mainHidden,
      kind: 'clip' as const, save: this.prefs.save, fadeIn: this.prefs.fadeIn, fadeOut: this.prefs.fadeOut, rotate: this.rotate, segments: [{ start: c.inS, end: c.outS }],
      name: patternName(this.prefs.pattern, { file: base, number: this.clips.indexOf(c) + 1, name: c.name, total: this.clips.length }),
    }); }));
    flushMarks();
    const r = await api.exportAdd(reqs.map((q) => (exactReason(q, this.codec, ffmpeg().caps) ? { ...q, save: 'exact' as const } : q)));
    this.lastExport = [...this.lastExport, ...r.items.map((i) => i.id)];
    this.renderSaveStatus();
    return r.error && !r.items.length ? r.error : null;
  }

  /** Caption & export all: every ticked part captioned (unless it has captions) and exported in turn. */
  private async captionAll(): Promise<void> {
    await captionAndExportAll(this.batchHost());
  }

  private batchHost(): Parameters<typeof captionAndExportAll<Clip>>[0] {
    return {
      parts: () => this.clips.filter((c) => c.on),
      label: (c) => `Part ${this.clips.indexOf(c) + 1} · ${c.name}`,
      reel: (c) => c.edit?.reel ?? freshPartReel(c.inS, c.outS),
      setReel: (c, reel) => { c.edit = { shape: c.edit?.shape ?? 'original', reel }; this.changed(); },
      source: () => this.path,
      sourceHasSound: () => this.probe?.hasAudio ?? true,
      sounds: () => seqSounds(this.seqSource()),
      exportPart: (c) => this.exportParts([c]),
      sourceFolder: () => this.path.replace(/[\\/][^\\/]*$/, ''),
    };
  }

  private saveSection(): HTMLElement {
    const reason = this.exactReason();
    const mode = reason ? 'exact' : this.prefs.save;
    const ext = splitExt(name(this.path)).ext.replace('.', '').toUpperCase() || 'file';
    const ff = ffmpeg();
    const reqs = this.requests();
    const hasAudio = this.probe?.hasAudio ?? true;
    const cannot = ff.found ? reqs.map((r) => unsupportedReason(exportNeeds(r, mode === 'exact' || !!exactReason(r, this.codec, ff.caps), this.codec === 'hevc', hasAudio), ff.caps)).find(Boolean) ?? null : null;
    const btn = ff.found
      ? h('button', { class: 'btn accent vt-export', disabled: !reqs.length || !!cannot, title: cannot ?? undefined, onClick: () => void this.doExport() }, this.exportLabel())
      : h('button', { class: 'btn accent vt-export', onClick: () => openFfmpegSetup() }, 'Install FFmpeg to export');
    const status = h('div', { class: 'vt-status', role: 'status' });
    const sec = h('section', { class: 'vt-sec vt-save' },
      h('div', { class: 'section-label' }, 'Export'),
      ...this.whatBlock(),
      h('div', { class: 'vt-label' }, 'Quality'),
      h('div', { class: 'vt-radios', role: 'radiogroup', 'aria-label': 'Save mode' },
        ([['fast', 'Fast', 'No quality loss, seconds even for 4K; cuts snap to the nearest keyframe'], ['exact', 'Exact', 'Frame-accurate; re-encodes (needed for fades, volume and reframe)']] as const)
          .map(([id, label, hint]) => {
            const off = !!reason && id === 'fast';
            return h('label', { class: 'vt-radio' + (mode === id ? ' on' : '') + (off ? ' off' : ''), title: off ? reason ?? '' : hint },
              h('input', { type: 'radio', name: 'vt-save', checked: mode === id, disabled: off, onChange: () => { this.prefs.save = id; this.changed(); } }),
              h('span', null, h('b', null, label)));
          })),
      cannot ? h('div', { class: 'vt-reason vt-cannot', role: 'alert' }, cannot) : null,
      h('label', { class: 'vt-format' }, 'Format', h('select', {
        class: 'select sm dark', 'aria-label': 'Format', onChange: (e: Event) => { this.prefs.format = (e.target as HTMLSelectElement).value as Prefs['format']; this.changed(); },
      }, FORMATS.map(([v, label]) => {
        const why = formatReason(v, ff.caps);
        return h('option', { value: v, selected: this.prefs.format === v, disabled: !!why && this.prefs.format !== v },
          `${v === 'same' ? `${label} (${ext})` : label}${why ? ` — not in your FFmpeg (${why})` : ''}`);
      }))),
      saveToRow(this.path.replace(/[\\/][^\\/]*$/, '')),
      btn,
      status);
    queueMicrotask(() => this.renderSaveStatus());
    return sec;
  }

  private renderSaveStatus(): void {
    const box = this.aside.querySelector('.vt-status');
    if (!box) return;
    if (this.lastExportError) { fill(box, h('span', { class: 'warn-text' }, this.lastExportError)); box.classList.remove('hidden'); return; }
    const mine = exportItems().filter((i) => this.lastExport.includes(i.id));
    box.classList.toggle('hidden', !mine.length);
    if (!mine.length) { box.replaceChildren(); return; }
    const running = mine.find((i) => i.status === 'running');
    const waiting = mine.filter((i) => i.status === 'waiting').length;
    const done = mine.filter((i) => i.status === 'done');
    const failed = mine.filter((i) => i.status === 'failed');
    const lines: Array<HTMLElement | string> = [];
    if (mine.length === 1) {
      const it = mine[0];
      const file = name(it.outPath);
      lines.push(it.status === 'waiting' ? `Added to the export queue: ${file}`
        : it.status === 'running' ? `Exporting ${file} — ${Math.round(it.progress * 100)}%`
          : it.status === 'done' ? `Saved: ${file}`
            : it.status === 'failed' ? `Could not export ${file}: ${it.error ?? 'unknown problem'}` : `Stopped: ${file}`);
    } else {
      lines.push(`${done.length} of ${mine.length} saved${running ? ` · exporting ${name(running.outPath)} — ${Math.round(running.progress * 100)}%` : ''}${waiting ? ` · ${waiting} waiting` : ''}${failed.length ? ` · ${failed.length} failed` : ''}`);
    }
    const lastDone = done[done.length - 1];
    fill(box, h('div', null, ...lines),
      lastDone ? h('button', { class: 'link-btn', onClick: () => void api.showInFolder(lastDone.outPath) }, 'Show in folder') : null,
      running ? h('button', { class: 'link-btn', style: { marginLeft: '12px' }, onClick: () => void api.exportCancel(running.id) }, 'Stop') : null);
  }

  private async doExport(): Promise<void> {
    if (!ffmpeg().found) { openFfmpegSetup(); return; }
    const what = this.exportWhat();
    let reqs = await this.withTextPictures(this.requests());
    if (what === 'each' && this.prefs.partsFolder && reqs.length) {
      const span = this.clips.filter((c) => c.on).reduce((s, c) => s + (c.outS - c.inS), 0);
      const fold = await api.splitFolder(this.path, this.size && this.duration ? this.size * Math.min(1, span / this.duration) : this.size);
      if (!fold.folder) { toast(fold.error ?? 'The parts folder could not be made.', 4000); return; }
      reqs = reqs.map((r) => ({ ...r, outDir: fold.folder! }));
    }
    if (!reqs.length) { toast(this.mode === 'cut' ? 'Tick at least one part to save.' : 'Nothing to export.'); return; }
    if (reqs.some((r) => r.segments.some((s) => s.end - s.start < this.frame))) { toast('The part is shorter than one frame.'); return; }
    const reason = this.exactReason();
    const send = reason ? reqs.map((r) => ({ ...r, save: 'exact' as const })) : reqs;
    flushMarks();
    const r = await api.exportAdd(send);
    this.lastExportError = r.error && !r.items.length ? r.error : '';
    this.lastExport = r.items.map((i) => i.id);
    this.renderSaveStatus();
  }

  // ---------- keyboard (VIDEO_TAB_SPEC §8) ----------

  /**
   * Keys (Help › Keyboard shortcuts): the project, Export and Undo keys everywhere
   * here, Reel edit's own keys while it is open, the rest in Cut and Reframe.
   */
  private onKey(e: KeyboardEvent): void {
    const common = shortcut('common', e);
    if (common && this.commonKey(common, e)) return;
    if (!this.path) { if (e.key === 'Escape') this.host.backToOrganizer(); return; }
    if (isTyping(e.target)) { if (e.key === 'Escape') (e.target as HTMLElement).blur(); return; }
    if (this.reelPage.isOpen) { this.reelPage.onKey(e); return; }
    const id = shortcut('edit', e);
    if (id && this.editKey(id)) e.preventDefault();
  }

  /** Save, Save as, Open, New, Close project, Export (Ctrl+M), Undo / Redo; true when used. */
  private commonKey(id: string, e: KeyboardEvent): boolean {
    const has = !!this.path, run = (f: () => void) => { e.preventDefault(); f(); return true; };
    switch (id) {
      case 'common.save': return has && run(() => void this.projects.save(false));
      case 'common.saveAs': return has && run(() => void this.projects.save(true));
      case 'common.open': return run(() => void this.projects.open());
      case 'common.new': return run(() => void this.projects.newProject());
      case 'common.close': return this.projects.isOpen && run(() => void this.projects.close());
      case 'common.export': return has && run(() => void this.doExport());
      case 'common.undo': case 'common.redo':
        if (!has || isTyping(e.target)) return false;
        return run(() => { this.undoRedo(id === 'common.undo' ? 'undo' : 'redo'); if (this.reelPage.isOpen) this.reelPage.render(); });
    }
    return false;
  }

  /** A Cut / Reframe key's action; false when it does nothing here (the key then goes on as usual). */
  private editKey(id: string): boolean {
    const step = (n: number) => { this.clock.pause(); this.seek(this.snap(this.t) + n * this.frame); };
    const tool = TOOL_OF[id];
    if (tool) { if (!BUILT_TOOLS.includes(tool)) return false; setTlTool(tool); return true; }
    switch (id) {
      case 'edit.play': this.togglePlay(); break;
      case 'edit.stop': this.clock.pause(); break;
      case 'edit.playFwd': if (!this.clock.playing) this.togglePlay(); break;
      case 'edit.frameBack': step(-1); break;
      case 'edit.frameFwd': step(1); break;
      case 'edit.fiveBack': step(-5); break;
      case 'edit.fiveFwd': step(5); break;
      case 'edit.prevEdit': this.jumpEdit(-1); break;
      case 'edit.nextEdit': this.jumpEdit(1); break;
      case 'edit.home': this.clock.pause(); this.seek(0); break;
      case 'edit.end': this.clock.pause(); this.seek(this.seqEnd); break;
      case 'edit.markIn': this.setIn(); break;
      case 'edit.markOut': this.setOut(); break;
      case 'edit.goIn': this.seek(this.inS); break;
      case 'edit.goOut': this.seek(this.outS); break;
      case 'edit.clearIn': this.clearInOut(true, false); break;
      case 'edit.clearOut': this.clearInOut(false, true); break;
      case 'edit.clearInOut': this.clearInOut(true, true); break;
      case 'edit.addPart': if (this.mode !== 'cut') return false; this.addPart(); break;
      // Ctrl+K: the clips cut at the playhead on every track (a linked picture and its sound
      // together); in Cut an In / Out part there is split too.
      case 'edit.split': this.allTracks().razor(this.snap(this.t)); break;
      case 'edit.splitAll': this.allTracks().razor(this.snap(this.t)); break;
      case 'edit.snap': toast(toggleSnap() ? 'Snapping on' : 'Snapping off', 1000); break;
      case 'edit.delete': return this.deleteSelection();
      case 'edit.rippleTrimPrev': this.rippleTrimTo('start'); break;
      case 'edit.rippleTrimNext': this.rippleTrimTo('end'); break;
      case 'edit.rippleDelete': this.rippleDelete(); break;
      case 'edit.extract': if (this.outS - this.inS >= this.frame) this.cutTime([{ start: this.inS, end: this.outS }]); break;
      case 'edit.markClip': { const c = this.clipAtPlayhead(); if (!c) { toast('No clip under the playhead.', 1600); break; } this.inS = c.start; this.outS = c.start + c.length; this.changed(); break; }
      case 'edit.markSelection': {
        const sel = [...this.video.clips.filter((c) => c.id === this.video.pick || this.video.picks.has(c.id)), ...this.sound.clips.filter((c) => c.id === this.sound.pick || this.sound.picks.has(c.id))];
        if (!sel.length) { toast('Nothing selected.', 1600); break; }
        this.inS = Math.min(...sel.map((c) => c.start)); this.outS = Math.max(...sel.map((c) => c.start + c.length)); this.changed(); break;
      }
      case 'edit.nextMarker': { const m = this.markers.find((x) => x > this.t + this.frame / 2); if (m !== undefined) this.seek(m); break; }
      case 'edit.prevMarker': { const m = [...this.markers].reverse().find((x) => x < this.t - this.frame / 2); if (m !== undefined) this.seek(m); break; }
      case 'edit.selectAll': this.video.selectAll(); break;
      case 'edit.deselect': this.video.pick = null; this.sound.pick = null; this.selKeys = new Set(); this.renderTimeline(); this.renderAside(); break;
      case 'edit.nudgeBack': return this.nudge('ArrowLeft', false);
      case 'edit.nudgeFwd': return this.nudge('ArrowRight', false);
      case 'edit.nudgeBack5': return this.nudge('ArrowLeft', true);
      case 'edit.nudgeFwd5': return this.nudge('ArrowRight', true);
      case 'edit.nudgeUp': return this.nudge('ArrowUp', false);
      case 'edit.nudgeDown': return this.nudge('ArrowDown', false);
      case 'edit.speed': {
        const v = this.video.clips.find((c) => c.id === this.video.pick);
        if (!v || v.image) toast('Select a video clip first.', 1600); else this.speedDialog(v.id);
        break;
      }
      case 'edit.gain': {
        const v = this.video.clips.find((c) => c.id === this.video.pick);
        const sp = this.sound.pick, s = this.sound.clips.find((c) => (typeof sp === 'number' ? c.id === sp : v?.link !== undefined && c.link === v.link));
        if (!s) toast('Select a sound clip (or a picture with its sound) first.', 2000); else this.gainDialog(s.id);
        break;
      }
      case 'edit.unlink': {
        const vp = this.video.pick, sp = this.sound.pick;
        const side: 'video' | 'sound' | null = vp !== null ? 'video' : typeof sp === 'number' ? 'sound' : null;
        const pid = side === 'video' ? vp : sp;
        if (side && typeof pid === 'number' && this.isLinked(side, pid)) this.unlink(side, pid); else toast('Select a clip whose picture and sound are linked.', 2000);
        break;
      }
      case 'edit.zoomIn': this.timeline.zoomBy(1); break;
      case 'edit.zoomOut': this.timeline.zoomBy(-1); break;
      case 'edit.zoomFit': this.timeline.zoomFit(); break;
      case 'edit.still': void this.takeStill(); break;
      case 'edit.marker': this.addMarker(); break;
      case 'edit.back': this.host.backToOrganizer(); break;
      default: return false;
    }
    return true;
  }

  /** Delete / Backspace: a selected caption, clip, sound or Reframe keyframes; false when nothing is selected. */
  private deleteSelection(): boolean {
    // A picked gap closes, when no clip is selected.
    if (this.gap && this.video.pick === null && !this.video.picks.size && this.sound.pick === null && !this.sound.picks.size) { this.closeGap(); return true; }
    if (this.deleteSelectedCaption()) return true;
    // Pictures and sounds both shown selected (a box or Track select): both go, in one Undo step. A picture on a
    // locked track stops it all before anything is taken out (the sounds used to go with no Undo step).
    if (this.video.pick !== null || this.video.picks.size) {
      const locked = this.video.clips.find((c) => this.video.picks.has(c.id) && this.video.isLocked(c.track));
      if (locked) { toast(`V${locked.track + 1} is locked.`, 2400); return true; }
      // Linked picture and sound go together; an unlinked one (Ctrl+L) goes alone.
      this.sound.removeLinked(this.video.pickedLinks());
      if (this.sound.picks.size) this.sound.deleteSelected(false);
      this.video.deleteSelected();
      return true;
    }
    if (this.sound.pick !== null || this.sound.picks.size) {
      if (!this.video.removeLinked(this.sound.pickedLinks())) return true;
      this.sound.deleteSelected();
      return true;
    }
    if (this.mode === 'reframe' && this.selKeys.size) { this.deleteSelectedKeys(); return true; }
    return false;
  }

  /** The clip under the playhead: the selected one when it is there, else V1's, else any picture, else a sound. */
  private clipAtPlayhead(): { start: number; length: number; track: number; kind: 'video' | 'sound' } | null {
    const t = this.t + 1e-6, on = <T extends { start: number; length: number }>(c: T) => t >= c.start && t < c.start + c.length;
    const v = this.video.clips.filter(on), s = this.sound.clips.filter(on);
    const pick = v.find((c) => c.id === this.video.pick) ?? v.find((c) => c.track === 0) ?? v[0];
    if (pick) return { start: pick.start, length: pick.length, track: pick.track, kind: 'video' };
    const snd = s.find((c) => c.id === this.sound.pick) ?? s[0];
    return snd ? { start: snd.start, length: snd.length, track: snd.track, kind: 'sound' } : null;
  }

  /**
   * Q / W (ripple trim to the playhead): the clip under the playhead loses the
   * stretch before (Q) or after (W) the playhead, and what follows moves up to close the gap, on every track.
   */
  private rippleTrimTo(edge: 'start' | 'end'): void {
    const c = this.clipAtPlayhead(), t = this.snap(this.t);
    if (!c) { toast('No clip under the playhead.', 1600); return; }
    if (c.kind === 'video' && this.video.isLocked(c.track)) { toast(`V${c.track + 1} is locked.`, 1800); return; }
    const span = edge === 'start' ? { start: c.start, end: t } : { start: t, end: c.start + c.length };
    if (span.end - span.start < this.frame) return;
    this.cutTime([span]);
    this.seek(span.start);
  }

  /** Shift+Delete (ripple delete): the selected clips' time taken out on every track, the gap closed. */
  private rippleDelete(): void {
    const sel = [...this.video.clips.filter((c) => c.id === this.video.pick || this.video.picks.has(c.id)), ...this.sound.clips.filter((c) => c.id === this.sound.pick || this.sound.picks.has(c.id))];
    if (!sel.length) { toast('Nothing selected.', 1600); return; }
    const lockedV = this.video.clips.find((c) => sel.includes(c as never) && this.video.isLocked(c.track));
    if (lockedV) { toast(`V${lockedV.track + 1} is locked.`, 1800); return; }
    this.cutTime(sel.map((c) => ({ start: c.start, end: c.start + c.length })));
    this.video.pick = null; this.sound.pick = null;
  }

  /** Up / Down (previous / next edit point): the playhead to the nearest clip start or end, or Cut part edge. */
  private jumpEdit(dir: 1 | -1): void {
    const ends = (c: { start: number; length: number }) => [c.start, c.start + c.length];
    const pts = [0, this.seqEnd, ...this.video.clips.flatMap(ends), ...this.sound.clips.flatMap(ends), ...(this.mode === 'cut' ? this.clips.flatMap((c) => [c.inS, c.outS]) : [])];
    const t = this.t, near = this.frame / 2;
    const to = dir > 0 ? Math.min(...pts.filter((p) => p > t + near)) : Math.max(...pts.filter((p) => p < t - near));
    if (!Number.isFinite(to)) return;
    this.clock.pause();
    this.seek(to);
  }
}
