// Light mode: what this PC has and the user's choice (Settings › Performance), for the window and the
// export queue; and the editing copies (made in Light mode, played instead of heavy originals by the app:// handler).
import { app, BrowserWindow, ipcMain } from 'electron';
import { cpus, totalmem } from 'node:os';
import { join } from 'node:path';
import { perfInfo, type PerfInfo } from '../../core/perf/light.js';
import { IPC } from '../../shared/ipc.js';
import { CopyQueue, type CopyQueueDeps } from '../jobs/copy-queue.js';
import { onHeavyChange } from '../jobs/heavy.js';
import { setCopyLookup } from '../protocol.js';
import { loadSettings, saveSettings } from '../settings.js';

let cached: PerfInfo | null = null;

/** Read once and kept (every video request asks); the Settings switch sets it again. */
export function currentPerf(): PerfInfo {
  cached ??= perfInfo(loadSettings().lightMode, totalmem(), cpus().length);
  return cached;
}

/**
 * `background`: other background work that also waits, in Light mode, while an export or Auto captions run (the
 * culling check).
 */
export function registerPerf(tools: Pick<CopyQueueDeps, 'ffmpeg' | 'info'>, background: Array<{ pause(on: boolean): void }> = []): CopyQueue {
  ipcMain.handle(IPC.perfGet, () => currentPerf());
  ipcMain.handle(IPC.perfSet, (_e, choice: unknown) => {
    saveSettings({ lightMode: choice === 'on' || choice === 'off' ? choice : undefined });
    cached = null;
    return currentPerf();
  });
  const copies = new CopyQueue({
    ...tools,
    root: join(app.getPath('userData'), 'editing-copies'),
    light: () => currentPerf().light,
    onChange: (s) => { for (const w of BrowserWindow.getAllWindows()) w.webContents.send(IPC.copyChanged, s); },
  });
  setCopyLookup((path) => copies.copyFor(path));
  onHeavyChange((busy) => { const hold = busy && currentPerf().light; for (const q of [copies, ...background]) q.pause(hold); });
  ipcMain.handle(IPC.copyWant, (_e, path: unknown) => (typeof path === 'string' ? copies.want(path) : null));
  ipcMain.handle(IPC.copyUsage, () => copies.usage());
  ipcMain.handle(IPC.copyClear, () => copies.clear());
  return copies;
}
