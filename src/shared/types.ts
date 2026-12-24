// Types shared by the app process (main) and the user interface (renderer).
import type { MediaKind } from './media-types.js';
import type { SpecEdit } from '../core/audio/spectral-edit.js';
import type { DenoiseOp } from '../core/audio/denoise.js';
import type { PasteOp } from '../core/audio/paste.js';
import type { SoundFix } from '../core/audio/sound-fix.js';
import type { ReelLook } from '../core/reel/look.js';
import type { TransKind } from '../core/reel/reel.js';
import type { ClipPlace as ReelClipPlace } from '../core/reel/clip-place.js';
import type { EncodeSettings } from '../core/encode/settings.js';
import type { PartAnims } from '../core/reel/anim.js';

/** What an Organizer item is: media, any other file, or a folder (show everything). */
export type EntryKind = MediaKind | 'other' | 'folder';

export interface FileEntry {
  name: string;
  path: string;
  /** Folder that holds the file. */
  folder: string;
  kind: EntryKind;
  ext: string;
  size: number;
  /** Milliseconds since epoch. */
  modified: number;
  created: number;
}

export interface FolderEntry {
  name: string;
  path: string;
  /** Milliseconds since epoch (0 when unknown). */
  modified: number;
}

export interface DirListing {
  path: string;
  folders: FolderEntry[];
  files: FileEntry[];
  /** True when "Include subfolders" stopped early at the file limit. */
  truncated: boolean;
  error?: string;
}

export interface Place {
  /** Display name, e.g. "Videos" or "BackUP 2 (E:)". */
  name: string;
  path: string;
  /** home = Home; quick = Quick access; drive / network = under This PC. */
  kind: 'home' | 'quick' | 'drive' | 'network';
  /** Quick access folder pinned in the system file browser. */
  pinned?: boolean;
}

export interface PathInfo {
  /** Cleaned-up path (quotes removed, %VARIABLES% filled in). */
  path: string;
  exists: boolean;
  isDir: boolean;
  /** The folder to open: the path itself, or the folder holding the file. */
  folder: string;
}

/** What our own MP4/MOV header reader found. Every field is optional: files differ. */
export interface MediaProbe {
  durationSec?: number;
  width?: number;
  height?: number;
  fps?: number;
  variableFrameRate?: boolean;
  /** Degrees clockwise from the rotation flag (0, 90, 180, 270). */
  rotation?: number;
  videoCodec?: string;
  audioCodec?: string;
  hasAudio?: boolean;
  /** Milliseconds since epoch, from the file header (mvhd creation time). */
  creationTime?: number;
}

export interface FfmpegStatus {
  found: boolean;
  ffmpegPath?: string;
  ffprobePath?: string;
  version?: string;
  /** Where it was found: saved location, system PATH, or a usual install folder. */
  source?: 'saved' | 'path' | 'common';
  /** What this FFmpeg can do (read once when it is found). */
  caps?: FfmpegCaps;
}

/** Auto captions: what the captions window needs to know. */
/** `modelBytes`: the model file's size (Light mode warns when it is too big for the PC's memory). */
export interface CaptionSetup { ffmpeg: boolean; whisper: boolean; model: string | null; modelBytes?: number; language: string; translate: boolean }

/** Abilities of the user's FFmpeg that features depend on. */
export interface FfmpegCaps {
  /** Main version (9 for "9.0.1"), or null for builds named by date. */
  major: number | null;
  /** Which of the encoders the app cares about are present (libx264, libx265, aac). */
  encoders: string[];
  /** Which of the filters the app cares about are present. */
  filters: string[];
  /** Lossless rotation flag option (FFmpeg 7+). */
  displayRotation: boolean;
  /** False when the encoder / filter lists could not be read: then nothing is greyed out because of them. */
  listsRead: boolean;
}

export interface Envelope {
  /** Loudness samples per second. */
  rate: number;
  values: Float32Array;
}

/** Technical details from ffprobe (the user's FFmpeg). */
export interface TechMeta {
  container?: string;
  durationSec?: number;
  overallBitrate?: number;
  video?: {
    codec?: string; profile?: string; level?: number; width?: number; height?: number;
    displayAspect?: string; pixelAspect?: string; pixelFormat?: string; bitDepth?: number; chroma?: string;
    colorRange?: string; colorSpace?: string; colorTransfer?: string; colorPrimaries?: string;
    scan?: string; fps?: number; avgFps?: number; bitrate?: number; frames?: number; rotation?: number;
    encoder?: string; handler?: string;
  };
  audio: Array<{ codec?: string; profile?: string; sampleRate?: number; channels?: number; layout?: string; bitDepth?: number; bitrate?: number; language?: string; title?: string }>;
  timecode?: string;
  /** Container tags (creation time, make/model on phones, encoder…). */
  tags: Record<string, string>;
}

/** Everything the app knows about one file, grouped for display. */
export interface FullMetadata {
  groups: Array<{ title: string; rows: Array<[string, string]> }>;
  /** Short values for the Details view columns. */
  quick: QuickCamera;
  /** Where values came from ("EXIF", "Canon maker notes", "ffprobe"…). */
  sources: string[];
  /** False when FFmpeg is not installed (technical details are then limited). */
  ffprobe: boolean;
}

export interface QuickCamera {
  camera?: string; iso?: string; shutter?: string; aperture?: string; kelvin?: string; lens?: string;
  focal?: string; whiteBalance?: string; profile?: string; bitrate?: string; codec?: string;
}

export interface AppInfo {
  appVersion: string;
  /** Version window: when this copy was built, Windows' version and the processor type. */
  built?: number; os?: string; arch?: string;
  electron: string;
  chrome: string;
  node: string;
  platform: string;
}

// ---------- Tools › Video (VIDEO_TAB_SPEC.md) ----------

export type SaveMode = 'fast' | 'exact';
/** "Same as original", or a chosen output. */
export type OutFormat = 'same' | 'h264' | 'h265' | 'mov';

/**
 * Export page: a whole file saved again. `video`: the same video copied, re-encoded, or Sound only; `audio`: the
 * sound format of a sound file (or of Sound only); `height`: 0 = the video's own size, else its short side at most
 * that; `quality`: picture and sound quality.
 */
/** `noAudio` (gallery Export › Video only): with `video: 'same'`, the picture copied and the sound left out. */
export interface ConvertOptions { video: 'same' | 'h264' | 'h265' | 'mov' | 'audio'; audio: 'mp3' | 'wav' | 'aac'; height: 0 | 1080 | 720; quality: 'high' | 'medium' | 'small'; noAudio?: boolean }
export type FillMode = 'crop' | 'blur' | 'color' | 'black';

export interface ReframeOut {
  width: number;
  height: number;
  fill: FillMode;
  /** For Fill · colour: "#RRGGBB". */
  color: string;
  /** Left → right position 0–100 when there are no keyframes (Centre = 50). */
  position: number;
  /** Top → bottom position 0–100 (missing in older requests: same as `position`). */
  positionY?: number;
  /** Zoom 100–400 % (missing: 100). */
  zoom?: number;
  /** Rotation in degrees, −180 … 180, clockwise (missing: 0). */
  rotation?: number;
  /** Older single keyframes (used when `motion` is missing). */
  keys: Array<{ t: number; x: number; y?: number; z?: number }>;
  /** Separate keyframes per property: position, scale %, rotation °. */
  motion?: { pos: Array<{ t: number; x: number; y: number }>; scale: Array<{ t: number; v: number }>; rot: Array<{ t: number; v: number }> };
  /** The source picture size as shown (after its rotation flag), needed to rotate around the picture's centre. */
  srcW?: number;
  srcH?: number;
  /** 0 (Quick) … 100 (Very smooth). */
  smooth: number;
}

/** A clip's Reframe framing in an export of the sequence: as ReframeOut's, for one clip; key times on its clock. */
export interface SeqFrame {
  fit: boolean; x: number; y: number; z: number; r: number; smooth: number;
  motion: { pos: Array<{ t: number; x: number; y: number }>; scale: Array<{ t: number; v: number }>; rot: Array<{ t: number; v: number }> };
  /** The clip's picture size as shown, needed to turn it around its centre. */
  srcW?: number; srcH?: number;
}

/** The sequence in an export (see ExportRequest.seq). */
export interface SeqOut {
  width: number; height: number; fps: number; fill: FillMode; color: string;
  clips: Array<{
    path: string; image: boolean; track: number; start: number; offset: number; length: number;
    x: number; y: number; size: number; opacity: number; fadeIn: number; fadeOut: number;
    pts?: Array<{ t: number; v: number }>; frame?: SeqFrame;
    /** Speed: the clip plays its file this many times as fast. */
    speed?: number;
    /** Cut's own turn of the clip, degrees clockwise. */
    r?: number;
    /** Split screen's grid box, % of the frame: the clip covers it, framed inside it. */
    cell?: { x: number; y: number; w: number; h: number };
    /** A text clip's animation: `path` is the app's name_%03d.png frames, 30 a second, from the clip's start. */
    frames?: boolean;
  }>;
}

/** One export asked for by the Video tool. Times are seconds in the source file (or the sequence's, with `seq`). */
export interface ExportRequest {
  source: string;
  /** audioFade: the Audio tool's "Save with fades" — the whole file with faded sound (A9). */
  kind: 'trim' | 'clip' | 'join' | 'reframe' | 'audioFade' | 'convert' | 'encode';
  /** convert: the Export page's choices for a whole file. */
  convert?: ConvertOptions;
  /** Export like a media encoder: one output's format, Video and Audio settings. */
  encode?: EncodeSettings;
  /** The folder chosen for this output in the Export queue; else the Save to folder or the original's. */
  outDir?: string;
  /** One part for trim / clip / reframe; the ticked parts, in order, for join. */
  segments: Array<{ start: number; end: number }>;
  /** Wanted file name without folder or extension; the app adds _2, _3… if it is taken. */
  name: string;
  save: SaveMode;
  format: OutFormat;
  fadeIn: number;
  fadeOut: number;
  /** 1 = 100 %. */
  volume: number;
  mute: boolean;
  /** Extra clockwise turn: 0, 90, 180 or 270. */
  rotate: number;
  reframe?: ReframeOut;
  /**
   * Added sound files: `start` is where each begins in the source video (s), `offset` where in its file,
   * `length` how long, `volume` 1 = 100 %. Mixed with the video's own sound (unless `mute`).
   */
  /** `pts`: the volume factor at places in the file (then `volume` is the track's alone). */
  sounds?: Array<{ path: string; start: number; offset: number; length: number; volume: number; pts?: Array<{ t: number; v: number }>; speed?: number; keepPitch?: boolean }>;
  /**
   * Videos and photos on tracks V2 … V8, bottom track first, laid over the final picture: centre x / y in % of
   * the frame, size in % of "fits the frame", opacity 0–1, fades in s. Times as in `sounds`.
   */
  overlays?: Array<{ path: string; image: boolean; start: number; offset: number; length: number; x: number; y: number; size: number; opacity: number; fadeIn: number; fadeOut: number; pts?: Array<{ t: number; v: number }> }>;
  /** V1 (the video's own picture) hidden: black under the upper tracks. */
  hideMain?: boolean;
  /**
   * The sequence: `segments` are its times, and its picture is built from these clips — a canvas `width` ×
   * `height` (black, or Fill's colour), every clip laid on it lowest track first for its time: at its place and size
   * like `overlays`, or (`frame`, Reframe) framed like Reframe frames a picture, with keyframes on the clip's own clock.
   * `sounds` then hold every sound (the video's own too) and `mute` is set. Without it, `segments` are the source's.
   */
  seq?: SeqOut;
  /** Light mode: the faster encoder setting (set by the export queue, not by the window). */
  fast?: boolean;
  /**
   * Reel edit: a speed for each part in `segments` (played in that order), the colour look; per part an
   * added clip (null = the video itself); music clips and texts (full-frame PNGs) on the reel's clock; the volume
   * of the parts' own sound (1 = 100 %).
   */
  reel?: {
    speeds: number[]; look: ReelLook;
    /** `place`: moved, scaled, turned, with the file's picture size; none = filled and centred. */
    clips?: Array<{ path: string; image: boolean; hasAudio: boolean; place?: ReelClipPlace } | null>;
    /** `speed`: an added clip's fixed sound plays at its part's speed; music plays as it is. */
    music?: Array<{ path: string; start: number; offset: number; length: number; volume: number; fadeIn: number; fadeOut: number; speed?: number }>;
    /**
     * The rows' things, lowest row first: a full-frame picture (a text or sticker; `seq`: a numbered picture series,
     * name_%03d.png, the frames of an animated text) or a `layer` (a photo or video file, its centre,
     * size and turn in the reel's pixels); `under`: under the main video.
     */
    texts?: Array<{
      path: string; start: number; end: number; seq?: boolean; under?: boolean;
      layer?: { image: boolean; offset: number; cx: number; cy: number; w: number; h: number; r: number; opacity: number };
    }>;
    videoVolume?: number;
    /** Transition from each part into the next (null = none). */
    trans?: Array<{ kind: TransKind; dur: number } | null>;
    /** How each part comes in and goes out (null = no animation). */
    anims?: Array<PartAnims | null>;
    /** Cover picture: the reel time of the frame, saved as a JPG next to the reel and inside the file. */
    cover?: number;
  };
  /** audioFade only: fade curves, −2 … 2 (core/audio/fades.ts). */
  fadeInCurve?: number;
  fadeOutCurve?: number;
  /** audioFade only: spectral edits (Delete / heal) from the Audio tool (core/audio/spectral-edit.ts). */
  spectral?: SpecEdit[];
  /** audioFade only, sound files only: time cut out, in the file's seconds. Fades are in the time after the cuts. */
  cuts?: Array<[number, number]>;
  /** audioFade only: DeNoise, in the file's seconds. */
  denoise?: DenoiseOp[];
  /** audioFade only: the Audio tool's working copy to take the sound from; `source` still gives the picture. */
  soundFrom?: string;
  /** Set by the export queue (not the window): the inputs whose sound is one channel, put on both sides at full level. */
  mono?: string[];
}

/**
 * The Audio tool's working copy: the sound of `source` as it is now — edits, DeNoise, cut-out time —
 * written with one change (Copy: only a stretch; Paste / Mix Paste: the copied sound `paste.clip` put in).
 */
export interface AudioWorkRequest {
  source: string; seconds: number;
  edits: SpecEdit[]; denoise: DenoiseOp[]; cuts: Array<[number, number]>;
  paste: { op: PasteOp; clip?: string } | null;
}

/** Done in the Audio tool opened from an editor: the fix, the sound's length, and the tool's working copy if any. */
export interface SoundFixRequest { fix: SoundFix; seconds: number; working?: string }

export type ExportStatus = 'waiting' | 'running' | 'done' | 'failed' | 'cancelled';

/** Help › Environment test: one line of the report. */
export interface EnvRow { group: string; label: string; value: string; status: 'ok' | 'warn' | 'fail' | 'info' }

/** Thunglish caption: what is needed to hear Tamil + English, and the words at a time chosen last. */
export interface ThunglishSetup { ffmpeg: boolean; whisper: boolean; model: string | null; modelBytes?: number; large: boolean; words: number }
/** Snapshot all: how many pictures were saved and where, those that failed, or why nothing was. */
export interface SnapshotsResult { saved: number; failed: string[]; cancelled: boolean; folder?: string; error?: string }

export interface ExportItem {
  id: number;
  source: string;
  /** Final file (chosen when the job is added; never an existing file). */
  outPath: string;
  label: string;
  /** The source parts this job writes (one In → Out, or several for a join). */
  segments: Array<{ start: number; end: number }>;
  /** "MP4 · H.264 · Exact" — what the new file will be. */
  format: string;
  /** The queue's Format and Preset columns: the format's name and preset for Export page outputs, else the job. */
  formatName?: string;
  preset?: string;
  status: ExportStatus;
  /** 0–1 while running. */
  progress: number;
  error?: string;
  added: number;
}

/** Per-video marks the Video tool keeps between sessions. */
export interface VideoMarks {
  /**
   * 1: saved as a sequence — `videoClips` hold V1's clips too and `sounds` the video's own sound, each clip with
   * the `link` it shares with its picture or sound. Without it, an edit from before: V1 is the opened video.
   */
  seq?: number;
  /** Scene detect: the camera cuts found (the video's own seconds), with the file's size and date then;
   * how they were found, and whether each shot is marked on the timeline. */
  scenes?: { cuts: number[]; size: number; modified: number; method?: number; flags?: boolean };
  /** Markers: places added by hand, in seconds of the video. */
  markers?: number[];
  inS?: number;
  outS?: number;
  fadeIn?: number;
  fadeOut?: number;
  volume?: number;
  mute?: boolean;
  rotate?: number;
  /** Cut: the parts list (before, the Clips list). */
  clips?: Array<{ id: number; name: string; inS: number; outS: number; on: boolean; edit?: { shape: string; reel: VideoMarks['reel'] }; bottom?: string }>;
  /** From older versions: Trim's added In / Out parts — read into the Cut list when a video opens, no longer saved. */
  trimParts?: Array<{ id: number; inS: number; outS: number }>;
  keys?: Array<{ t: number; x: number; y?: number; z?: number }>;
  /** Separate keyframes per property; when present, `keys` is not used. */
  motion?: { pos: Array<{ t: number; x: number; y: number }>; scale: Array<{ t: number; v: number }>; rot: Array<{ t: number; v: number }> };
  rotation?: number;
  /**
   * Sound clips, as in ExportRequest but with volume in %; `track` 0 = A1, `fileDur` the whole file,
   * `orig` = the video's own sound after Detach audio.
   */
  sounds?: Array<{ path: string; start: number; offset: number; length: number; volume: number; track?: number; fileDur?: number; orig?: boolean; pts?: Array<{ t: number; v: number }>; link?: number; fix?: SoundFix }>;
  /** Sound tracks A1 … A8. */
  soundTracks?: Array<{ mute: boolean; solo: boolean; volume: number }>;
  /** The video's own sound was detached into a clip. */
  detached?: boolean;
  /** Videos and photos on V2 … V8, as in core/edit/video-tracks.ts. */
  videoClips?: Array<{ path: string; image: boolean; start: number; offset: number; length: number; track: number; fileDur: number; x: number; y: number; size: number; opacity: number; fadeIn: number; fadeOut: number; link?: number; frame?: unknown }>;
  /** The Project panel's files: paths only. */
  project?: string[];
  /** Reel edit: the parts in play order (source seconds) with their speed, and the colour look. */
  reel?: {
    parts: Array<{ start: number; end: number; speed: number; src?: string; image?: boolean; hasAudio?: boolean; fileDur?: number; place?: ReelClipPlace }>;
    look: ReelLook;
    music?: unknown[]; texts?: unknown[]; stickers?: unknown[]; videoVolume?: number; cover?: number | null;
    /** Free rows: the reel layers and the main video's row; reels saved before have neither. */
    layers?: unknown[]; mainRow?: number;
  };
  /** Video tracks V1 … V8: hidden, locked, thumbnail view. */
  videoTracks?: Array<{ hidden: boolean; locked: boolean; thumbs: boolean; keys?: boolean }>;
  position?: number;
  /** Reframe up / down and zoom when there are no keyframes. */
  positionY?: number;
  zoom?: number;
  rfMode?: 'centre' | 'manual' | 'auto';
  smooth?: number;
}

// ---------- Culling ----------

export type CullState = 'keep' | 'reject';
/** A marked part of a clip, in seconds. */
export interface CullPart { from: number; to: number; state: CullState }
export type CullIssueKind = 'black' | 'dark' | 'bright' | 'blur' | 'shaky' | 'frozen';
/** A problem found by the automatic check, in seconds. */
export interface CullIssue { kind: CullIssueKind; from: number; to: number }
/**
 * `shake`: how shaky each half second is — the jitter ×10 000, rounded; −1 where it cannot be judged (dark, flat,
 * a cut). Lets Auto In / Out choose Strict / Normal / Relaxed without reading the video again. Older checks have none.
 */
export interface CullScan {
  issues: CullIssue[]; duration: number; checked: number; size: number; modified: number; shake?: number[];
  /** 'vidstab': Shaky and `shake` from FFmpeg's stabilisation analyser (its own scale); none: the grey frames'. */
  shakeBy?: 'vidstab';
}
/** Everything saved for one video. */
export interface CullInfo { state: CullState | null; parts: CullPart[]; scan?: CullScan }
/** The background check: the clip being read now and the ones waiting. */
export interface CullScanStatus { current: string | null; fraction: number; waiting: string[]; failed?: { path: string; error: string } }
