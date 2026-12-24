// Export queue for the Video tool (VIDEO_TAB_SPEC §7): jobs run one at a time in the background.
// Each export writes a new file next to the original; originals are never changed, and an
// existing file is never overwritten. Unfinished files are removed.
import { heavyStart } from './heavy.js';
import { speedFromSaved } from '../../core/edit/clip-speed.js';
import { SPEEDS, TRANS } from '../../core/reel/reel.js';
import { lookFromSaved } from '../../core/reel/look.js';
import { placeFromSaved } from '../../core/reel/clip-place.js';
import { cleanEncode } from '../../core/encode/settings.js';
import { formatDef } from '../../core/encode/formats.js';
import { animFromSaved } from '../../core/reel/anim.js';
import { existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { copyFile, rename, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { safeName, splitExt, uniqueName } from '../../core/edit/names.js';
import {
  audioEncoderFor, audioFadeFilter, buildEditPlan, describeOutput, exportNeeds, isExact, outputExt, runFfmpeg, runSpectralSave, unsupportedReason, wantsFaststart,
  type SourceInfo,
} from '../../services/ffmpeg/index.js';
import { cleanEdits } from '../../core/audio/spectral-edit.js';
import { cleanDenoise } from '../../core/audio/denoise.js';
import { cleanPts, cleanSeq } from './clean-seq.js';
import { cutTotal, mergeCuts, type Cut } from '../../core/audio/timeline.js';
import type { ExportItem, ExportRequest, FfmpegStatus } from '../../shared/types.js';

interface Job { item: ExportItem; req: ExportRequest; info: SourceInfo; partial: string; cover?: string }

export interface ExportQueueDeps {
  ffmpeg: () => Promise<FfmpegStatus>;
  sourceInfo: (path: string) => Promise<SourceInfo | null>;
  /** Sample rate and channels (1 or 2) of a file's sound, for saves with spectral edits. */
  audioFormat: (path: string) => Promise<{ sampleRate: number; channels: 1 | 2 } | null>;
  tempRoot: string;
  onChange: (items: ExportItem[]) => void;
  /** Save to: the folder chosen for every export, or undefined for next to the original. */
  saveFolder?: () => string | undefined;
  /** Light mode: exports use the faster encoder setting. */
  fast?: () => boolean;
}

const KINDS = ['trim', 'clip', 'join', 'reframe', 'audioFade', 'convert', 'encode'];
const isFolder = (p: string) => { try { return statSync(p).isDirectory(); } catch { return false; } };
const finite = (n: unknown, lo: number, hi: number, dflt: number) => (typeof n === 'number' && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt);

/** Reframe keyframes per property from the window, checked. */
function cleanMotion(m: unknown): NonNullable<ExportRequest['reframe']>['motion'] {
  if (!m || typeof m !== 'object') return undefined;
  const raw = m as Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? v.slice(0, 2000) : []) as Array<Record<string, unknown>>;
  return {
    pos: list(raw.pos).map((k) => ({ t: finite(k?.t, 0, 1e7, 0), x: finite(k?.x, 0, 100, 50), y: finite(k?.y, 0, 100, 50) })),
    scale: list(raw.scale).map((k) => ({ t: finite(k?.t, 0, 1e7, 0), v: finite(k?.v, 20, 400, 100) })),
    rot: list(raw.rot).map((k) => ({ t: finite(k?.t, 0, 1e7, 0), v: finite(k?.v, -180, 180, 0) })),
  };
}

/** Reel edit's extras from the window, checked: files must exist; numbers are kept in range. */
function cleanReel(raw: NonNullable<ExportRequest['reel']>, n: number): ExportRequest['reel'] {
  const file = (p: unknown): p is string => typeof p === 'string' && existsSync(p);
  const clips = (Array.isArray(raw.clips) ? raw.clips : []).slice(0, n);
  return {
    speeds: Array.from({ length: n }, (_x, i) => (SPEEDS.includes(raw.speeds[i]) ? raw.speeds[i] : 1)),
    look: lookFromSaved(raw.look),
    clips: Array.from({ length: n }, (_x, i) => {
      const c = clips[i], place = placeFromSaved(c?.place);
      return c && file(c.path) ? { path: c.path, image: c.image === true, hasAudio: c.hasAudio === true, ...(place ? { place } : {}) } : null;
    }),
    music: (Array.isArray(raw.music) ? raw.music : []).slice(0, 100).filter((m) => m && file(m.path)).map((m) => ({
      path: m.path, start: finite(m.start, 0, 1e7, 0), offset: finite(m.offset, 0, 1e7, 0), length: finite(m.length, 0, 1e7, 0),
      volume: finite(m.volume, 0, 2, 1), fadeIn: finite(m.fadeIn, 0, 10, 0), fadeOut: finite(m.fadeOut, 0, 10, 0),
      ...(typeof m.speed === 'number' && SPEEDS.includes(m.speed) && m.speed !== 1 ? { speed: m.speed } : {}),
    })),
    // A text's frames (seq) are name_%03d.png; the first one must be there. A layer is any photo or video file,
    // with its place in the reel's pixels; `under` puts a row below the main video. Up to 5,000 rows: runs of
    // back-to-back captions go to FFmpeg as one list (audit fix, 16 Nov 2026), so long captioned reels keep them all.
    texts: (Array.isArray(raw.texts) ? raw.texts : []).slice(0, 5000)
      .filter((t) => t && typeof t.path === 'string' && (t.layer ? file(t.path)
        : t.seq === true ? /_%03d\.png$/i.test(t.path) && file(t.path.replace('%03d', '000')) : file(t.path) && /\.png$/i.test(t.path)))
      .map((t) => {
        const l = t.layer, layer = l ? {
          image: l.image === true, offset: finite(l.offset, 0, 1e7, 0), cx: finite(l.cx, -1e5, 1e5, 0), cy: finite(l.cy, -1e5, 1e5, 0),
          w: finite(l.w, 2, 16384, 2), h: finite(l.h, 2, 16384, 2), r: finite(l.r, -360, 360, 0), opacity: finite(l.opacity, 0, 100, 100),
        } : undefined;
        return { path: t.path, start: finite(t.start, 0, 1e7, 0), end: finite(t.end, 0, 1e7, 0), ...(t.seq === true && !layer ? { seq: true } : {}),
          ...(t.under === true ? { under: true } : {}), ...(layer ? { layer } : {}) };
      }),
    videoVolume: finite(raw.videoVolume, 0, 2, 1),
    trans: Array.from({ length: n }, (_x, i) => {
      const t = Array.isArray(raw.trans) ? raw.trans[i] : null;
      return i < n - 1 && t && TRANS.some(([k]) => k === t.kind) ? { kind: t.kind, dur: finite(t.dur, 0.1, 2, 0.5) } : null;
    }),
    anims: Array.from({ length: n }, (_x, i) => {
      const a = Array.isArray(raw.anims) ? raw.anims[i] : null, ai = animFromSaved(a?.animIn), ao = animFromSaved(a?.animOut);
      return ai || ao ? { ...(ai ? { animIn: ai } : {}), ...(ao ? { animOut: ao } : {}) } : null;
    }),
    cover: typeof raw.cover === 'number' && Number.isFinite(raw.cover) ? Math.max(0, raw.cover) : undefined,
  };
}

/** The Export page's choices, each kept to the ones it offers. */
function cleanConvert(raw: ExportRequest['convert']): NonNullable<ExportRequest['convert']> {
  const c = (raw ?? {}) as Partial<NonNullable<ExportRequest['convert']>>;
  return {
    video: (['same', 'h264', 'h265', 'mov', 'audio'] as const).includes(c.video!) ? c.video! : 'h264',
    audio: (['mp3', 'wav', 'aac'] as const).includes(c.audio!) ? c.audio! : 'aac',
    height: ([0, 1080, 720] as const).includes(c.height!) ? c.height! : 0,
    quality: (['high', 'medium', 'small'] as const).includes(c.quality!) ? c.quality! : 'high',
    ...(c.noAudio === true ? { noAudio: true } : {}),
  };
}

/** Checks and tidies a request from the window; returns null when it cannot be exported. */
export function cleanRequest(r: ExportRequest): ExportRequest | null {
  if (!r || typeof r.source !== 'string' || !KINDS.includes(r.kind)) return null;
  const segments = (Array.isArray(r.segments) ? r.segments : [])
    .map((s) => ({ start: finite(s?.start, 0, 1e7, 0), end: finite(s?.end, 0, 1e7, 0) }))
    .filter((s) => s.end - s.start >= 0.01)
    .slice(0, 500);
  // A reel is a Reframe export of several parts in play order.
  const reel = r.kind === 'reframe' && r.reel && Array.isArray(r.reel.speeds) ? cleanReel(r.reel, segments.length) : undefined;
  if (!segments.length || (r.kind !== 'join' && !reel && segments.length !== 1)) return null;
  // A joined video keeps its shape too (Video edit's one shape).
  const rf = (r.kind === 'reframe' || r.kind === 'join') && r.reframe ? {
    width: Math.round(finite(r.reframe.width, 16, 8192, 1080)),
    height: Math.round(finite(r.reframe.height, 16, 8192, 1920)),
    fill: (['crop', 'blur', 'color', 'black'] as const).includes(r.reframe.fill) ? r.reframe.fill : 'crop',
    color: /^#[0-9a-f]{6}$/i.test(String(r.reframe.color)) ? r.reframe.color : '#000000',
    position: finite(r.reframe.position, 0, 100, 50),
    positionY: finite(r.reframe.positionY ?? r.reframe.position, 0, 100, 50),
    zoom: finite(r.reframe.zoom, 20, 400, 100),
    keys: (Array.isArray(r.reframe.keys) ? r.reframe.keys : []).slice(0, 500)
      .map((k) => ({ t: finite(k?.t, 0, 1e7, 0), x: finite(k?.x, 0, 100, 50), y: finite(k?.y ?? k?.x, 0, 100, 50), z: finite(k?.z, 20, 400, 100) })),
    smooth: finite(r.reframe.smooth, 0, 100, 50),
    // Rotation, keyframes per property and the picture size must come through, or the reel would lose them.
    rotation: finite(r.reframe.rotation, -180, 180, 0),
    motion: cleanMotion(r.reframe.motion),
    srcW: finite(r.reframe.srcW, 0, 16384, 0) || undefined,
    srcH: finite(r.reframe.srcH, 0, 16384, 0) || undefined,
  } : undefined;
  if (r.kind === 'reframe' && !rf) return null;
  return {
    source: r.source, kind: r.kind, segments,
    name: typeof r.name === 'string' ? r.name : '',
    ...(typeof r.outDir === 'string' && r.outDir && isFolder(r.outDir) ? { outDir: r.outDir } : {}),
    save: r.save === 'exact' ? 'exact' : 'fast',
    format: (['same', 'h264', 'h265', 'mov'] as const).includes(r.format) ? r.format : 'same',
    // The Video tool's fades are up to 10 s; the Audio tool's may cover the whole file.
    fadeIn: finite(r.fadeIn, 0, r.kind === 'audioFade' ? 1e7 : 10, 0), fadeOut: finite(r.fadeOut, 0, r.kind === 'audioFade' ? 1e7 : 10, 0),
    volume: finite(r.volume, 0, 4, 1), mute: !!r.mute,
    rotate: [0, 90, 180, 270].includes(r.rotate) ? r.rotate : 0,
    reframe: rf,
    sounds: r.kind === 'audioFade' ? undefined : (Array.isArray(r.sounds) ? r.sounds : []).slice(0, 50)
      .filter((x) => x && typeof x.path === 'string' && existsSync(x.path))
      .map((x) => { const pts = cleanPts(x.pts), sp = speedFromSaved(x.speed); return { path: x.path, start: finite(x.start, 0, 1e7, 0), offset: finite(x.offset, 0, 1e7, 0), length: finite(x.length, 0, 1e7, 0), volume: finite(x.volume, 0, 4, 1), ...(pts ? { pts } : {}), ...sp, ...(sp.speed && x.keepPitch === false ? { keepPitch: false } : {}) }; })
      .filter((x) => x.length > 0.01),
    overlays: r.kind === 'audioFade' ? undefined : (Array.isArray(r.overlays) ? r.overlays : []).slice(0, 50)
      .filter((x) => x && typeof x.path === 'string' && existsSync(x.path))
      .map((x) => ({
        path: x.path, image: x.image === true, start: finite(x.start, 0, 1e7, 0), offset: finite(x.offset, 0, 1e7, 0), length: finite(x.length, 0, 1e7, 0),
        x: finite(x.x, -50, 150, 50), y: finite(x.y, -50, 150, 50), size: finite(x.size, 5, 400, 100), opacity: finite(x.opacity, 0, 1, 1),
        fadeIn: finite(x.fadeIn, 0, 10, 0), fadeOut: finite(x.fadeOut, 0, 10, 0), ...(cleanPts(x.pts) ? { pts: cleanPts(x.pts) } : {}),
      }))
      .filter((x) => x.length > 0.01 && x.opacity > 0),
    hideMain: r.kind !== 'audioFade' && r.hideMain === true,
    // The sequence: its clips, checked; its sounds came with `sounds`.
    ...(r.seq && ['trim', 'clip', 'join', 'reframe'].includes(r.kind) ? { seq: cleanSeq(r.seq) } : {}),
    reel,
    ...(r.kind === 'convert' ? { convert: cleanConvert(r.convert), sounds: [], overlays: [], hideMain: false, save: 'exact' as const } : {}),
    ...(r.kind === 'encode' ? { encode: cleanEncode(r.encode), sounds: [], overlays: [], hideMain: false, save: 'exact' as const } : {}),
    ...(r.kind === 'audioFade' ? {
      fadeInCurve: finite(r.fadeInCurve, -2, 2, 0), fadeOutCurve: finite(r.fadeOutCurve, -2, 2, 0), save: 'exact' as const, spectral: cleanEdits(r.spectral),
      cuts: mergeCuts((Array.isArray(r.cuts) ? r.cuts : []).slice(0, 5000)
        .filter((c): c is Cut => Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]) && c[0] >= 0)),
      denoise: cleanDenoise(r.denoise),
      // Only the Audio tool's own working copies may stand in for the sound.
      ...(typeof r.soundFrom === 'string' && basename(dirname(r.soundFrom)) === 'visai-audio-work' && /^work-\d+-\d+\.wav$/.test(basename(r.soundFrom)) && existsSync(r.soundFrom)
        ? { soundFrom: r.soundFrom } : {}),
    } : {}),
  };
}

export class ExportQueue {
  private jobs: Job[] = [];
  private nextId = 1;
  private running: { job: Job; abort: AbortController; done: Promise<void> } | null = null;
  private notifyTimer: NodeJS.Timeout | null = null;
  /** Rows taken out, kept for Undo: each with where it was and whether it was not finished yet. */
  private trash = new Map<number, Array<{ job: Job; index: number; active: boolean }>>();
  private nextToken = 1;

  constructor(private readonly deps: ExportQueueDeps) {}

  list(): ExportItem[] {
    return this.jobs.map((j) => ({ ...j.item }));
  }

  /** Jobs running or waiting. */
  activeCount(): number {
    return this.jobs.filter((j) => j.item.status === 'waiting' || j.item.status === 'running').length;
  }

  /** Adds jobs; each gets its final file name now, so two jobs never pick the same name. */
  async add(requests: ExportRequest[]): Promise<{ items: ExportItem[]; error?: string }> {
    const ff = await this.deps.ffmpeg();
    if (!ff.found || !ff.ffmpegPath) return { items: [], error: 'FFmpeg is not installed. Install FFmpeg to export.' };
    const added: ExportItem[] = [];
    const refused = new Set<string>();
    for (const raw of requests.slice(0, 500)) {
      const req = cleanRequest(raw);
      if (!req) continue;
      try { if (!statSync(req.source).isFile()) continue; } catch { continue; }
      const info = await this.deps.sourceInfo(req.source);
      if (!info) continue;
      // Re-check against what this FFmpeg can do: older ones turn the picture instead of writing a rotation flag,
      // and a job this FFmpeg cannot make is refused with the reason (nothing is started).
      if (req.rotate && req.save === 'fast' && ff.caps && !ff.caps.displayRotation) req.save = 'exact';
      // A sound file or Sound only needs sound; everything else needs a picture.
      const soundJob = req.kind === 'audioFade' || (req.kind === 'convert' && (!info.hasVideo || req.convert?.video === 'audio'))
        || (req.kind === 'encode' && (formatDef(req.encode!.format).kind === 'audio' || !req.encode!.exportVideo || !info.hasVideo));
      if (soundJob ? !info.hasAudio : !info.hasVideo) { refused.add(soundJob ? 'This file has no sound.' : 'This file has no picture.'); continue; }
      const why = unsupportedReason(exportNeeds(req, isExact(req, info), info.codec === 'hevc', info.hasAudio, outputExt(req, info), info.hasVideo), ff.caps);
      if (why) { refused.add(why); continue; }
      // Save to: the chosen folder for every export; it must still be there.
      // An output's own folder comes first.
      const chosen = req.outDir || this.deps.saveFolder?.();
      if (chosen && !isFolder(chosen)) { refused.add(`The Save to folder is not there any more: ${chosen}. Choose another one.`); continue; }
      const dir = chosen || dirname(req.source);
      const ext = outputExt(req, info);
      const edited = !!(req.spectral?.length || req.cuts?.length || req.denoise?.length || req.soundFrom);
      const fallback = splitExt(basename(req.source)).base + '_' + (req.kind === 'audioFade' ? (edited ? 'edit' : 'fade') : req.kind);
      const base = safeName(req.name) || safeName(fallback);
      const taken = (n: string) => existsSync(join(dir, n)) || this.reserved(join(dir, n));
      const outPath = join(dir, uniqueName(base, ext, taken));
      const id = this.nextId++;
      const item: ExportItem = {
        id, source: req.source, outPath, status: 'waiting', progress: 0, added: Date.now(),
        segments: req.segments.map((x) => ({ ...x })), format: describeOutput(req, info),
        ...(req.kind === 'encode' && req.encode ? { formatName: formatDef(req.encode.format).label, preset: req.encode.preset } : {}),
        label: `${req.kind === 'audioFade' && edited ? 'Audio edit' : ({ join: 'Join', clip: 'Clip', reframe: 'Reframe', audioFade: 'Fades', trim: 'Trim', convert: 'Export', encode: 'Export' } as const)[req.kind]} · ${basename(outPath)}`,
      };
      const partial = join(dir, `${splitExt(basename(outPath)).base}.partial-${id}${ext}`);
      this.jobs.push({ item, req, info, partial });
      added.push({ ...item });
    }
    this.notify(true);
    void this.pump();
    const reason = [...refused][0];
    return { items: added, error: reason ? (added.length ? `Some parts were not added: ${reason}` : reason) : added.length ? undefined : 'Nothing to export.' };
  }

  private reserved(path: string): boolean {
    const p = path.toLowerCase();
    return this.jobs.some((j) => (j.item.status === 'waiting' || j.item.status === 'running') && j.item.outPath.toLowerCase() === p);
  }

  cancel(id: number): void {
    const j = this.jobs.find((x) => x.item.id === id);
    if (!j) return;
    if (j.item.status === 'waiting') { j.item.status = 'cancelled'; this.notify(true); }
    else if (j.item.status === 'running' && this.running?.job === j) this.running.abort.abort();
  }

  /**
   * Takes these rows out of the queue. Waiting ones are not made; a running one is stopped first (its half-made
   * file is removed, as Stop does). Finished files on disk are never touched. Returns a token for `restore`, or 0.
   */
  async removeMany(ids: number[]): Promise<number> {
    const set = new Set(ids);
    const picked = this.jobs.map((job, index) => ({ job, index, active: job.item.status === 'waiting' || job.item.status === 'running' }))
      .filter((x) => set.has(x.job.item.id));
    if (!picked.length) return 0;
    // Waiting ones first, so stopping the running one does not start one of them next.
    for (const { job } of picked) if (job.item.status === 'waiting') job.item.status = 'cancelled';
    const r = this.running;
    if (r && set.has(r.job.item.id)) { r.abort.abort(); await r.done; }
    this.jobs = this.jobs.filter((j) => !set.has(j.item.id));
    const token = this.nextToken++;
    this.trash.set(token, picked);
    if (this.trash.size > 50) this.trash.delete(this.trash.keys().next().value!);
    this.notify(true);
    void this.pump();
    return token;
  }

  /** Undo of `removeMany`: the rows come back where they were; ones not finished then wait again (from the start). */
  restore(token: number): void {
    const back = this.trash.get(token);
    if (!back) return;
    this.trash.delete(token);
    for (const { job, index, active } of [...back].sort((a, b) => a.index - b.index)) {
      if (this.jobs.some((j) => j.item.id === job.item.id)) continue;
      if (active) Object.assign(job.item, { status: 'waiting', progress: 0, error: undefined });
      this.jobs.splice(Math.min(index, this.jobs.length), 0, job);
    }
    this.notify(true);
    void this.pump();
  }

  /** Removes finished, failed and cancelled rows from the list. */
  clearFinished(): void {
    this.jobs = this.jobs.filter((j) => j.item.status === 'waiting' || j.item.status === 'running');
    this.notify(true);
  }

  /** Stops everything (closing the app): waiting jobs are dropped, the running one is stopped and its file removed. */
  async stopAll(): Promise<void> {
    for (const j of this.jobs) if (j.item.status === 'waiting') j.item.status = 'cancelled';
    const r = this.running;
    if (r) { r.abort.abort(); await r.done; }
  }

  private async pump(): Promise<void> {
    if (this.running) return;
    const job = this.jobs.find((j) => j.item.status === 'waiting');
    if (!job) return;
    const abort = new AbortController();
    // Light mode: background work waits while an export runs.
    const ended = heavyStart();
    const done = this.runJob(job, abort.signal).finally(ended);
    this.running = { job, abort, done };
    await done;
    this.running = null;
    void this.pump();
  }

  private async runJob(job: Job, signal: AbortSignal): Promise<void> {
    const { item, req, info } = job;
    item.status = 'running';
    item.progress = 0;
    this.notify(true);
    const ff = await this.deps.ffmpeg();
    const tempDir = join(this.deps.tempRoot, `job-${item.id}-${Date.now()}`);
    let temp: string[] = [];
    try {
      if (!ff.ffmpegPath) throw new Error('FFmpeg is not installed.');
      mkdirSync(tempDir, { recursive: true });
      if (req.kind === 'audioFade' && (req.spectral?.length || req.cuts?.length || req.denoise?.length || req.soundFrom)) {
        await this.runSpectral(ff.ffmpegPath, job, signal);
        return;
      }
      const mono = await this.monoInputs(req);
      const plan = buildEditPlan({ ...req, ...(this.deps.fast?.() ? { fast: true } : {}), ...(mono.length ? { mono } : {}) }, info, job.partial, tempDir);
      temp = plan.temp;
      job.cover = plan.cover;
      for (const f of plan.files) writeFileSync(f.path, f.content, 'utf8');
      for (const d of plan.dirs ?? []) mkdirSync(d, { recursive: true });
      const total = plan.steps.reduce((a, s) => a + s.seconds, 0) || 1;
      let doneSeconds = 0;
      for (const step of plan.steps) {
        const r = await runFfmpeg(ff.ffmpegPath, step.args, step.seconds, (f) => {
          item.progress = Math.min(0.999, (doneSeconds + f * step.seconds) / total);
          this.notify(false);
        }, signal, this.deps.fast?.() ?? false);
        if (r.cancelled) { item.status = 'cancelled'; break; }
        if (!r.ok) { item.status = 'failed'; item.error = r.error; break; }
        doneSeconds += step.seconds;
      }
      // Never overwrite: if the chosen name appeared meanwhile, the next free one is taken.
      if (item.status === 'running') await this.finish(job);
    } catch (err) {
      item.status = 'failed';
      item.error = (err as Error).message;
    } finally {
      if ((item.status as string) !== 'done') await rm(job.partial, { force: true, recursive: true }).catch(() => undefined);
      for (const t of temp) await rm(t, { force: true }).catch(() => undefined);
      await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
      this.notify(true);
    }
  }

  /** The export's sound inputs that are one channel (each is put on both sides at full level when mixed). */
  private async monoInputs(req: ExportRequest): Promise<string[]> {
    const r = req.reel;
    const paths = new Set([req.source, ...(req.sounds ?? []).map((x) => x.path), ...(r?.music ?? []).map((m) => m.path),
      ...(r?.clips ?? []).flatMap((c) => (c ? [c.path] : []))]);
    const out: string[] = [];
    for (const p of paths) if ((await this.deps.audioFormat(p).catch(() => null))?.channels === 1) out.push(p);
    return out;
  }

  /** Audio tool save with spectral edits: one streaming pass (services/ffmpeg/spectral-save.ts). */
  private async runSpectral(ffmpegPath: string, job: Job, signal: AbortSignal): Promise<void> {
    const { item, req, info } = job;
    const fmt = await this.deps.audioFormat(req.source);
    if (!fmt) { item.status = 'failed'; item.error = 'The sound of this file could not be read.'; return; }
    const ext = outputExt(req, info);
    const r = await runSpectralSave(ffmpegPath, {
      source: req.source, out: job.partial, hasVideo: info.hasVideo, sampleRate: fmt.sampleRate, channels: fmt.channels,
      seconds: (req.segments[0]?.end ?? 0) + cutTotal(req.cuts ?? []), edits: req.spectral ?? [], denoise: req.denoise ?? [], soundFrom: req.soundFrom, cuts: req.cuts ?? [], fadeFilter: audioFadeFilter(req), encoder: audioEncoderFor(ext), faststart: wantsFaststart(ext),
    }, (f) => { item.progress = Math.min(0.999, f); this.notify(false); }, signal);
    if (r.cancelled) { item.status = 'cancelled'; return; }
    if (!r.ok) { item.status = 'failed'; item.error = r.error; return; }
    await this.finish(job);
  }

  /** Moves the finished temporary file to its final name (never over an existing file). */
  private async finish(job: Job): Promise<void> {
    const { item } = job;
    if (existsSync(item.outPath)) {
      const { base, ext } = splitExt(basename(item.outPath));
      item.outPath = join(dirname(item.outPath), uniqueName(base, ext, (n) => existsSync(join(dirname(item.outPath), n))));
    }
    await rename(job.partial, item.outPath);
    // Reel cover: the picture also goes next to the reel as name_cover.jpg (never over an existing file).
    if (job.cover && existsSync(job.cover)) {
      const { base } = splitExt(basename(item.outPath));
      const dir = dirname(item.outPath);
      await copyFile(job.cover, join(dir, uniqueName(`${base}_cover`, '.jpg', (n) => existsSync(join(dir, n))))).catch(() => undefined);
    }
    item.status = 'done';
    item.progress = 1;
  }

  private notify(now: boolean): void {
    if (now) {
      if (this.notifyTimer) { clearTimeout(this.notifyTimer); this.notifyTimer = null; }
      this.deps.onChange(this.list());
      return;
    }
    if (this.notifyTimer) return;
    this.notifyTimer = setTimeout(() => { this.notifyTimer = null; this.deps.onChange(this.list()); }, 250);
  }
}

/** Leftover temporary folders from an earlier run are removed at start. */
export function clearExportTemp(tempRoot: string): void {
  rmSync(tempRoot, { recursive: true, force: true });
  mkdirSync(tempRoot, { recursive: true });
}

