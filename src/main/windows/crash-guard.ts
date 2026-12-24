// A window whose page stops working (QA, 5 Nov 2026: a camera that could not play once took Multicam's page down,
// leaving a blank window) is reloaded by itself, at most twice a minute so a page that keeps failing cannot loop; each
// time a line is added to crash.log in the app's own folder. The user's work is saved as it is made, so a reload
// keeps it.
import { app, type BrowserWindow } from 'electron';
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const WINDOW_MS = 60_000;
const MAX_RELOADS = 2;

export function guardCrashes(win: BrowserWindow, name: string): void {
  const reloads: number[] = [];
  win.webContents.on('render-process-gone', (_e, d) => {
    if (d.reason === 'clean-exit' || win.isDestroyed()) return;
    try {
      mkdirSync(app.getPath('userData'), { recursive: true });
      appendFileSync(join(app.getPath('userData'), 'crash.log'), `${new Date().toISOString()} ${name}: ${d.reason} (exit ${d.exitCode})\n`);
    } catch { /* the log is a help, not a must */ }
    const now = Date.now();
    while (reloads.length && now - reloads[0] > WINDOW_MS) reloads.shift();
    if (reloads.length >= MAX_RELOADS) return;
    reloads.push(now);
    win.webContents.reload();
  });
}
