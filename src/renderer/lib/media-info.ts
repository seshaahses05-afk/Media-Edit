// Thumbnails and technical details for files, made in the background and cached.
// Thumbnails come from the built-in display engine (no FFmpeg). Details come from
// our own MP4/MOV header reader plus what the display engine reports.
// Low-end PCs: a video's thumbnail is first the one saved before, then Windows' own
// (File Explorer's), and only then made here — and what is made here is compressed off the drawing thread (toBlob) and
// saved, so it is never made again. The details (length, size) come first, so a tile shows them at once. Thumbnails
// made here go one or two at a time on a weak PC, and wait while a video plays.
import { canPreviewNatively } from '../../shared/media-types.js';
import type { FileEntry, MediaProbe } from '../../shared/types.js';
import { api } from '../api.js';

export interface MediaInfo extends MediaProbe {
  thumb?: string;
  /** The details are here; the thumbnail is still being made. */
  pending?: boolean;
  /** Display width / height after rotation, when known. */
  aspect?: number;
  failed?: boolean;
}

const THUMB_W = 360;
/** Reading details and saved / Windows thumbnails: light work, a few at a time. */
const PARALLEL = 4;
/** Making a thumbnail here (decoding the video): by the PC — 1 on 4 threads or fewer, 2 on 8 or fewer, else 3. */
const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
const MAKING = cores <= 4 ? 1 : cores <= 8 ? 2 : 3;
const TIMEOUT_MS = 10000;

const cache = new Map<string, MediaInfo>();
const waiting = new Map<string, Array<(i: MediaInfo) => void>>();
const queue: FileEntry[] = [];
let running = 0;
/** Thumbnails to make here (none saved, none from Windows), with the details already given. */
const making: Array<{ f: FileEntry; info: MediaInfo }> = [];
let makingNow = 0;
const changeListeners = new Set<() => void>();

export function cachedInfo(path: string): MediaInfo | undefined {
  return cache.get(path);
}

export function onInfoChange(fn: () => void): void {
  changeListeners.add(fn);
}

/** A file the app changed (its rotation flag): its thumbnail and details are made again when next asked. */
export function forgetInfo(path: string): void {
  for (const k of [...cache.keys()]) if (k.toLowerCase() === path.toLowerCase()) cache.delete(k);
  for (const fn of changeListeners) fn();
}

/** Asks for a file's thumbnail and details. Calls back at once if cached. */
export function requestInfo(f: FileEntry, cb: (i: MediaInfo) => void): void {
  if (f.kind === 'folder' || f.kind === 'other') return;
  const hit = cache.get(f.path);
  if (hit && !hit.pending) { cb(hit); return; }
  // The details are here already; the thumbnail is on its way (the callback hears again then).
  if (hit) cb(hit);
  const list = waiting.get(f.path);
  if (list) { list.push(cb); return; }
  waiting.set(f.path, [cb]);
  queue.push(f);
  pump();
}

/** Drops queued work for files that are no longer on screen. */
export function cancelPending(keep: (path: string) => boolean): void {
  for (let i = queue.length - 1; i >= 0; i--) {
    if (!keep(queue[i].path)) { waiting.delete(queue[i].path); queue.splice(i, 1); }
  }
  for (let i = making.length - 1; i >= 0; i--) {
    const p = making[i].f.path;
    if (!keep(p)) { waiting.delete(p); cache.delete(p); making.splice(i, 1); }
  }
}

function finish(f: FileEntry, info: MediaInfo): void {
  cache.set(f.path, info);
  for (const cb of waiting.get(f.path) ?? []) cb(info);
  if (!info.pending) waiting.delete(f.path);
  for (const fn of changeListeners) fn();
}

function pump(): void {
  while (running < PARALLEL && queue.length) {
    const f = queue.shift()!;
    running++;
    details(f).then((info) => {
      if (info.pending) making.push({ f, info });
      finish(f, info);
      pumpMaking();
    }).finally(() => { running--; pump(); });
  }
}

/** A video plays (not a tile's hover picture): thumbnails made here wait, so it plays smoothly. */
function somethingPlays(): boolean {
  for (const v of document.querySelectorAll('video')) if (!v.paused && !v.closest('.tile, .list-row')) return true;
  return false;
}

function pumpMaking(): void {
  if (!making.length || makingNow >= MAKING) return;
  if (somethingPlays()) { setTimeout(pumpMaking, 700); return; }
  const { f, info } = making.shift()!;
  makingNow++;
  make(f, info).then((done) => finish(f, done)).finally(() => { makingNow--; pumpMaking(); });
}

/** The details, and the thumbnail when one is saved or Windows has one; `pending` when it must be made here. */
async function details(f: FileEntry): Promise<MediaInfo> {
  // A file the quick reader can't time (MKV, MTS, …; audit 22 Nov 2026): the user's FFmpeg reads it.
  let probe = (f.kind !== 'image' ? await api.probe(f.path).catch(() => null) : null) ?? {};
  if (f.kind !== 'image' && !probe.durationSec) probe = (await api.probeFull(f.path).catch(() => null)) ?? probe;
  const info: MediaInfo = { ...probe };
  if (f.kind === 'video') {
    const hit = await api.thumbGet(f.path, f.size, f.modified).catch(() => null) ?? await api.thumbWindows(f.path, f.size, f.modified).catch(() => null);
    if (hit) return { ...info, thumb: api.mediaUrl(hit.file), aspect: hit.width / hit.height };
  }
  if (!canPreviewNatively(f.name)) return info;
  return f.kind === 'audio' ? make(f, info) : { ...info, pending: true };
}

/** The thumbnail made here (decoded by the display engine), saved for next time. */
async function make(f: FileEntry, base: MediaInfo): Promise<MediaInfo> {
  const info: MediaInfo = { ...base, pending: false };
  const url = api.mediaUrl(f.path);
  try {
    if (f.kind === 'image') { Object.assign(info, await imageThumb(url)); if (info.thumb) thumbBlobs.delete(info.thumb); }
    else if (f.kind === 'video') {
      Object.assign(info, await videoThumb(url, base));
      const made = info.thumb ? thumbBlobs.get(info.thumb) : undefined;
      if (made && info.thumb) {
        const blobUrl = info.thumb;
        thumbBlobs.delete(blobUrl);
        const hit = await api.thumbSave(f.path, f.size, f.modified, await made.blob.arrayBuffer(), made.w, made.h).catch(() => null);
        if (hit) { URL.revokeObjectURL(blobUrl); info.thumb = api.mediaUrl(hit.file); }
      }
    } else Object.assign(info, await audioDetails(url));
  } catch {
    info.failed = true;
  }
  return info;
}

/** Thumbnails made here, until saved: the picture and its size. */
const thumbBlobs = new Map<string, { blob: Blob; w: number; h: number }>();

/** Draws the picture small and compresses it off the drawing thread (toDataURL here froze the window). */
async function draw(source: CanvasImageSource, w: number, h: number): Promise<string> {
  const scale = Math.min(1, THUMB_W / w);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * scale));
  c.height = Math.max(1, Math.round(h * scale));
  c.getContext('2d')!.drawImage(source, 0, 0, c.width, c.height);
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.8));
  if (!blob) throw new Error('thumbnail');
  const u = URL.createObjectURL(blob);
  thumbBlobs.set(u, { blob, w: c.width, h: c.height });
  return u;
}

function withTimeout<T>(p: Promise<T>): Promise<T> {
  return Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout')), TIMEOUT_MS))]);
}

function imageThumb(url: string): Promise<MediaInfo> {
  return withTimeout(new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => void draw(img, img.naturalWidth, img.naturalHeight).then((thumb) => resolve({
      width: img.naturalWidth, height: img.naturalHeight, aspect: img.naturalWidth / img.naturalHeight, thumb,
    }), reject);
    img.onerror = () => reject(new Error('image'));
    img.src = url;
  }));
}

function videoThumb(url: string, probe: MediaProbe): Promise<MediaInfo> {
  const v = document.createElement('video');
  v.muted = true;
  v.preload = 'auto';
  return withTimeout(new Promise<MediaInfo>((resolve, reject) => {
    v.onloadedmetadata = () => {
      const d = Number.isFinite(v.duration) ? v.duration : probe.durationSec ?? 0;
      v.currentTime = Math.min(1, d * 0.1);
    };
    v.onseeked = () => {
      const w = v.videoWidth, hgt = v.videoHeight;
      if (!w || !hgt) { reject(new Error('no picture')); return; }
      void draw(v, w, hgt).then((thumb) => resolve({
        durationSec: Number.isFinite(v.duration) ? v.duration : probe.durationSec,
        width: probe.width ?? w, height: probe.height ?? hgt,
        aspect: w / hgt, thumb,
      }), reject);
    };
    v.onerror = () => reject(new Error('video'));
    v.src = url;
  })).finally(() => { v.removeAttribute('src'); v.load(); });
}

function audioDetails(url: string): Promise<MediaInfo> {
  const a = document.createElement('audio');
  a.preload = 'metadata';
  return withTimeout(new Promise<MediaInfo>((resolve, reject) => {
    a.onloadedmetadata = () => resolve({ durationSec: a.duration, hasAudio: true });
    a.onerror = () => reject(new Error('audio'));
    a.src = url;
  })).finally(() => { a.removeAttribute('src'); a.load(); });
}
