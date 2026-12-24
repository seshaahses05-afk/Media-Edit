// One title bar (chose): Windows' own title bar is taken away and the app's top row is the title bar — the
// logo, the menus and the name — with Windows' minimise / maximise / close drawn at the right in the app's colours
// (Window Controls Overlay). Dragging the row moves the window; double-click maximises; Windows' snap layouts stay.
import { BrowserWindow, ipcMain, type BrowserWindowConstructorOptions } from 'electron';
import { IPC } from '../../shared/ipc.js';

/** The top rows' colour (theme.css --bg-deep) and the buttons' (--text-2); their height = the top row's. */
const BAR = { color: '#0F1113', symbolColor: '#C3C8CE', height: 40 };

export function titleBar(): Pick<BrowserWindowConstructorOptions, 'titleBarStyle' | 'titleBarOverlay'> {
  return process.platform === 'win32' ? { titleBarStyle: 'hidden', titleBarOverlay: { ...BAR } } : {};
}

/** The buttons as tall as the screen's own top row (Folders 40 px, Video edit 46, Multicam 60 …), so they line up. */
export function registerTitleBar(): void {
  ipcMain.on(IPC.titleBarHeight, (e, height: unknown) => {
    if (process.platform !== 'win32' || typeof height !== 'number' || !Number.isFinite(height)) return;
    const win = BrowserWindow.fromWebContents(e.sender);
    try { win?.setTitleBarOverlay({ ...BAR, height: Math.max(32, Math.min(80, Math.round(height))) }); } catch { /* a window without the overlay */ }
  });
}
