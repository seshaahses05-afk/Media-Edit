// Connects every message in shared/ipc.ts to its handler in the app process.
import { app, BrowserWindow, clipboard, dialog, ipcMain, nativeImage, shell } from 'electron';
import { audioTrackTitles } from '../audio-tracks.js';
import { checkFfmpegAt, detectFfmpeg, ffmpegAudioAnalysis, ffmpegEnvelope, ffmpegPeaks, ffmpegLiveStream, ffmpegPcm, ffmpegSyncPcm, ffprobeTech, type SourceInfo } from '../../services/ffmpeg/index.js';
import { setLiveSource } from '../protocol.js';
import { sourceCodec } from '../../core/edit/save-rules.js';
import { clearExportTemp, ExportQueue } from '../jobs/export-queue.js';
import { loadMarks, saveMarks, keepMarksCopy } from '../video-marks.js';
import { cleanKeymap } from '../../core/keys/shortcuts.js';
import { copyFilesToClipboard } from '../copy-files.js';
import { backgroundMode, setBackgroundMode, userActive } from '../jobs/background-priority.js';
import { registerThumbs } from '../thumb-cache.js';
import { registerShellOptions } from '../shell-options.js';
import { registerEnvTest } from '../env-test.js';
import { audioPeaks } from '../waveform-store.js';
import { cleanCull, CullStore } from '../cull-store.js';
import { CullQueue } from '../jobs/cull-queue.js';
import { PersonAnalyser } from '../auto-reframe/analyse.js';
import { buildMetadata } from '../../core/media/metadata-format.js';
import { readCameraMeta } from './camera-reader.js';
import { stat } from 'node:fs/promises';
import { basename, dirname } from 'node:path';
import { FFMPEG_DOWNLOAD_URL, IPC } from '../../shared/ipc.js';
import type { AppInfo, ExportRequest, FfmpegStatus, MediaProbe, VideoMarks } from '../../shared/types.js';
import { loadSettings, saveSettings } from '../settings.js';
import { registerProjects } from '../project-files.js';
import { explorerPicturesState, setExplorerPictures, tellExplorerFfmpeg } from '../explorer-pictures.js';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { filesInfo, listDir, listDirDeep, pathInfo, probe } from './files.js';
import { listPlaces } from './places.js';
import { workingHwEncoders } from '../../services/ffmpeg/hw-check.js';
import { registerCaptions } from './captions.js';
import { registerStills } from './stills.js';
import { registerSnapshots } from './snapshots.js';
import { registerTurnCopies } from './turn-copies.js';
import { registerSplitFolder } from './split-folder.js';
import { registerTitleBar } from '../windows/title-bar.js';
import { registerThunglish } from './thunglish.js';
import { registerScenes } from './scenes.js';
import { registerSpeech } from './speech.js';
import { registerAudioWork } from './audio-work.js';
import { registerClipReverse } from './clip-reverse.js';
import { registerRotateFile } from './rotate-file.js';
import { currentPerf, registerPerf } from './perf.js';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { release } from 'node:os';
import { join } from 'node:path';
import { SYNC_RATE } from '../../core/sync/wave-match.js';
import { aacPlan, windowsAac } from '../aac-sound.js';
import { installPack, packPlaying, packStatus, removePack, restartApp } from '../playback-pack.js';
import { PACK_PAGE_URL, PACK_ZIP_NAME, type SoundWay } from '../../shared/playback-pack.js';
import { canPreviewNatively, extOf } from '../../shared/media-types.js';

const MEDIA_FILTER = { name: 'Video and audio', extensions: ['mp4', 'm4v', 'mov', 'webm', 'mkv', 'mxf', 'avi', 'mts', 'mp3', 'wav', 'm4a', 'aac', 'flac'] };

let ffmpeg: FfmpegStatus | null = null;

/** 16×16 grey square, used only if the window could not draw a drag picture. */
const DRAG_ICON_PNG = 'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAGUlEQVR42mNoaGj4TwlmGDVg1IBRA4aLAQCJj38fh9fmyQAAAABJRU5ErkJggg==';

export async function currentFfmpeg(force = false): Promise<FfmpegStatus> {
  if (!ffmpeg || force) {
    ffmpeg = await detectFfmpeg(loadSettings().ffmpegPath);
    // Developer check runs only (VO_CAPTURE): VO_FAKE_CAPS='{"encoders":["aac"]}' pretends parts of FFmpeg are missing.
    if (process.env.VO_CAPTURE && process.env.VO_FAKE_CAPS && ffmpeg.caps) ffmpeg.caps = { ...ffmpeg.caps, ...JSON.parse(process.env.VO_FAKE_CAPS) };
    // The same FFmpeg makes File Explorer's pictures of videos Windows cannot read.
    if (ffmpeg.found && !process.env.VO_CAPTURE) void tellExplorerFfmpeg(ffmpeg.ffmpegPath).catch(() => undefined);
  }
  return ffmpeg;
}

function ffprobeFor(ff: FfmpegStatus): string | null {
  return ff.found ? ff.ffprobePath ?? join(dirname(ff.ffmpegPath ?? ''), process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe') : null;
}

/** What the export needs to know about a source: own header reader first, ffprobe for other formats. */
async function sourceInfo(path: string): Promise<SourceInfo | null> {
  const p = await probe(path);
  if (p) return { codec: sourceCodec(p.videoCodec), hasAudio: !!p.hasAudio, hasVideo: !!p.videoCodec, rotationCw: p.rotation ?? 0, ext: extname(path), width: p.width, height: p.height };
  const ffprobe = ffprobeFor(await currentFfmpeg());
  const t = ffprobe ? await ffprobeTech(ffprobe, path) : null;
  if (!t || (!t.video && !t.audio.length)) return null;
  // ffprobe gives the turn anticlockwise.
  return {
    codec: sourceCodec(t.video?.codec), hasAudio: t.audio.length > 0, hasVideo: !!t.video,
    rotationCw: ((-(t.video?.rotation ?? 0) % 360) + 360) % 360, ext: extname(path),
    width: t.video?.width, height: t.video?.height,
  };
}


export function registerIpc(nodeRoot: string): { exports: ExportQueue; cullQueue: CullQueue; persons: PersonAnalyser } {
  // Playback: formats the window cannot play are converted live by the user's FFmpeg.
  // Every audio track mixed by default; one track when chosen.
  setLiveSource(async (path, start, audioOnly, track) => {
    const s = await currentFfmpeg();
    if (!s.found || !s.ffmpegPath) return null;
    const count = (await audioTrackTitles(ffprobeFor(s), path)).length;
    return ffmpegLiveStream(s.ffmpegPath, path, start, audioOnly, { count, track: track ?? 'all' });
  });
  registerCaptions(() => currentFfmpeg());
  registerStills(() => currentFfmpeg());
  registerSnapshots(() => currentFfmpeg());
  registerSplitFolder();
  // Turn copies: turned copies in a "Turned copies" folder; every window hears the new folder.
  registerTurnCopies(() => currentFfmpeg(), join(app.getPath('userData'), 'rotation-journal'), (folder) => toAll(IPC.fileChanged, folder));
  registerTitleBar();
  registerThunglish(() => currentFfmpeg());
  // Remove silence by speech: the file's length for its progress.
  registerSpeech(() => currentFfmpeg(), async (path) => {
    const own = await probe(path).catch(() => null);
    if (own?.durationSec) return own.durationSec;
    const ff = ffprobeFor(await currentFfmpeg());
    return (ff ? await ffprobeTech(ff, path).catch(() => null) : null)?.durationSec ?? 0;
  });
  ipcMain.handle(IPC.explorerPicturesGet, () => explorerPicturesState());
  ipcMain.handle(IPC.explorerPicturesSet, (_e, on: unknown) => setExplorerPictures(on === true));
  // Keyboard shortcuts: only real actions and keys are kept; every window hears the change.
  ipcMain.handle(IPC.keymapGet, () => cleanKeymap(loadSettings().keymap));
  ipcMain.handle(IPC.copyFiles, (_e, paths: unknown) => copyFilesToClipboard(paths));
  ipcMain.handle(IPC.keymapSet, (_e, map: unknown) => {
    const clean = cleanKeymap(map);
    saveSettings({ keymap: clean });
    for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(IPC.keymapChanged, clean);
    return clean;
  });
  registerProjects();
  // Scene split: the video's frame rate and length from the full probe (FFmpeg's ffprobe when needed).
  registerScenes(() => currentFfmpeg(), async (path) => {
    const own = await probe(path).catch(() => null);
    if (own?.durationSec && own.fps) return { fps: own.fps, duration: own.durationSec };
    const ff = ffprobeFor(await currentFfmpeg());
    const t = ff ? await ffprobeTech(ff, path).catch(() => null) : null;
    return { fps: t?.video?.avgFps ?? t?.video?.fps ?? own?.fps ?? 0, duration: t?.durationSec ?? own?.durationSec ?? 0 };
  });
  const exportTemp = join(app.getPath('temp'), 'media-edit-export');
  clearExportTemp(exportTemp);
  const audioFormat = async (path: string): Promise<{ sampleRate: number; channels: 1 | 2 } | null> => {
    const ffprobe = ffprobeFor(await currentFfmpeg());
    const a = ffprobe ? (await ffprobeTech(ffprobe, path).catch(() => null))?.audio[0] : undefined;
    return a?.sampleRate ? { sampleRate: a.sampleRate, channels: (a.channels ?? 1) >= 2 ? 2 : 1 } : null;
  };
  // The Audio tool's working copies.
  registerAudioWork(() => currentFfmpeg(), audioFormat, app.getPath('temp'), app.getPath('userData'));
  registerClipReverse(() => currentFfmpeg(), app.getPath('userData'));
  const exports = new ExportQueue({
    ffmpeg: () => currentFfmpeg(),
    sourceInfo,
    audioFormat,
    tempRoot: exportTemp,
    saveFolder: () => loadSettings().exportFolder || undefined,
    fast: () => currentPerf().light,
    onChange: (items) => { for (const w of BrowserWindow.getAllWindows()) w.webContents.send(IPC.exportChanged, items); },
  });
  ipcMain.handle(IPC.exportAdd, (_e, jobs: ExportRequest[]) => exports.add(Array.isArray(jobs) ? jobs : []));
  // Save to: one remembered folder for every export; only a folder that exists can be set.
  ipcMain.handle(IPC.saveFolderGet, () => loadSettings().exportFolder ?? null);
  ipcMain.handle(IPC.saveFolderSet, (_e, path: unknown) => {
    const ok = typeof path === 'string' && existsSync(path) && statSync(path).isDirectory();
    saveSettings({ exportFolder: ok ? path : undefined });
    return ok ? path : null;
  });
  ipcMain.handle(IPC.exportCancel, (_e, id: number) => exports.cancel(Number(id)));
  ipcMain.handle(IPC.exportList, () => exports.list());
  ipcMain.handle(IPC.exportClearFinished, () => exports.clearFinished());
  // Files by path, wherever they are (Scene split checks the opened file's size and date).
  ipcMain.handle(IPC.filesInfo, (_e, paths: unknown) => filesInfo(paths));
  ipcMain.handle(IPC.exportRemoveMany, (_e, ids: unknown) => exports.removeMany((Array.isArray(ids) ? ids : []).map(Number).filter(Number.isFinite).slice(0, 5000)));
  ipcMain.handle(IPC.exportRestore, (_e, token: number) => exports.restore(Number(token)));
  ipcMain.handle(IPC.pickSavePath, async (e, defaultPath: string, ext: string) => {
    const x = String(ext ?? '').replace(/^\./, '');
    if (x && !/^[a-z0-9]{1,5}$/i.test(x)) return null;
    const r = await dialog.showSaveDialog(BrowserWindow.fromWebContents(e.sender)!, {
      title: 'Save as', defaultPath: String(defaultPath), filters: x ? [{ name: x.toUpperCase(), extensions: [x] }] : [],
    });
    return r.canceled || !r.filePath ? null : r.filePath;
  });
  ipcMain.handle(IPC.videoMarksLoad, (_e, path: string) => (typeof path === 'string' ? loadMarks(path) : null));
  ipcMain.handle(IPC.videoMarksKeepCopy, (_e, path: unknown, tag: unknown) => (typeof path === 'string' && typeof tag === 'string' ? keepMarksCopy(path, tag) : false));
  ipcMain.handle(IPC.videoMarksSave, (_e, path: string, marks: VideoMarks | null) => {
    if (typeof path !== 'string') return;
    saveMarks(path, marks);
  });
  ipcMain.handle(IPC.videoPrefsGet, () => loadSettings().videoTool ?? {});
  ipcMain.handle(IPC.videoPrefsSet, (_e, prefs: Record<string, unknown>) => { if (prefs && typeof prefs === 'object') saveSettings({ videoTool: prefs }); });
  // Drag out: the real files go to Windows' normal drag and drop, exactly as
  // when dragging from File Explorer, so another program (or a folder) receives them. Nothing is copied by the app.
  ipcMain.on(IPC.startDrag, (e, paths: unknown, iconDataUrl: unknown) => {
    const files = (Array.isArray(paths) ? paths : []).filter((p): p is string => typeof p === 'string' && existsSync(p)).slice(0, 500);
    if (!files.length) return;
    let icon = typeof iconDataUrl === 'string' && iconDataUrl.startsWith('data:image/') ? nativeImage.createFromDataURL(iconDataUrl) : nativeImage.createEmpty();
    if (icon.isEmpty()) icon = nativeImage.createFromBuffer(Buffer.from(DRAG_ICON_PNG, 'base64'));
    // Developer check runs (VO_CAPTURE) only report what would be dragged: a real drag needs a real mouse.
    if (process.env.VO_CAPTURE) { console.log('[drag]', JSON.stringify({ files: files.map((f) => basename(f)), icon: icon.getSize() })); return; }
    e.sender.startDrag({ file: files[0], files, icon });
  });
  // Audio tool: one spectrogram read at a time per window; a new request stops the previous one.
  const specJobs = new Map<number, AbortController>();
  ipcMain.handle(IPC.audioSpectrogram, async (e, path: string, seconds: number) => {
    if (typeof path !== 'string') return null;
    const s = await currentFfmpeg();
    if (!s.found || !s.ffmpegPath) return null;
    specJobs.get(e.sender.id)?.abort();
    const ac = new AbortController();
    specJobs.set(e.sender.id, ac);
    // Stereo files show left and right; mono (and anything unknown) one lane; more channels are mixed to two.
    const ffprobe = ffprobeFor(s);
    const tech = ffprobe ? await ffprobeTech(ffprobe, path).catch(() => null) : null;
    const channels: 1 | 2 = (tech?.audio[0]?.channels ?? 1) >= 2 ? 2 : 1;
    const result = await ffmpegAudioAnalysis(s.ffmpegPath, path, Number(seconds) || tech?.durationSec || 0, channels,
      (f) => { if (!e.sender.isDestroyed()) e.sender.send(IPC.audioSpectrogramProgress, path, f); }, ac.signal);
    if (specJobs.get(e.sender.id) === ac) specJobs.delete(e.sender.id);
    return ac.signal.aborted ? null : result;
  });
  // Culling: marks and check results go to every window (main window).
  const toAll = (channel: string, ...args: unknown[]) => { for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(channel, ...args); };
  const cullStore = new CullStore();
  // The editing copies are made below; the check asks them for a ready copy.
  let copyQueue: { readyCopy(path: string): string | null } | null = null;
  const cullQueue = new CullQueue({
    copyFor: (path) => copyQueue?.readyCopy(path) ?? null,
    store: cullStore,
    ffmpeg: () => currentFfmpeg(),
    duration: async (path) => {
      const p = await probe(path).catch(() => null);
      if (p?.durationSec) return p.durationSec;
      const ffprobe = ffprobeFor(await currentFfmpeg());
      return (ffprobe ? (await ffprobeTech(ffprobe, path).catch(() => null))?.durationSec : 0) ?? 0;
    },
    onStatus: (st) => toAll(IPC.cullStatusChanged, st),
    onInfo: (path, info) => toAll(IPC.cullChanged, path, info),
  });
  // Light mode: editing copies, and the culling check waiting while an export or Auto captions run.
  const copies = registerPerf({
    ffmpeg: async () => (await currentFfmpeg()).ffmpegPath ?? null,
    info: async (path) => {
      const ff = ffprobeFor(await currentFfmpeg()), t = ff ? await ffprobeTech(ff, path).catch(() => null) : null;
      return t?.video ? { width: t.video.width, height: t.video.height, codec: t.video.codec?.split(' / ')[0], duration: t.durationSec } : null;
    },
  }, [cullQueue]);
  copyQueue = copies;
  // Background checks: the setting, and the windows saying someone is busy (scrolling, dragging, playing).
  ipcMain.handle(IPC.backgroundModeGet, () => backgroundMode());
  ipcMain.handle(IPC.backgroundModeSet, (_e, m: unknown) => setBackgroundMode(m));
  ipcMain.on(IPC.userActive, () => userActive());
  registerThumbs();
  registerShellOptions();
  // Rotate and apply: a changed file's editing copy is dropped and every window reads it again.
  registerRotateFile(() => currentFfmpeg(), app.getPath('userData'), (path) => { copies.forget(path); toAll(IPC.fileChanged, path); });
  ipcMain.handle(IPC.cullSnapshot, () => cullStore.snapshot());
  ipcMain.handle(IPC.cullSave, (_e, path: string, info: unknown) => {
    if (typeof path !== 'string' || !path) return;
    const clean = cleanCull(info);
    // The check results always come from the app process, never from a window.
    const scan = cullStore.get(path)?.scan;
    const next = { state: clean.state, parts: clean.parts, ...(scan ? { scan } : {}) };
    cullStore.set(path, next);
    toAll(IPC.cullChanged, path, next);
  });
  // Accurate shake: does the user's FFmpeg have the stabilisation analyser?
  ipcMain.handle(IPC.cullCheck, (_e, paths: unknown) => cullQueue.add((Array.isArray(paths) ? paths : []).filter((p): p is string => typeof p === 'string').slice(0, 5000)));
  ipcMain.handle(IPC.cullCancel, () => cullQueue.cancelAll());
  ipcMain.handle(IPC.cullStatus, () => cullQueue.status());
  // Sharp frequency view: the visible seconds as samples. A new request from the same window stops the last one.
  const pcmJobs = new Map<number, AbortController>();
  ipcMain.handle(IPC.audioPcm, async (e, path: string, start: number, seconds: number, channels: number) => {
    if (typeof path !== 'string' || !Number.isFinite(start) || !Number.isFinite(seconds)) return null;
    const s = await currentFfmpeg();
    if (!s.found || !s.ffmpegPath) return null;
    pcmJobs.get(e.sender.id)?.abort();
    const ac = new AbortController();
    pcmJobs.set(e.sender.id, ac);
    const rate = 44100;
    const data = await ffmpegPcm(s.ffmpegPath, path, start, seconds, channels === 2 ? 2 : 1, rate, ac.signal);
    if (pcmJobs.get(e.sender.id) === ac) pcmJobs.delete(e.sender.id);
    return data ? { sampleRate: rate, data } : null;
  });
  // Auto sync: a file's whole sound at a low rate, matched wave against wave in the window.
  ipcMain.handle(IPC.syncSound, async (_e, path: string) => {
    if (typeof path !== 'string') return null;
    const s = await currentFfmpeg();
    if (!s.found || !s.ffmpegPath) return null;
    const rate = SYNC_RATE;
    const data = await ffmpegSyncPcm(s.ffmpegPath, path, rate);
    return data?.length ? { sampleRate: rate, data } : null;
  });
  // Auto Reframe · follow person: the detector starts on first use only.
  const persons = new PersonAnalyser({
    // The model and its engine are real files beside the sealed app (app.asar.unpacked).
    root: join(nodeRoot, '..', '..').replace(/app\.asar(?=$|[\\/])/, 'app.asar.unpacked'),
    workerFile: join(nodeRoot, 'main', 'auto-reframe', 'person-worker.js'),
    ffmpeg: () => currentFfmpeg(),
    duration: async (path) => {
      const p = await probe(path).catch(() => null);
      if (p?.durationSec) return p.durationSec;
      const ff = ffprobeFor(await currentFfmpeg());
      return (ff ? (await ffprobeTech(ff, path).catch(() => null))?.durationSec : 0) ?? 0;
    },
  });
  ipcMain.handle(IPC.autoReframeAvailable, () => persons.available());
  registerEnvTest({ ffmpeg: () => currentFfmpeg(), reframeReady: () => persons.available() });
  ipcMain.handle(IPC.openLicenses, () => shell.openPath(join(app.getAppPath().replace(/app\.asar$/, 'app.asar.unpacked'), 'licenses')).then(() => undefined));
  ipcMain.handle(IPC.autoReframeCached, async (_e, path: string) => (typeof path === 'string' ? (await persons.cached(path))?.samples ?? null : null));
  ipcMain.handle(IPC.autoReframeAnalyse, async (e, path: string) => {
    if (typeof path !== 'string') return { error: 'No video.' };
    const r = await persons.analyse(path, (f) => { if (!e.sender.isDestroyed()) e.sender.send(IPC.autoReframeProgress, path, f); });
    return { samples: r.analysis?.samples, error: r.error, cancelled: r.cancelled };
  });
  ipcMain.handle(IPC.autoReframeCancel, () => persons.cancel());
  ipcMain.handle(IPC.pickAudioFile, async (e) => {
    const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender)!, {
      title: 'Open in the Audio tool', properties: ['openFile'],
      filters: [MEDIA_FILTER, { name: 'All files', extensions: ['*'] }],
    });
    return r.canceled ? null : r.filePaths[0] ?? null;
  });
  ipcMain.handle(IPC.saveTextFile, async (e, text: string, suggestedPath: string, filterName: string, ext: string) => {
    if (typeof text !== 'string' || !/^[a-z0-9]{1,5}$/i.test(String(ext))) return null;
    const r = await dialog.showSaveDialog(BrowserWindow.fromWebContents(e.sender)!, {
      defaultPath: String(suggestedPath), filters: [{ name: String(filterName), extensions: [ext] }],
    });
    if (r.canceled || !r.filePath) return null;
    await writeFile(r.filePath, text, 'utf8');
    return r.filePath;
  });
  ipcMain.handle(IPC.pickVideoFile, async (e) => {
    const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender)!, {
      title: 'Open a video in the Video tool', properties: ['openFile'],
      filters: [{ name: 'Video', extensions: ['mp4', 'm4v', 'mov', 'mkv', 'webm', 'mts', 'm2ts', 'avi', 'mxf'] }, { name: 'All files', extensions: ['*'] }],
    });
    return r.canceled ? null : r.filePaths[0] ?? null;
  });
  ipcMain.handle(IPC.pickLayerFile, async (e) => {
    // Developer checks only (VO_CAPTURE runs): the chosen file from VO_DIALOG_FILE ({ layer }), no window.
    if (process.env.VO_CAPTURE && process.env.VO_DIALOG_FILE) {
      try { const v = (JSON.parse(readFileSync(process.env.VO_DIALOG_FILE, 'utf8')) as Record<string, unknown>).layer; if (typeof v === 'string') return v; } catch { /* the dialog */ }
    }
    const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender)!, {
      title: 'Insert a video or photo', properties: ['openFile'],
      filters: [
        { name: 'Videos and photos', extensions: ['mp4', 'm4v', 'mov', 'mkv', 'webm', 'mts', 'm2ts', 'avi', 'mxf', 'jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'tif', 'tiff'] },
        { name: 'All files', extensions: ['*'] },
      ],
    });
    return r.canceled ? null : r.filePaths[0] ?? null;
  });
  // Reel edit's text pictures: only PNG data, only into the app's own temporary folder.
  const reelTemp = join(app.getPath('temp'), 'media-edit-reel');
  let reelPics = 0;
  // Pictures left from earlier runs (texts, animated text frames) are not needed once the app starts again.
  void rm(reelTemp, { recursive: true, force: true }).catch(() => undefined);
  const prefix = 'data:image/png;base64,';
  const isPng = (d: unknown): d is string => typeof d === 'string' && d.startsWith(prefix) && d.length <= 60_000_000;
  ipcMain.handle(IPC.writeTempSeq, async (_e, list: unknown) => {
    if (!Array.isArray(list) || !list.length || list.length > 999 || !list.every(isPng)) return null;
    const dir = join(reelTemp, `seq-${Date.now()}-${++reelPics}`);
    await mkdir(dir, { recursive: true });
    await Promise.all(list.map((d, i) => writeFile(join(dir, `f_${String(i).padStart(3, '0')}.png`), Buffer.from(d.slice(prefix.length), 'base64'))));
    return join(dir, 'f_%03d.png');
  });
  ipcMain.handle(IPC.writeTempPng, async (_e, dataUrl: unknown) => {
    if (!isPng(dataUrl)) return null;
    await mkdir(reelTemp, { recursive: true });
    const out = join(reelTemp, `text-${Date.now()}-${++reelPics}.png`);
    await writeFile(out, Buffer.from(dataUrl.slice(prefix.length), 'base64'));
    return out;
  });

  ipcMain.handle(IPC.listPlaces, () => listPlaces());
  ipcMain.handle(IPC.listDir, (_e, path: string) => listDir(path));
  ipcMain.handle(IPC.listDirDeep, (_e, path: string, limit: number) => listDirDeep(path, limit));
  ipcMain.handle(IPC.probe, (_e, path: string) => probe(path));
  ipcMain.handle(IPC.encodeHw, async () => { const s = await currentFfmpeg(); return s.ffmpegPath ? workingHwEncoders(s.ffmpegPath) : []; });
  ipcMain.handle(IPC.probeFull, async (_e, path: string): Promise<MediaProbe | null> => {
    if (typeof path !== 'string') return null;
    const own = await probe(path).catch(() => null);
    if (own?.durationSec) return own;
    const ff = ffprobeFor(await currentFfmpeg());
    const t = ff ? await ffprobeTech(ff, path).catch(() => null) : null;
    if (!t) return own;
    const short = (c?: string) => c?.split(' / ')[0];
    return {
      durationSec: t.durationSec, width: t.video?.width, height: t.video?.height, fps: t.video?.avgFps ?? t.video?.fps,
      rotation: ((-(t.video?.rotation ?? 0) % 360) + 360) % 360, videoCodec: short(t.video?.codec), audioCodec: short(t.audio[0]?.codec), hasAudio: t.audio.length > 0,
    };
  });
  ipcMain.handle(IPC.pathInfo, (_e, path: string) => pathInfo(path));
  ipcMain.handle(IPC.metadata, async (_e, path: string) => {
    try {
      const st = await stat(path);
      const ffprobe = ffprobeFor(await currentFfmpeg());
      const [probed, cam, tech] = await Promise.all([probe(path), readCameraMeta(path), ffprobe ? ffprobeTech(ffprobe, path) : Promise.resolve(null)]);
      return buildMetadata({ name: basename(path), folder: dirname(path), size: st.size, created: st.birthtimeMs || st.ctimeMs, modified: st.mtimeMs }, probed, cam, tech);
    } catch {
      return null;
    }
  });
  ipcMain.handle(IPC.cameraQuick, async (_e, path: string) => {
    const [probed, cam] = await Promise.all([probe(path), readCameraMeta(path)]);
    if (!probed && !cam) return null;
    return buildMetadata({ name: basename(path), folder: dirname(path), size: 0, created: 0, modified: 0 }, probed, cam, null).quick;
  });
  ipcMain.handle(IPC.copyText, (_e, text: string) => clipboard.writeText(String(text)));

  ipcMain.handle(IPC.showInFolder, (_e, path: string) => shell.showItemInFolder(path));
  ipcMain.handle(IPC.openWithSystem, async (_e, path: string) => { await shell.openPath(path); });
  // Only the official FFmpeg download page may be opened.
  ipcMain.handle(IPC.openFfmpegDownloadPage, () => shell.openExternal(FFMPEG_DOWNLOAD_URL));

  // The Playback pack: only Electron's own page is opened; the file is chosen here, never given by the page.
  ipcMain.handle(IPC.packStatus, async () => ({ ...packStatus(), windowsSound: await windowsAac() }));
  ipcMain.handle(IPC.soundWay, async (_e, path: unknown): Promise<SoundWay> => {
    // Formats the window cannot play are converted by FFmpeg anyway, with sound it can play.
    if (typeof path !== 'string' || packPlaying() === 'full' || !canPreviewNatively(path)) return 'ok';
    if (extOf(path) !== 'aac' && await aacPlan(path) !== 'cannot') return 'ok';
    const s = await currentFfmpeg();
    return s.found && s.ffmpegPath ? 'ffmpeg' : 'pack';
  });
  ipcMain.handle(IPC.packOpenPage, () => shell.openExternal(PACK_PAGE_URL));
  ipcMain.handle(IPC.packInstall, async (e) => {
    // Developer checks only (VO_CAPTURE runs): the chosen file from VO_DIALOG_FILE ({ pack }), no window.
    const dev = process.env.VO_CAPTURE && process.env.VO_DIALOG_FILE ? (() => { try { const v = (JSON.parse(readFileSync(process.env.VO_DIALOG_FILE!, 'utf8')) as Record<string, unknown>).pack; return typeof v === 'string' ? v : null; } catch { return null; } })() : null;
    if (dev) return installPack(dev);
    const win = BrowserWindow.fromWebContents(e.sender);
    const opts = { title: `Choose ${PACK_ZIP_NAME}`, properties: ['openFile' as const], filters: [{ name: 'Electron package', extensions: ['zip', 'dll'] }] };
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (r.canceled || !r.filePaths[0]) return { ok: false, cancelled: true, status: packStatus() };
    return installPack(r.filePaths[0]);
  });
  ipcMain.handle(IPC.packRemove, () => removePack());
  ipcMain.handle(IPC.appRestart, () => restartApp());

  ipcMain.handle(IPC.pickFolder, async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
    return r.canceled ? null : r.filePaths[0] ?? null;
  });
  ipcMain.handle(IPC.pickMediaFiles, async (e, title?: string) => {
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const r = await dialog.showOpenDialog(win, {
      title: typeof title === 'string' && title ? title.slice(0, 80) : 'Add camera files (opened, not imported)',
      properties: ['openFile', 'multiSelections'],
      filters: [MEDIA_FILTER, { name: 'All files', extensions: ['*'] }],
    });
    return r.canceled ? [] : r.filePaths;
  });

  ipcMain.handle(IPC.ffmpegStatus, () => currentFfmpeg());
  ipcMain.handle(IPC.ffmpegRecheck, () => currentFfmpeg(true));
  ipcMain.handle(IPC.ffmpegLocate, async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const r = await dialog.showOpenDialog(win, {
      title: 'Locate FFmpeg',
      properties: ['openFile'],
      filters: process.platform === 'win32' ? [{ name: 'FFmpeg', extensions: ['exe'] }] : [],
    });
    if (r.canceled || !r.filePaths[0]) return currentFfmpeg();
    const s = await checkFfmpegAt(r.filePaths[0]);
    if (s.found) {
      saveSettings({ ffmpegPath: s.ffmpegPath });
      ffmpeg = s;
    }
    return s.found ? s : currentFfmpeg();
  });
  ipcMain.handle(IPC.ffmpegEnvelope, async (_e, path: string, rate: number, highpassHz?: number) => {
    const s = await currentFfmpeg();
    return s.found && s.ffmpegPath ? ffmpegEnvelope(s.ffmpegPath, path, rate, highpassHz) : null;
  });
  // Audio tile waveforms: nothing without FFmpeg; the audio file is only read.
  ipcMain.handle(IPC.audioPeaks, async (_e, path: string) => {
    if (typeof path !== 'string' || !path) return null;
    const s = await currentFfmpeg();
    const ff = s.found ? s.ffmpegPath : undefined;
    return ff ? audioPeaks(path, () => ffmpegPeaks(ff, path)) : null;
  });
  ipcMain.handle(IPC.closeWindow, (e) => BrowserWindow.fromWebContents(e.sender)?.close());
  ipcMain.handle(IPC.uiGet, () => loadSettings().ui ?? {});
  // Merged, so the Organizer's layout and the other window settings are each saved without losing the other.
  ipcMain.handle(IPC.uiSet, (_e, ui: Record<string, unknown>) => { if (ui && typeof ui === 'object') saveSettings({ ui: { ...(loadSettings().ui ?? {}), ...ui } }); });
  // Grab still frame: saved as a new file the user names (the system dialog confirms any overwrite).
  ipcMain.handle(IPC.saveImage, async (e, dataUrl: string, suggestedPath: string) => {
    const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(dataUrl);
    if (!m) return null;
    const win = BrowserWindow.fromWebContents(e.sender)!;
    const r = await dialog.showSaveDialog(win, {
      title: 'Save still frame',
      defaultPath: suggestedPath,
      filters: [{ name: 'PNG image', extensions: ['png'] }, { name: 'JPG image', extensions: ['jpg', 'jpeg'] }],
    });
    if (r.canceled || !r.filePath) return null;
    const wantJpg = ['.jpg', '.jpeg'].includes(extname(r.filePath).toLowerCase());
    if (wantJpg !== (m[1] === 'jpeg')) {
      // The user picked the other format in the dialog: convert it here.
      const img = nativeImage.createFromDataURL(dataUrl);
      await writeFile(r.filePath, wantJpg ? img.toJPEG(92) : img.toPNG());
    } else {
      await writeFile(r.filePath, Buffer.from(m[2], 'base64'));
    }
    return r.filePath;
  });

  ipcMain.handle(IPC.appInfo, (): AppInfo => ({
    appVersion: app.getVersion(),
    built: (() => { try { return statSync(__filename).mtimeMs; } catch { return undefined; } })(),
    os: release(), arch: process.arch,
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    platform: process.platform,
  }));
  return { exports, cullQueue, persons };
}
