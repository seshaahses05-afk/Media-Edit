// File system access for the Organizer: drives, folders and media files.
import { execFile } from 'node:child_process';
import { open, readdir, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { probeIsoMedia } from '../../core/media/mp4.js';
import { extOf, isIsoMedia, kindOf } from '../../shared/media-types.js';
import type { DirListing, FileEntry, FolderEntry, MediaProbe, PathInfo } from '../../shared/types.js';

/** Names hidden on every system (dot files) or always hidden on Windows. */
function alwaysHidden(name: string): boolean {
  return name.startsWith('.') || name.startsWith('$') || name === 'System Volume Information';
}

/**
 * Windows: names in `path` that have the Hidden attribute, so the app hides what Explorer hides
 * (AppData, Config.Msi, …). Uses the built-in `dir` command; no extra software.
 */
function windowsHiddenNames(path: string): Promise<Set<string>> {
  if (process.platform !== 'win32' || path.includes('"')) return Promise.resolve(new Set());
  return new Promise((resolve) => {
    execFile('cmd.exe', ['/d', '/s', '/c', `"chcp 65001 >nul & dir /a:h /b "${path}""`],
      { windowsHide: true, windowsVerbatimArguments: true, timeout: 5000, encoding: 'utf8' },
      (_err, stdout) => resolve(new Set(String(stdout ?? '').split(/\r?\n/).map((l) => l.trim().toLowerCase()).filter(Boolean))));
  });
}

async function fileEntry(folder: string, name: string): Promise<FileEntry | null> {
  const kind = kindOf(name) ?? 'other';
  const path = join(folder, name);
  try {
    const st = await stat(path);
    return {
      name, path, folder, kind, ext: extOf(name), size: st.size,
      modified: st.mtimeMs, created: st.birthtimeMs || st.ctimeMs,
    };
  } catch {
    return null;
  }
}

/** Files by path, wherever they are; the ones not found (moved, renamed, drive away) apart. */
export async function filesInfo(paths: unknown): Promise<{ files: FileEntry[]; missing: string[] }> {
  const list = (Array.isArray(paths) ? paths : []).filter((p): p is string => typeof p === 'string' && p.length > 0).slice(0, 20000);
  const files: FileEntry[] = [], missing: string[] = [];
  for (let i = 0; i < list.length; i += 64) {
    const got = await Promise.all(list.slice(i, i + 64).map((p) => fileEntry(dirname(p), basename(p))));
    got.forEach((f, k) => { if (f) files.push(f); else missing.push(list[i + k]); });
  }
  return { files, missing };
}

export async function listDir(path: string): Promise<DirListing> {
  try {
    const [dirents, winHidden] = await Promise.all([readdir(path, { withFileTypes: true }), windowsHiddenNames(path)]);
    const folders: FolderEntry[] = [];
    const names: string[] = [];
    for (const d of dirents) {
      if (alwaysHidden(d.name) || winHidden.has(d.name.toLowerCase())) continue;
      if (d.isDirectory()) folders.push({ name: d.name, path: join(path, d.name), modified: 0 });
      else if (d.isFile()) names.push(d.name);
    }
    folders.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
    await Promise.all(folders.map(async (f) => { try { f.modified = (await stat(f.path)).mtimeMs; } catch { /* no access */ } }));
    const files = (await Promise.all(names.map((n) => fileEntry(path, n)))).filter((f): f is FileEntry => f !== null);
    return { path, folders, files, truncated: false };
  } catch (err) {
    return { path, folders: [], files: [], truncated: false, error: (err as Error).message };
  }
}

/**
 * Folders that editing programs fill with their own working files: "Include subfolders" never
 * goes into them. DaVinci Resolve's render cache (.dvcc), Premiere's media cache, audio peaks, auto-saves and
 * previews. Opening such a folder directly still lists it.
 */
const CACHE_FOLDERS = new Set([
  'cacheclip', 'media cache', 'media cache files', 'peak files',
  'adobe premiere pro auto-save', 'adobe premiere pro video previews', 'adobe premiere pro audio previews',
]);

export function isCacheFolder(name: string): boolean {
  return CACHE_FOLDERS.has(name.toLowerCase());
}

/** "Include subfolders": walks down the tree until `limit` files are found (cache folders skipped). */
export async function listDirDeep(path: string, limit: number): Promise<DirListing> {
  const top = await listDir(path);
  const files = [...top.files];
  const below = (l: DirListing) => l.folders.filter((f) => !isCacheFolder(f.name)).map((f) => f.path);
  const queue = below(top);
  while (queue.length && files.length < limit) {
    const next = await listDir(queue.shift()!);
    files.push(...next.files);
    queue.push(...below(next));
  }
  return { ...top, files: files.slice(0, limit), truncated: files.length >= limit };
}

export async function probe(path: string): Promise<MediaProbe | null> {
  if (!isIsoMedia(basename(path))) return null;
  let fh;
  try {
    fh = await open(path, 'r');
    const { size } = await fh.stat();
    const handle = fh;
    return await probeIsoMedia({
      size,
      async read(offset, length) {
        const len = Math.max(0, Math.min(length, size - offset));
        const buf = Buffer.alloc(len);
        const { bytesRead } = await handle.read(buf, 0, len, offset);
        return new Uint8Array(buf.buffer, buf.byteOffset, bytesRead);
      },
    });
  } catch {
    return null;
  } finally {
    await fh?.close();
  }
}

/** For a typed or pasted location: does it exist, and is it a folder or a file? */
export async function pathInfo(raw: string): Promise<PathInfo> {
  // Explorer's "Copy as path" wraps the path in quotes; people also paste trailing spaces.
  let path = raw.trim().replace(/^"(.*)"$/, '$1').trim();
  path = path.replace(/%([^%]+)%/g, (m, v: string) => process.env[v] ?? m);
  if (/^[A-Za-z]:$/.test(path)) path += '\\';
  try {
    const st = await stat(path);
    return { path, exists: true, isDir: st.isDirectory(), folder: st.isDirectory() ? path : dirname(path) };
  } catch {
    return { path, exists: false, isDir: false, folder: path };
  }
}
