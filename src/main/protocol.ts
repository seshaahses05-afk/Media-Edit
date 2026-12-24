// The app:// scheme serves the user interface and local media files from one origin.
//   app://local/ui/...        → compiled user interface files
//   app://local/media/<path>  → a local file, with byte ranges so video seeking works
import { protocol } from 'electron';
import { createReadStream, statSync } from 'node:fs';
import { join, normalize, sep } from 'node:path';
import { Readable } from 'node:stream';
import { APP_HOST, APP_SCHEME, LIVE_PREFIX, MEDIA_PREFIX } from '../shared/ipc.js';
import { mimeOf } from '../shared/media-types.js';
import { aacPlan, swappedStream } from './aac-sound.js';
import { packPlaying } from './playback-pack.js';

const UI_PREFIX = '/ui/';
const UI_TYPES: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.map': 'application/json',
};

/** Must run before the app is ready. */
export function registerSchemes(): void {
  protocol.registerSchemesAsPrivileged([{
    scheme: APP_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true },
  }]);
}

/** Makes the live-converted stream (set once FFmpeg handling is ready; null without FFmpeg). */
/** `track`: 'all' mixed, one track (0-based), or null (all). */
type LiveSource = (path: string, start: number, audioOnly: boolean, track: number | 'all' | null) => Promise<ReadableStream<Uint8Array> | null>;
let liveSource: LiveSource | null = null;
export function setLiveSource(fn: LiveSource): void {
  liveSource = fn;
}

/** Light mode: the editing copy to play instead of a heavy original, or null (set by main/ipc/perf.ts). */
let copyLookup: (path: string) => string | null = () => null;
export function setCopyLookup(fn: (path: string) => string | null): void {
  copyLookup = fn;
}

export function handleScheme(webRoot: string): void {
  protocol.handle(APP_SCHEME, async (req) => {
    const url = new URL(req.url);
    if (url.host !== APP_HOST) return new Response('Not found', { status: 404 });
    const path = decodeURIComponent(url.pathname);
    if (path.startsWith(UI_PREFIX)) return serveUi(webRoot, path.slice(UI_PREFIX.length));
    if (path.startsWith(MEDIA_PREFIX)) {
      // `orig=1`: the original itself (its size), never a copy.
      const orig = url.searchParams.get('orig') === '1', file = path.slice(MEDIA_PREFIX.length), copy = orig ? null : copyLookup(file);
      // AAC sound through Windows' own decoder while the patent-free playback file is in; never for `orig=1`.
      const real = copy ?? file, plan = !orig && packPlaying() !== 'full' ? await aacPlan(real) : 'no-aac';
      if (typeof plan === 'object') return ranged(plan.size, req.headers.get('range'), copy ? 'video/mp4' : mimeOf(file), (a, b) => swappedStream(real, plan, a, b));
      return copy ? streamFile(copy, req.headers.get('range'), 'video/mp4') : serveFile(file, req.headers.get('range'));
    }
    if (path.startsWith(LIVE_PREFIX)) {
      const file = path.slice(LIVE_PREFIX.length);
      try { if (!statSync(file).isFile()) return new Response('Not found', { status: 404 }); } catch { return new Response('Not found', { status: 404 }); }
      const audioOnly = url.searchParams.get('a') === '1';
      // A format the window cannot play: converted live, from the small editing copy when there is one.
      const tr = url.searchParams.get('tr'), track = tr === 'all' ? 'all' : tr !== null && /^\d+$/.test(tr) ? Number(tr) : null;
      const stream = liveSource ? await liveSource(copyLookup(file) ?? file, Number(url.searchParams.get('t')) || 0, audioOnly, track) : null;
      if (!stream) return new Response('FFmpeg not found', { status: 503 });
      return new Response(stream, { status: 200, headers: { 'Content-Type': audioOnly ? 'audio/mp4' : 'video/mp4', 'Cache-Control': 'no-store' } });
    }
    return new Response('Not found', { status: 404 });
  });
}

function serveUi(webRoot: string, rel: string): Response {
  const full = normalize(join(webRoot, rel));
  if (!full.startsWith(normalize(webRoot) + sep)) return new Response('Not found', { status: 404 });
  const ext = full.slice(full.lastIndexOf('.'));
  return streamFile(full, null, UI_TYPES[ext] ?? 'application/octet-stream');
}

function serveFile(path: string, range: string | null): Response {
  return streamFile(path, range, mimeOf(path));
}

function streamFile(path: string, range: string | null, type: string): Response {
  let size: number;
  try {
    const st = statSync(path);
    if (!st.isFile()) return new Response('Not found', { status: 404 });
    size = st.size;
  } catch {
    return new Response('Not found', { status: 404 });
  }
  return ranged(size, range, type, (start, end) => toWeb(createReadStream(path, { start, end })));
}

/** The whole, or the part asked for (so video seeking works); `part` gives bytes start–end, both included. */
function ranged(size: number, range: string | null, type: string, part: (start: number, end: number) => ReadableStream): Response {
  const headers: Record<string, string> = { 'Content-Type': type, 'Accept-Ranges': 'bytes' };
  const m = range ? /bytes=(\d*)-(\d*)/.exec(range) : null;
  if (m && size > 0) {
    let start = m[1] ? Number(m[1]) : NaN;
    let end = m[2] ? Number(m[2]) : size - 1;
    if (Number.isNaN(start)) { start = Math.max(0, size - end); end = size - 1; }
    end = Math.min(end, size - 1);
    if (start > end || start >= size) {
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    }
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    headers['Content-Length'] = String(end - start + 1);
    return new Response(part(start, end), { status: 206, headers });
  }
  headers['Content-Length'] = String(size);
  return new Response(size ? part(0, size - 1) : null, { status: 200, headers });
}

function toWeb(stream: Readable): ReadableStream {
  return Readable.toWeb(stream) as unknown as ReadableStream;
}
