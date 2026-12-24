// The app's main window.
import { appIcon } from './app-icon.js';
import { textBoxMenu } from './text-menu.js';
import { titleBar } from './title-bar.js';
import { guardCrashes } from './crash-guard.js';
import { BrowserWindow } from 'electron';
import { join } from 'node:path';
import { APP_NAME } from '../../shared/brand.js';
import { APP_HOST, APP_SCHEME } from '../../shared/ipc.js';
import { fitToScreen } from './fit-screen.js';

/** With `autoShow: false` the caller shows the window (after the loading screen). */
export function createMainWindow(preloadPath: string, autoShow = true): BrowserWindow {
  const win = new BrowserWindow({
    ...fitToScreen({ width: 1440, height: 900, minWidth: 960, minHeight: 600 }),
    backgroundColor: '#121417',
    title: APP_NAME,
    // The app's icon, the M logo.
    icon: appIcon(),
    // One title bar: the app's top row, with Windows' buttons at its right.
    ...titleBar(),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      // The preload imports the shared IPC table, which needs require().
      sandbox: false,
      // No spell-check: it downloads dictionaries from the internet, and the app makes no online calls.
      spellcheck: false,
      // Developer check runs only (see dev/capture.ts).
      additionalArguments: process.env.VO_CAPTURE ? ['--vo-dev'] : [],
    },
  });
  if (autoShow) win.once('ready-to-show', () => win.show());

  // The app makes no online calls: block navigation away and new windows.
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(`${APP_SCHEME}://${APP_HOST}/`)) e.preventDefault();
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // Cut, Copy, Paste… on right-click in any text box.
  textBoxMenu(win);

  win.loadURL(`${APP_SCHEME}://${APP_HOST}/ui/renderer/index.html`);
  guardCrashes(win, 'main window');
  return win;
}

export function preloadFile(nodeRoot: string): string {
  return join(nodeRoot, 'main', 'preload.js');
}
