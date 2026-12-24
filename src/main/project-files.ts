// Media Edit project files on disk. Save writes a temporary file first and swaps it in
// only when complete, keeping the version before as "<name>.visai.bak". Save as and a first Save never replace a
// file that is there (a "_2" is added). Open checks the file and lists the media that are no longer where the project
// says. Unsaved changes are kept in a recovery copy in the app's own folder (offered back on opening). The recent
// list is kept in the app's settings; clearing it deletes no file.
import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { writeSafe } from './safe-json.js';
import { basename, dirname, join } from 'node:path';
import { mediaPaths, PROJECT_EXT, PROJECT_MAX_BYTES, projectName, projectText, pushRecent, readProject, type ProjectData } from '../core/edit/project-file.js';
import { uniqueName } from '../core/edit/names.js';
import { APP_NAME } from '../shared/brand.js';
import { IPC } from '../shared/ipc.js';
import { loadSettings, saveSettings } from './settings.js';

/** Developer checks only (VO_CAPTURE runs): the dialogs' answers from VO_DIALOG_FILE ({ save, locate }), no window. */
function devAnswer(kind: 'save' | 'locate'): string | null {
  const f = process.env.VO_CAPTURE ? process.env.VO_DIALOG_FILE : undefined;
  if (!f) return null;
  try { const v = (JSON.parse(readFileSync(f, 'utf8')) as Record<string, unknown>)[kind]; return typeof v === 'string' ? v : null; } catch { return null; }
}

const projectsDir = () => join(app.getPath('documents'), 'Media Edit Projects');
const recoveryDir = () => join(app.getPath('userData'), 'project-recovery');
const recoveryFile = (key: string) => join(recoveryDir(), createHash('sha1').update(key.toLowerCase()).digest('hex') + '.json');

function addRecent(path: string): void {
  saveSettings({ recentProjects: pushRecent(loadSettings().recentProjects ?? [], path) });
}

/** Writes the project safely: a temporary file, the old one kept as .bak, then the swap. */
function writeProject(path: string, d: ProjectData): void {
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, projectText(d, new Date().toISOString(), APP_NAME));
  if (existsSync(path)) copyFileSync(path, `${path}.bak`);
  renameSync(tmp, path);
}

const validData = (d: unknown): d is ProjectData => {
  const x = d as ProjectData;
  return !!x && typeof x.video === 'string' && !!x.video && !!x.marks && typeof x.marks === 'object';
};

/** A place for a new file: the one chosen, or with "_2", "_3"… when a file is there already. */
function freePath(chosen: string): string {
  const dir = dirname(chosen), name = basename(chosen), base = name.toLowerCase().endsWith(PROJECT_EXT) ? name.slice(0, -PROJECT_EXT.length) : name;
  return join(dir, uniqueName(base, PROJECT_EXT, (f) => existsSync(join(dir, f))));
}

export function registerProjects(): void {
  // Save (path: the project's own file) or, with no path or `asNew`, Save as: asks where, never replacing a file.
  ipcMain.handle(IPC.projectSave, async (e, req: { path?: unknown; asNew?: unknown; name?: unknown; data?: unknown }) => {
    if (!validData(req?.data)) return { ok: false, error: 'Nothing to save.' };
    let path = typeof req.path === 'string' && req.path && req.asNew !== true ? req.path : null;
    try {
      if (!path) {
        const start = typeof req.path === 'string' && req.path ? dirname(req.path) : projectsDir();
        mkdirSync(start, { recursive: true });
        const name = (typeof req.name === 'string' && req.name.trim() ? req.name.trim() : 'Untitled').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 120);
        const win = BrowserWindow.fromWebContents(e.sender);
        const opts = { title: 'Save project', defaultPath: join(start, name + PROJECT_EXT), filters: [{ name: 'Media Edit project', extensions: ['visai'] }] };
        const dev = devAnswer('save');
        const r = dev ? { canceled: false, filePath: dev } : win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
        if (r.canceled || !r.filePath) return { ok: false, cancelled: true };
        const chosen = r.filePath.toLowerCase().endsWith(PROJECT_EXT) ? r.filePath : r.filePath + PROJECT_EXT;
        path = freePath(chosen);
      }
      writeProject(path, req.data);
      addRecent(path);
      rmSync(recoveryFile(path), { force: true });
      return { ok: true, path };
    } catch (err) {
      return { ok: false, error: `The project could not be saved: ${(err as Error).message}` };
    }
  });

  // Open (a path, or asks for one): the project checked, the media not found listed, a newer recovery copy offered.
  ipcMain.handle(IPC.projectOpen, async (e, given: unknown) => {
    let path = typeof given === 'string' && given ? given : null;
    if (!path) {
      const win = BrowserWindow.fromWebContents(e.sender);
      const dir = projectsDir();
      const opts = { title: 'Open project', defaultPath: existsSync(dir) ? dir : app.getPath('documents'), properties: ['openFile' as const], filters: [{ name: 'Media Edit project', extensions: ['visai'] }] };
      const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
      if (r.canceled || !r.filePaths[0]) return { ok: false, cancelled: true };
      path = r.filePaths[0];
    }
    try {
      if (!existsSync(path)) return { ok: false, notFound: true, error: 'This project is not there any more: it was moved, renamed or deleted.' };
      if (statSync(path).size > PROJECT_MAX_BYTES) return { ok: false, error: 'This file is too big to be a Media Edit project.' };
      const r = readProject(readFileSync(path, 'utf8'));
      if (!r.ok) return { ok: false, error: r.error };
      addRecent(path);
      const missing = mediaPaths(r.data, app.getPath('userData')).filter((p) => !existsSync(p));
      let recovery: { data: ProjectData; saved: number } | null = null;
      try {
        const rec = JSON.parse(readFileSync(recoveryFile(path), 'utf8')) as { saved?: number; data?: unknown };
        if (validData(rec.data) && typeof rec.saved === 'number' && rec.saved > Math.max(r.saved, statSync(path).mtimeMs)) recovery = { data: rec.data, saved: rec.saved };
      } catch { /* no recovery copy */ }
      return { ok: true, path, data: r.data, missing, recovery };
    } catch (err) {
      return { ok: false, error: `The project could not be read: ${(err as Error).message}` };
    }
  });

  ipcMain.handle(IPC.projectRecent, () => (loadSettings().recentProjects ?? []).map((p) => ({ path: p, name: projectName(p), exists: existsSync(p) })));
  ipcMain.handle(IPC.projectRecentClear, () => { saveSettings({ recentProjects: [] }); });
  ipcMain.handle(IPC.projectRecentRemove, (_e, path: unknown) => {
    if (typeof path === 'string') saveSettings({ recentProjects: (loadSettings().recentProjects ?? []).filter((p) => p.toLowerCase() !== path.toLowerCase()) });
  });

  // Recovery copy of unsaved changes (key: the project's path, or "untitled").
  ipcMain.handle(IPC.projectRecoverySave, (_e, key: unknown, data: unknown) => {
    if (typeof key !== 'string' || !validData(data)) return;
    mkdirSync(recoveryDir(), { recursive: true });
    // Safely, so a crash while it is written does not spoil the copy meant for crashes.
    writeSafe(recoveryFile(key), JSON.stringify({ key, saved: Date.now(), data }));
  });
  ipcMain.handle(IPC.projectRecoveryClear, (_e, key: unknown) => { if (typeof key === 'string') rmSync(recoveryFile(key), { force: true }); });
  // An unsaved project's recovery copy: looked at once at start, so an Untitled project is not lost in a crash.
  ipcMain.handle(IPC.projectRecoveryPeek, (_e, key: unknown) => {
    if (typeof key !== 'string') return null;
    try {
      const rec = JSON.parse(readFileSync(recoveryFile(key), 'utf8')) as { saved?: number; data?: unknown };
      return validData(rec.data) && typeof rec.saved === 'number' ? { saved: rec.saved, data: rec.data } : null;
    } catch { return null; }
  });

  // Locate…: a folder chosen; each missing file looked for there by its name (and in folders inside it).
  ipcMain.handle(IPC.projectLocate, async (e, missing: unknown) => {
    const names = new Map<string, string[]>();
    for (const p of Array.isArray(missing) ? missing : []) if (typeof p === 'string') {
      const k = basename(p).toLowerCase();
      names.set(k, [...(names.get(k) ?? []), p]);
    }
    if (!names.size) return {};
    const win = BrowserWindow.fromWebContents(e.sender);
    const opts = { title: 'Where are the missing files?', properties: ['openDirectory' as const] };
    const dev = devAnswer('locate');
    const r = dev ? { canceled: false, filePaths: [dev] } : win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (r.canceled || !r.filePaths[0]) return null;
    const found: Record<string, string> = {};
    let seen = 0;
    const walk = (dir: string, depth: number): void => {
      if (depth > 4 || seen > 50_000) return;
      let list: string[] = [];
      try { list = readdirSync(dir); } catch { return; }
      for (const n of list) {
        seen++;
        const full = join(dir, n);
        let isDir = false;
        try { isDir = statSync(full).isDirectory(); } catch { continue; }
        if (isDir) walk(full, depth + 1);
        else for (const old of names.get(n.toLowerCase()) ?? []) if (!found[old]) found[old] = full;
      }
    };
    walk(r.filePaths[0], 0);
    return found;
  });
}
