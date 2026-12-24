// The media gallery's File Explorer options: Open with, Copy (the files), Properties
// and Show more options (File Explorer's own menu without the commands that change, move or remove files). Windows does
// them through VisaiShell.exe, a small program of the app's own beside Media Edit.exe (scripts/shell-helper). Only
// files that are there are passed, each as its own argument (never through a command line); nothing else is passed.
import { app, ipcMain, screen } from 'electron';
import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, extname, isAbsolute, join } from 'node:path';
import { IPC } from '../shared/ipc.js';

const MAX_FILES = 500;
const helper = (): string | null => {
  if (process.platform !== 'win32') return null;
  const p = app.isPackaged ? join(dirname(process.execPath), 'VisaiShell.exe') : join(app.getAppPath(), 'build', 'shell-helper', 'VisaiShell.exe');
  return existsSync(p) ? p : null;
};

/** The paths asked about, when every one is a full path to something that is there (else none). */
function files(raw: unknown): string[] {
  if (!Array.isArray(raw) || !raw.length || raw.length > MAX_FILES) return [];
  const list = raw.filter((p): p is string => typeof p === 'string' && p.length < 32_000 && isAbsolute(p) && !p.startsWith('-') && existsSync(p));
  return list.length === raw.length ? list : [];
}

/** Runs a command that keeps its own windows (Properties, Windows' menu): the app does not wait for it. */
function start(args: string[]): boolean {
  const exe = helper();
  if (!exe) return false;
  spawn(exe, args, { detached: true, stdio: 'ignore', windowsHide: false }).unref();
  return true;
}

/** The apps Windows offers for a file type, asked once per type. */
const appsByType = new Map<string, Array<{ i: number; name: string }>>();

export function registerShellOptions(): void {
  ipcMain.handle(IPC.shellOpenWithList, (_e, path: unknown): Promise<Array<{ i: number; name: string }>> => {
    const [f] = files([path]), exe = helper();
    if (!f || !exe) return Promise.resolve([]);
    const type = extname(f).toLowerCase();
    const known = appsByType.get(type);
    if (known) return Promise.resolve(known);
    return new Promise((resolve) => {
      execFile(exe, ['assoc', f], { timeout: 8000, windowsHide: true }, (err, out) => {
        let list: Array<{ i: number; name: string }> = [];
        try {
          const raw = JSON.parse(String(out)) as unknown;
          if (!err && Array.isArray(raw)) list = raw.filter((x): x is { i: number; name: string } => Number.isInteger((x as { i: unknown }).i) && typeof (x as { name: unknown }).name === 'string').slice(0, 30).map((x) => ({ i: x.i, name: x.name.slice(0, 80) }));
        } catch { /* none */ }
        if (list.length) appsByType.set(type, list);
        resolve(list);
      });
    });
  });
  ipcMain.handle(IPC.shellOpenWith, (_e, index: unknown, paths: unknown) => {
    const list = files(paths);
    return Number.isInteger(index) && (index as number) >= 0 && (index as number) < 30 && list.length ? start(['openwith', String(index), ...list]) : false;
  });
  // Windows' own "How do you want to open this file?" (one file).
  ipcMain.handle(IPC.shellChooseApp, (_e, path: unknown) => {
    const [f] = files([path]);
    if (!f || process.platform !== 'win32') return false;
    spawn(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'rundll32.exe'), ['shell32.dll,OpenAs_RunDLL', f], { detached: true, stdio: 'ignore' }).unref();
    return true;
  });
  ipcMain.handle(IPC.shellCopyFiles, (_e, paths: unknown): Promise<boolean> => {
    const list = files(paths), exe = helper();
    if (!list.length || !exe) return Promise.resolve(false);
    return new Promise((resolve) => execFile(exe, ['copy', ...list], { timeout: 15000, windowsHide: true }, (err) => resolve(!err)));
  });
  ipcMain.handle(IPC.shellProperties, (_e, paths: unknown) => { const list = files(paths); return list.length ? start(['props', ...list]) : false; });
  // File Explorer's menu at the mouse (in the screen's own pixels); `more`: Shift's extra items.
  ipcMain.handle(IPC.shellMenu, (_e, paths: unknown, more: unknown) => {
    const list = files(paths);
    if (!list.length) return false;
    const at = screen.dipToScreenPoint(screen.getCursorScreenPoint());
    return start(['menu', String(Math.round(at.x)), String(Math.round(at.y)), more === true ? '1' : '0', ...list]);
  });
}
