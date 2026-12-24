// The one list of messages the user interface may send to the app process.
// The preload script exposes exactly this API as `window.api`.
import type { LightChoice, PerfInfo } from '../core/perf/light.js';
import type { CopyStatus } from '../core/perf/copies.js';
import type { SoundFix } from '../core/audio/sound-fix.js';
import type { PackStatus, SoundWay } from './playback-pack.js';
import type { AudioWorkRequest, FileEntry, SoundFixRequest, EnvRow, SnapshotsResult, ThunglishSetup } from './types.js';
import type { HwEncoder } from '../core/encode/formats.js';
import type { AudioAnalysis } from '../core/audio/analysis.js';
import type { PersonSample } from '../core/reframe/auto-person/path.js';
import type { ProjectData } from '../core/edit/project-file.js';
/** A saved thumbnail: its file (shown through app://) and the picture's size. */
export interface ThumbHit { file: string; width: number; height: number }

import type {
  AppInfo, DirListing, Envelope, ExportItem, ExportRequest, FfmpegStatus, FullMetadata, MediaProbe, PathInfo, Place,
  QuickCamera, VideoMarks, CullInfo, CullScanStatus, CaptionSetup,
} from './types.js';

export const IPC = {
  listPlaces: 'fs:list-places',
  listDir: 'fs:list-dir',
  listDirDeep: 'fs:list-dir-deep',
  pathInfo: 'fs:path-info',
  /** Files by path, wherever they are (missing ones listed apart). */
  filesInfo: 'fs:files-info',
  copyText: 'clipboard:copy-text',
  probe: 'media:probe',
  metadata: 'media:metadata',
  cameraQuick: 'media:camera-quick',
  showInFolder: 'shell:show-in-folder',
  shellOpenWithList: 'shell:open-with-list',
  shellOpenWith: 'shell:open-with',
  shellChooseApp: 'shell:choose-app',
  shellCopyFiles: 'shell:copy-files',
  shellProperties: 'shell:properties',
  shellMenu: 'shell:menu',
  openWithSystem: 'shell:open-with-system',
  openFfmpegDownloadPage: 'shell:open-ffmpeg-download',
  pickFolder: 'dialog:pick-folder',
  saveFolderGet: 'export:save-folder-get',
  perfGet: 'perf:get',
  perfSet: 'perf:set',
  copyWant: 'copies:want',
  copyUsage: 'copies:usage',
  copyClear: 'copies:clear',
  copyChanged: 'copies:changed',
  saveFolderSet: 'export:save-folder-set',
  pickMediaFiles: 'dialog:pick-media-files',
  ffmpegStatus: 'ffmpeg:status',
  ffmpegRecheck: 'ffmpeg:recheck',
  ffmpegLocate: 'ffmpeg:locate',
  ffmpegEnvelope: 'ffmpeg:envelope',
  audioPeaks: 'ffmpeg:audio-peaks',
  appInfo: 'app:info',
  packStatus: 'pack:status',
  soundWay: 'pack:sound-way',
  packInstall: 'pack:install',
  packRemove: 'pack:remove',
  packOpenPage: 'pack:open-page',
  appRestart: 'app:restart',
  saveImage: 'stills:save-image',
  grabStill: 'stills:grab',
  closeWindow: 'window:close',
  uiGet: 'settings:ui-get',
  uiSet: 'settings:ui-set',
  pickVideoFile: 'dialog:pick-video-file',
  pickLayerFile: 'dialog:pick-layer-file',
  writeTempPng: 'reel:write-temp-png',
  writeTempSeq: 'reel:write-temp-seq',
  videoMarksLoad: 'video-tool:marks-load',
  videoMarksSave: 'video-tool:marks-save',
  videoMarksKeepCopy: 'video-tool:marks-keep-copy',
  explorerPicturesGet: 'explorer-pictures:get',
  explorerPicturesSet: 'explorer-pictures:set',
  /** Keyboard shortcuts: the changed keys, saving them; sent to every window when they change. */
  keymapGet: 'keys:get',
  keymapSet: 'keys:set',
  keymapChanged: 'keys:changed',
  /** Ctrl+C in the gallery: files on the Windows clipboard. */
  copyFiles: 'files:copy-to-clipboard',
  /** Background checks: the setting; a window saying someone is busy. */
  backgroundModeGet: 'background:mode-get',
  backgroundModeSet: 'background:mode-set',
  userActive: 'background:user-active',
  /** Saved thumbnails. */
  thumbGet: 'thumbs:get',
  thumbWindows: 'thumbs:windows',
  thumbSave: 'thumbs:save',
  thumbUsage: 'thumbs:usage',
  thumbClear: 'thumbs:clear',
  envTest: 'help:env-test',
  titleBarHeight: 'window:title-bar-height',
  thunglishSetup: 'thunglish:setup',
  thunglishPickModel: 'thunglish:pick-model',
  thunglishModelPage: 'thunglish:model-page',
  thunglishMake: 'thunglish:make',
  thunglishCancel: 'thunglish:cancel',
  thunglishProgress: 'thunglish:progress',
  snapshotsSave: 'snapshots:save',
  snapshotsCancel: 'snapshots:cancel',
  turnCopiesStart: 'turn-copies:start',
  splitFolder: 'split:folder',
  turnCopiesCancel: 'turn-copies:cancel',
  turnCopiesProgress: 'turn-copies:progress',
  snapshotsProgress: 'snapshots:progress',
  /** Media Edit project files. */
  projectSave: 'project:save',
  projectOpen: 'project:open',
  projectRecent: 'project:recent',
  projectRecentClear: 'project:recent-clear',
  projectRecentRemove: 'project:recent-remove',
  projectRecoverySave: 'project:recovery-save',
  projectRecoveryClear: 'project:recovery-clear',
  projectRecoveryPeek: 'project:recovery-peek',
  projectLocate: 'project:locate',
  /** Remove silence by speech: where people speak in a file; progress. */
  speechTrack: 'speech:track',
  speechProgress: 'speech:progress',
  sceneScan: 'scene:scan',
  sceneProgress: 'scene:progress',
  sceneCancel: 'scene:cancel',
  /** A video's marks were saved by another window: reload them. */
  videoPrefsGet: 'video-tool:prefs-get',
  videoPrefsSet: 'video-tool:prefs-set',
  /** Like probe, and for other formats asks the user's ffprobe (length, size, codecs). */
  probeFull: 'media:probe-full',
  /** Export queue: remove one row that is not running. */
  exportRemoveMany: 'export:remove-many',
  exportRestore: 'export:restore',
  /** Export queue: Save As for one output — where and under what name. */
  pickSavePath: 'dialog:pick-save-path',
  /** Export like a media encoder: the graphics-card encoders that work on this PC. */
  encodeHw: 'encode:hw',
  saveTextFile: 'dialog:save-text-file',
  pickAudioFile: 'dialog:pick-audio-file',
  audioSpectrogram: 'audio:spectrogram',
  /** Sent while a spectrogram is being read: { path, fraction }. */
  audioSpectrogramProgress: 'audio:spectrogram-progress',
  audioPcm: 'audio:pcm',
  syncSound: 'sync:sound',
  audioWork: 'audio:work',
  /** Sent while a working copy is written: fraction. */
  audioWorkProgress: 'audio:work-progress',
  audioWorkFree: 'audio:work-free',
  soundFix: 'audio:sound-fix',
  clipReverse: 'video:clip-reverse',
  fileRotateUndo: 'file:rotate-undo',
  fileRotateCanUndo: 'file:rotate-can-undo',
  /** Sent to every window when the app changed a file (its rotation flag): (path). */
  fileChanged: 'file:changed',
  openLicenses: 'app:open-licenses',
  autoReframeAvailable: 'auto-reframe:available',
  autoReframeCached: 'auto-reframe:cached',
  autoReframeAnalyse: 'auto-reframe:analyse',
  autoReframeCancel: 'auto-reframe:cancel',
  /** Sent while a video is analysed: (path, fraction). */
  autoReframeProgress: 'auto-reframe:progress',
  captionsSetup: 'captions:setup',
  captionsPickModel: 'captions:pick-model',
  captionsMake: 'captions:make',
  captionsCancel: 'captions:cancel',
  captionsProgress: 'captions:progress',
  cullSnapshot: 'cull:snapshot',
  cullSave: 'cull:save',
  cullCheck: 'cull:check',
  cullCancel: 'cull:cancel',
  cullStatus: 'cull:status',
  /** Sent to every window when a video's marks or check results change: (path, info). */
  cullChanged: 'cull:changed',
  /** Sent to every window while clips are being checked. */
  cullStatusChanged: 'cull:status-changed',
  /** Starts a normal Windows / macOS file drag (to another program, Explorer…) for these files. */
  startDrag: 'drag:start',
  exportAdd: 'export:add',
  exportCancel: 'export:cancel',
  exportList: 'export:list',
  exportClearFinished: 'export:clear-finished',
  /** Sent from the app process to every window when the export queue changes. */
  exportChanged: 'export:changed',
} as const;

export interface Api {
  listPlaces(): Promise<Place[]>;
  listDir(path: string): Promise<DirListing>;
  listDirDeep(path: string, limit: number): Promise<DirListing>;
  /** Checks a typed or pasted location. */
  pathInfo(path: string): Promise<PathInfo>;
  filesInfo(paths: string[]): Promise<{ files: FileEntry[]; missing: string[] }>;
  copyText(text: string): Promise<void>;
  probe(path: string): Promise<MediaProbe | null>;
  /** Every detail about a file: camera settings, lens, colour, video, audio, time & place. */
  metadata(path: string): Promise<FullMetadata | null>;
  /** Fast camera summary for the Details view columns (own reader only, no ffprobe). */
  cameraQuick(path: string): Promise<QuickCamera | null>;
  showInFolder(path: string): Promise<void>;
  /** File Explorer's options: the apps Windows offers for a file's type; open files in app `index` of that list. */
  shellOpenWithList(path: string): Promise<Array<{ i: number; name: string }>>;
  shellOpenWith(index: number, paths: string[]): Promise<boolean>;
  /** Windows' own "How do you want to open this file?". */
  shellChooseApp(path: string): Promise<boolean>;
  /** The files on the clipboard (a copy), to paste in File Explorer or another app. */
  shellCopyFiles(paths: string[]): Promise<boolean>;
  shellProperties(paths: string[]): Promise<boolean>;
  /** File Explorer's own right-click menu at the mouse, without the commands that change, move or remove files. */
  shellMenu(paths: string[], more: boolean): Promise<boolean>;
  /** Opens a non-media file in the program the system uses for it (PDF reader, zip tool…). */
  openWithSystem(path: string): Promise<void>;
  openFfmpegDownloadPage(): Promise<void>;
  pickFolder(): Promise<string | null>;
  /** Save to: the folder every export goes to, or null for next to the original. */
  saveFolderGet(): Promise<string | null>;
  /** Sets it (null = next to the original); returns what is set now. */
  saveFolderSet(path: string | null): Promise<string | null>;
  /** Light mode: this PC and whether it is on; set Auto, On or Off. */
  perfGet(): Promise<PerfInfo>;
  perfSet(choice: LightChoice): Promise<PerfInfo>;
  /** Editing copies: a video opened for editing (a copy is made in Light mode when it is heavy). */
  copyWant(path: string): Promise<CopyStatus | null>;
  copyUsage(): Promise<{ bytes: number; count: number }>;
  copyClear(): Promise<void>;
  onCopyChanged(cb: (s: CopyStatus) => void): void;
  pickMediaFiles(title?: string): Promise<string[]>;
  ffmpegStatus(): Promise<FfmpegStatus>;
  ffmpegRecheck(): Promise<FfmpegStatus>;
  ffmpegLocate(): Promise<FfmpegStatus>;
  /** `highpassHz` keeps only sounds above that pitch (the "High pitch only" filter). */
  ffmpegEnvelope(path: string, rate: number, highpassHz?: number): Promise<Envelope | null>;
  /** Audio tile waveform: about 200 peaks 0–1, kept in the app's data folder; null when it cannot be made. */
  audioPeaks(path: string): Promise<number[] | null>;
  appInfo(): Promise<AppInfo>;
  /** The Playback pack: what plays here. */
  packStatus(): Promise<PackStatus>;
  soundWay(path: string): Promise<SoundWay>;
  /** Asks for Electron's downloaded package and installs the full playback file from it (used from the next start). */
  packInstall(): Promise<{ ok: boolean; cancelled?: boolean; error?: string; status: PackStatus }>;
  /** Undo: the patent-free playback file back (from the next start). */
  packRemove(): Promise<{ ok: boolean; error?: string; status: PackStatus }>;
  /** Opens Electron's official page for the package (the only page this opens). */
  packOpenPage(): Promise<void>;
  /** Starts Media Edit again; closing asks about running exports as usual. */
  appRestart(): Promise<void>;
  /** Asks where to save a grabbed frame (PNG/JPG data URL). Returns the saved path, or null. */
  saveImage(dataUrl: string, suggestedPath: string): Promise<string | null>;
  /** One frame of a file at full size by FFmpeg, as a PNG data URL; null without FFmpeg. */
  grabStill(path: string, t: number): Promise<string | null>;
  closeWindow(): Promise<void>;
  /** Remembered Organizer layout (panels, pins, view, tile size, sort). */
  uiGet(): Promise<Record<string, unknown>>;
  uiSet(ui: Record<string, unknown>): Promise<void>;


  // Tools › Video (VIDEO_TAB_SPEC.md)
  /** Asks for one video file. */
  pickVideoFile(): Promise<string | null>;
  /** A video or photo for an upper video track. */
  pickLayerFile(): Promise<string | null>;
  /** Reel edit: saves a PNG picture (data URL) in the app's temporary folder; its path, or null. */
  writeTempPng(dataUrl: string): Promise<string | null>;
  /** Numbered PNGs (an animated text's frames) in a new temp folder; returns the name_%03d.png pattern. */
  writeTempSeq(dataUrls: string[]): Promise<string | null>;
  /** Trim points, clips and keyframes saved for this video. */
  videoMarksLoad(path: string): Promise<VideoMarks | null>;
  videoMarksSave(path: string, marks: VideoMarks | null): Promise<void>;
  /** A one-time copy of a video's saved marks, kept under `tag` in the app's data folder; true when it is there. */
  videoMarksKeepCopy(path: string, tag: string): Promise<boolean>;
  sceneScan(path: string): Promise<{ ok: boolean; cancelled: boolean; cuts: number[]; seconds: number; error?: string }>;
  sceneCancel(): Promise<void>;
  speechTrack(path: string): Promise<{ rate: number; snr: number[]; voice: number[]; rel: number[] } | null>;
  onSpeechProgress(cb: (path: string, fraction: number) => void): void;
  /** Video pictures in File Explorer: installed, and whether the FFmpeg step is on. */
  explorerPicturesGet(): Promise<{ available: boolean; on: boolean }>;
  explorerPicturesSet(on: boolean): Promise<{ ok: boolean; error?: string }>;
  /** Keyboard shortcuts someone changed; saving tells every window. */
  keymapGet(): Promise<Record<string, string[]>>;
  keymapSet(map: Record<string, string[]>): Promise<Record<string, string[]>>;
  onKeymapChanged(cb: (map: Record<string, string[]>) => void): void;
  /** Puts these files on the Windows clipboard, as Explorer's Copy. */
  copyFiles(paths: string[]): Promise<{ ok: boolean; count: number; error?: string }>;
  /** Background checks: Fastest, Balanced or Gentle. */
  backgroundModeGet(): Promise<'fastest' | 'balanced' | 'gentle'>;
  backgroundModeSet(mode: 'fastest' | 'balanced' | 'gentle'): Promise<'fastest' | 'balanced' | 'gentle'>;
  /** Someone is scrolling, dragging or playing (background checks step back for a moment). */
  userActive(): void;
  /** Saved thumbnails: the saved one (its URL and size), Windows' own one (saved when not too dark), saving one made
   * here, the space used, clearing. */
  thumbGet(path: string, size: number, modified: number): Promise<ThumbHit | null>;
  thumbWindows(path: string, size: number, modified: number): Promise<ThumbHit | null>;
  thumbSave(path: string, size: number, modified: number, jpeg: ArrayBuffer, width: number, height: number): Promise<ThumbHit | null>;
  thumbUsage(): Promise<{ files: number; bytes: number }>;
  thumbClear(): Promise<void>;
  /** Snapshot all: these frames of a video as JPEGs in a new folder; stop; progress. */
  snapshotsSave(file: string, parent: string, name: string, items: Array<{ t: number; name: string }>, bytes: number): Promise<SnapshotsResult>;
  snapshotsCancel(): Promise<void>;
  /** Turn copies: turned copies of these videos in a "Turned copies" folder next to each; originals only read. */
  turnCopiesStart(items: Array<{ path: string; cw: 90 | 180 | 270 }>): Promise<{ made: string[]; failed: Array<{ name: string; why: string }>; cancelled: boolean; folders: string[]; error?: string }>;
  turnCopiesCancel(): Promise<void>;
  /** Split into parts: the "<video> - parts" folder next to the video, after a free-space check. */
  splitFolder(video: string, needBytes: number): Promise<{ folder?: string; error?: string }>;
  onTurnCopiesProgress(cb: (done: number, total: number, name: string) => void): () => void;
  /** One title bar: the height of the screen's top row, for Windows' buttons. */
  setTitleBarHeight(height: number): void;
  /** Thunglish caption: the Large model, its official page, hearing the parts word by word, stop, progress. */
  thunglishSetup(): Promise<ThunglishSetup>;
  thunglishPickModel(): Promise<{ model?: string; modelBytes?: number; large?: boolean; error?: string }>;
  thunglishModelPage(): Promise<void>;
  thunglishMake(jobs: Array<{ file: string; start: number; length: number; mix?: Array<{ path: string; from: number; at: number; length: number; volume: number; speed?: number; keepPitch?: boolean }> }>, words: number): Promise<{ words?: Array<Array<{ s: number; e: number; w: string }>>; error?: string; cancelled?: boolean; processorPieces?: number; missed?: number; report?: { seconds: number; pieces: number; card: number; chip: number; processor: number; retries: number } }>;
  thunglishCancel(): Promise<void>;
  onThunglishProgress(cb: (fraction: number) => void): void;
  onSnapshotsProgress(cb: (done: number, total: number) => void): void;
  /** Help › Environment test: what this PC has for the app, line by line. */
  envTest(): Promise<EnvRow[]>;
  /** Media Edit project files: Save (to its own file) or Save as (asks; never replaces a file). */
  projectSave(req: { path: string | null; asNew: boolean; name: string; data: ProjectData }): Promise<{ ok: boolean; path?: string; cancelled?: boolean; error?: string }>;
  /** Opens a project (asks for one when no path): checked; media not found; a newer recovery copy. */
  projectOpen(path?: string): Promise<{ ok: boolean; cancelled?: boolean; notFound?: boolean; error?: string; path?: string; data?: ProjectData; missing?: string[]; recovery?: { data: ProjectData; saved: number } | null }>;
  projectRecent(): Promise<Array<{ path: string; name: string; exists: boolean }>>;
  projectRecentClear(): Promise<void>;
  projectRecentRemove(path: string): Promise<void>;
  projectRecoverySave(key: string, data: ProjectData): Promise<void>;
  projectRecoveryClear(key: string): Promise<void>;
  /** An unsaved project's recovery copy, or null. */
  projectRecoveryPeek(key: string): Promise<{ saved: number; data: ProjectData } | null>;
  /** Locate…: a folder chosen; the missing files found there by name (old path → new), or null when cancelled. */
  projectLocate(missing: string[]): Promise<Record<string, string> | null>;
  onSceneProgress(cb: (path: string, fraction: number) => void): void;
  /** Remembered choices: fades, save mode, format, ratio, name pattern. */
  videoPrefsGet(): Promise<Record<string, unknown>>;
  videoPrefsSet(prefs: Record<string, unknown>): Promise<void>;
  /** Header details of any media file: own reader first, then the user's ffprobe for other formats. */
  probeFull(path: string): Promise<MediaProbe | null>;
  /** Removes these rows (a running one is stopped first); the token undoes it with exportRestore. */
  exportRemoveMany(ids: number[]): Promise<number>;
  exportRestore(token: number): Promise<void>;
  /** Save As for an export output: the chosen full path, or null. Nothing is written. `ext` '' for a folder of pictures. */
  pickSavePath(defaultPath: string, ext: string): Promise<string | null>;
  /** The hardware encoders that work on this PC (tried once per FFmpeg); none without FFmpeg. */
  encodeHw(): Promise<HwEncoder[]>;
  /** Asks where to save a text file (the clip list as CSV). Returns the saved path, or null. */
  saveTextFile(text: string, suggestedPath: string, filterName: string, ext: string): Promise<string | null>;
  /** Adds export jobs; each gets a new, unused file name next to its original. */
  exportAdd(jobs: ExportRequest[]): Promise<{ items: ExportItem[]; error?: string }>;
  exportCancel(id: number): Promise<void>;
  exportList(): Promise<ExportItem[]>;
  exportClearFinished(): Promise<void>;
  onExportChanged(cb: (items: ExportItem[]) => void): void;

  // Audio tool
  /** Asks for one audio or video file. */
  pickAudioFile(): Promise<string | null>;
  /** Reads the sound with the user's FFmpeg: spectrogram and waveform peaks per channel (null without FFmpeg or sound). */
  audioSpectrogram(path: string, seconds: number): Promise<AudioAnalysis | null>;
  onAudioSpectrogramProgress(cb: (path: string, fraction: number) => void): void;
  /** A short piece of the sound as 16-bit samples (interleaved when stereo), for the sharp frequency view. Null without FFmpeg. */
  audioPcm(path: string, start: number, seconds: number, channels: 1 | 2): Promise<{ sampleRate: number; data: Int16Array } | null>;
  /** Auto sync: the whole file's sound, mono, at a low rate, with the user's FFmpeg (null without FFmpeg or sound). */
  syncSound(path: string): Promise<{ sampleRate: number; data: Int16Array } | null>;
  /** The Audio tool's working copy: a new WAV with the change, in the app's temporary folder. */
  audioWork(req: AudioWorkRequest): Promise<{ ok: boolean; path?: string; error?: string }>;
  onAudioWorkProgress(cb: (fraction: number) => void): void;
  /** Removes the working copies, except `keep` (the clipboard, the copy in use). */
  audioWorkFree(keep: string[]): Promise<void>;
  /** Done in the Audio tool opened from an editor: the fixed sound written in the app's folder. */
  soundFix(req: SoundFixRequest): Promise<{ ok: boolean; path?: string; fix?: SoundFix; error?: string }>;
  /** Reverse: file seconds offset … offset + seconds written backwards into the app's folder. */
  clipReverse(path: string, offset: number, seconds: number): Promise<{ ok: boolean; path?: string; error?: string }>;
  /** Rotate and apply: the video turned by `deg` by its rotation flag, in the original file (only those bytes). */
  /** Takes back the last applied turn, if the file is as the app left it. */
  fileRotateUndo(path: string): Promise<{ ok: boolean; error?: string }>;
  fileRotateCanUndo(path: string): Promise<boolean>;
  onFileChanged(cb: (path: string) => void): void;

  /** Opens the folder with the full licence texts of the third-party software. */
  openLicenses(): Promise<void>;

  // Auto Reframe · follow person
  /** False when the detection files are missing. */
  autoReframeAvailable(): Promise<boolean>;
  /** The people found earlier in this video (null if not analysed, or the file changed). */
  autoReframeCached(path: string): Promise<PersonSample[] | null>;
  /** Finds the people in the video (3 frames a second); result saved for next time. */
  autoReframeAnalyse(path: string): Promise<{ samples?: PersonSample[]; error?: string; cancelled?: boolean }>;
  autoReframeCancel(): Promise<void>;
  onAutoReframeProgress(cb: (path: string, fraction: number) => void): void;

  // Auto captions: FFmpeg's whisper filter with the user's own model file
  /** Whether FFmpeg can do it, the model found or chosen before, and the last language choice. */
  captionsSetup(): Promise<CaptionSetup>;
  captionsPickModel(): Promise<{ model?: string; modelBytes?: number; error?: string }>;
  /** What is said in each part (SRT text, times from the part's start). */
  captionsMake(jobs: Array<{ file: string; start: number; length: number; mix?: Array<{ path: string; from: number; at: number; length: number; volume: number; speed?: number; keepPitch?: boolean }> }>, language: string, translate: boolean): Promise<{ srt?: string[]; error?: string; cancelled?: boolean }>;
  captionsCancel(): Promise<void>;
  onCaptionsProgress(cb: (fraction: number) => void): void;

  // Culling
  /** Every video with keep / reject marks or check results. */
  cullSnapshot(): Promise<Record<string, CullInfo>>;
  /** Saves one video's marks (the check results are kept as sent). */
  cullSave(path: string, info: CullInfo): Promise<void>;
  /** Checks these videos for problems in the background. False when FFmpeg is not found. */
  cullCheck(paths: string[]): Promise<boolean>;
  /** Accurate shake: the user's FFmpeg has the stabilisation analyser. */
  cullCancel(): Promise<void>;
  cullStatus(): Promise<CullScanStatus>;
  onCullChanged(cb: (path: string, info: CullInfo) => void): void;
  onCullStatus(cb: (s: CullScanStatus) => void): void;
  /** Drags these files out of the app like File Explorer does (drop them in another program or a folder). Call from dragstart. */
  startDrag(paths: string[], iconDataUrl: string): void;
  /** Full path of a file dropped on the window. */
  pathForFile(file: File): string;
  /** URL the user interface uses to load a local file (images, video, audio). */
  mediaUrl(path: string): string;
  /** URL of `path` converted live from `start` seconds (formats the window cannot play); `audioOnly` for sound files. */
  liveUrl(path: string, start: number, audioOnly: boolean, track?: number | 'all'): string;
}

/** Custom scheme that serves both the UI and local media files from one origin. */
export const APP_SCHEME = 'app';
export const APP_HOST = 'local';
export const MEDIA_PREFIX = '/media/';
/** app://local/live/<path>?t=<seconds>[&a=1]: the file converted live by the user's FFmpeg (formats the window cannot play). */
export const LIVE_PREFIX = '/live/';
export const FFMPEG_DOWNLOAD_URL = 'https://ffmpeg.org/download.html';
