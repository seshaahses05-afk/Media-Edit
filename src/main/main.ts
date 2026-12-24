// App process entry point: starts the app, registers the app:// scheme and opens the window.
// The app runs once: a second start brings the open window forward.
// First of all: the installed app ignores the developer check switches.
import './dev-gate.js';
import { app, BrowserWindow, dialog, Menu } from 'electron';
import { settingsProblem } from './settings.js';
import { join } from 'node:path';
import { setupDevCapture } from './dev/capture.js';
import { carryOverData } from './carry-over.js';
import { registerIpc } from './ipc/register.js';
import { handleScheme, registerSchemes } from './protocol.js';
import { createMainWindow, preloadFile } from './windows/main-window.js';
import { showSplash } from './windows/splash-window.js';
import { packAtStart } from './playback-pack.js';

// dist/node/main/main.js → dist/node and dist/web
const nodeRoot = join(__dirname, '..');
const webRoot = join(__dirname, '..', '..', 'web');

// Developer check runs (VO_CAPTURE) keep their settings apart from the user's.
if (process.env.VO_CAPTURE) {
  app.setPath('userData', join(app.getPath('temp'), 'media-edit-dev-check'));
  // A check window hidden behind other windows stops painting, and its screenshot would show an old frame.
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
} else {
  carryOverData();
}

const first = app.requestSingleInstanceLock();
if (!first) app.quit();
else {
  registerSchemes();

  // The app started again: here, in the app already running.
  app.on('second-instance', () => {
    const w = BrowserWindow.getAllWindows().find((x) => !x.isDestroyed() && x.webContents.getURL().endsWith('/index.html'));
    if (w) { if (w.isMinimized()) w.restore(); w.focus(); } else openMain(false);
  });

  /** The main window, asking before closing while exports run. */
  const openMain = (atStart: boolean, exports?: { activeCount(): number; stopAll(): Promise<void> }): BrowserWindow => {
    // Loading screen first (not in developer check runs, which time their own captures).
    const splash = !atStart || (process.env.VO_CAPTURE && !process.env.VO_SPLASH) ? null : showSplash();
    const win = createMainWindow(preloadFile(nodeRoot), !splash);
    splash?.closeWhenReady(win);
    if (atStart) setupDevCapture(win);
    // A damaged settings file found: said once, with what was done; the damaged file is kept.
    const sp = atStart ? settingsProblem() : null;
    if (sp && !process.env.VO_CAPTURE) {
      win.once('ready-to-show', () => setTimeout(() => void dialog.showMessageBox(win, {
        type: 'warning', title: 'Settings', noLink: true,
        message: sp.kind === 'restored' ? 'Your settings file was damaged. The last good copy was used.' : 'Your settings file was damaged and no good copy was found.',
        detail: (sp.kind === 'restored' ? 'Your shortcuts and choices are as they were at the last good save. ' : 'Media Edit started with its first settings: set your choices again. ')
          + (sp.setAside ? `The damaged file was kept: ${sp.setAside}` : ''),
      }), 1500));
    }
    const queue = exports ?? mainQueue;
    let closing = false;
    win.on('close', (e) => {
      const n = queue?.activeCount() ?? 0;
      if (closing || !n) return;
      e.preventDefault();
      // Developer check runs (VO_CAPTURE) stop without asking, so they never wait on a dialog.
      const choice = process.env.VO_CAPTURE ? 0 : dialog.showMessageBoxSync(win, {
        type: 'question', buttons: ['Stop exports and close', 'Keep exporting'], defaultId: 1, cancelId: 1, noLink: true,
        title: 'Exports are running', message: 'Stop exports and close?',
        detail: `${n} export${n === 1 ? ' is' : 's are'} running or waiting. Unfinished files are removed; your originals are not touched.`,
      });
      if (choice !== 0) return;
      closing = true;
      void queue!.stopAll().finally(() => win.close());
    });
    return win;
  };
  let mainQueue: { activeCount(): number; stopAll(): Promise<void> } | undefined;

  app.whenReady().then(() => {
    // The menus (File, Edit, View, Tools, Help) are drawn inside the window, as in the design.
    Menu.setApplicationMenu(null);
    // Which playback file this run has (Playback pack), read before anything can change it.
    packAtStart();
    handleScheme(webRoot);
    const { exports, cullQueue, persons } = registerIpc(nodeRoot);
    mainQueue = exports;
    // A culling check still running stops with the app (nothing to clean up: it only reads).
    app.on('will-quit', () => { cullQueue.cancelAll(); persons.dispose(); });
    openMain(true, exports);

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) openMain(false, exports);
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
