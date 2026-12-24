// Saved thumbnails: each thumbnail kept once as a small JPEG in the app's own folder
// (thumbs/), named from the file's path, size and date, so a folder opened before shows at once — after a restart
// too. Windows' own thumbnail (the one File Explorer shows, made by Windows) is used first unless it is too dark or an
// icon. At most 200 MB; the least recently shown go first. Only thumbnails are written — never next to the footage.
import { app, ipcMain, nativeImage } from 'electron';
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { IPC, type ThumbHit } from '../shared/ipc.js';
import { thumbKey, thumbsToDrop, unusableThumb } from '../core/media/thumb-rules.js';

const SIZE = 360;
const MAX_BYTES = 2_000_000;
const dir = () => join(app.getPath('userData'), 'thumbs');
const sha1 = (s: string) => createHash('sha1').update(s).digest('hex');

/** key → the file's name (key_WxH.jpg), read from the folder once. */
let index: Map<string, string> | null = null;
function files(): Map<string, string> {
  if (index) return index;
  index = new Map();
  try { for (const n of readdirSync(dir())) { const m = /^([0-9a-f]{32})_\d+x\d+\.jpg$/.exec(n); if (m) index.set(m[1], n); } } catch { /* none yet */ }
  return index;
}

function hitOf(name: string): ThumbHit {
  const m = /_(\d+)x(\d+)\.jpg$/.exec(name)!;
  return { file: join(dir(), name), width: Number(m[1]), height: Number(m[2]) };
}

const valid = (path: unknown, size: unknown, modified: unknown): path is string =>
  typeof path === 'string' && !!path && typeof size === 'number' && typeof modified === 'number';

function get(path: string, size: number, modified: number): ThumbHit | null {
  const name = files().get(thumbKey(path, size, modified, sha1));
  if (!name) return null;
  const hit = hitOf(name);
  // When it was last shown decides which go first when the folder is full.
  try { const now = new Date(); utimesSync(hit.file, now, now); } catch { files().delete(name.slice(0, 32)); return null; }
  return hit;
}

function save(path: string, size: number, modified: number, jpeg: Uint8Array, width: number, height: number): ThumbHit | null {
  if (!jpeg.length || jpeg.length > MAX_BYTES || !(width > 0) || !(height > 0)) return null;
  const key = thumbKey(path, size, modified, sha1), name = `${key}_${Math.round(width)}x${Math.round(height)}.jpg`;
  mkdirSync(dir(), { recursive: true });
  writeFileSync(join(dir(), name), jpeg);
  const old = files().get(key);
  if (old && old !== name) rmSync(join(dir(), old), { force: true });
  files().set(key, name);
  trimSoon();
  return hitOf(name);
}

let trimTimer: ReturnType<typeof setTimeout> | null = null;
function trimSoon(): void {
  if (trimTimer) return;
  trimTimer = setTimeout(() => {
    trimTimer = null;
    const list = [...files().values()].flatMap((n) => { try { const st = statSync(join(dir(), n)); return [{ file: n, bytes: st.size, used: st.mtimeMs }]; } catch { return []; } });
    for (const t of thumbsToDrop(list)) { rmSync(join(dir(), t.file), { force: true }); files().delete(t.file.slice(0, 32)); }
  }, 10_000);
}

/** Windows' own thumbnail for the file (File Explorer's), saved — or null when there is none, or it is too dark. */
async function fromWindows(path: string, size: number, modified: number): Promise<ThumbHit | null> {
  if (process.platform !== 'win32' && process.platform !== 'darwin') return null;
  try {
    const img = await nativeImage.createThumbnailFromPath(path, { width: SIZE, height: SIZE });
    if (img.isEmpty() || unusableThumb(img.toBitmap())) return null;
    const { width, height } = img.getSize();
    return save(path, size, modified, img.toJPEG(80), width, height);
  } catch {
    return null;
  }
}

export function registerThumbs(): void {
  ipcMain.handle(IPC.thumbGet, (_e, path: unknown, size: unknown, modified: unknown) => (valid(path, size, modified) ? get(path, size as number, modified as number) : null));
  ipcMain.handle(IPC.thumbWindows, (_e, path: unknown, size: unknown, modified: unknown) => (valid(path, size, modified) ? fromWindows(path, size as number, modified as number) : null));
  ipcMain.handle(IPC.thumbSave, (_e, path: unknown, size: unknown, modified: unknown, jpeg: unknown, width: unknown, height: unknown) =>
    (valid(path, size, modified) && jpeg instanceof ArrayBuffer ? save(path, size as number, modified as number, new Uint8Array(jpeg), Number(width), Number(height)) : null));
  ipcMain.handle(IPC.thumbUsage, () => {
    let bytes = 0;
    for (const n of files().values()) { try { bytes += statSync(join(dir(), n)).size; } catch { /* gone */ } }
    return { files: files().size, bytes };
  });
  ipcMain.handle(IPC.thumbClear, () => { rmSync(dir(), { recursive: true, force: true }); index = new Map(); });
}
