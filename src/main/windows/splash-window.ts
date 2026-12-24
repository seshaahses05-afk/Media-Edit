// Loading screen shown while the app starts: logo, name, a loading bar and the
// © line. It closes when the main window is ready — never sooner than MIN_MS, so it can be read.
import { appIcon } from './app-icon.js';
import { BrowserWindow } from 'electron';
import { writeFileSync } from 'node:fs';
import { APP_NAME } from '../../shared/brand.js';
import { APP_HOST, APP_SCHEME } from '../../shared/ipc.js';

const MIN_MS = 1500;

export function showSplash(): { closeWhenReady(main: BrowserWindow): void } {
  const shownAt = Date.now();
  const splash = new BrowserWindow({
    width: 520,
    height: 320,
    frame: false,
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    center: true,
    show: false,
    backgroundColor: '#0F1113',
    title: APP_NAME,
    // The app's plain icon.
    icon: appIcon(),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  splash.webContents.on('will-navigate', (e) => e.preventDefault());
  splash.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  splash.once('ready-to-show', () => {
    splash.show();
    // Developer check runs only: VO_SPLASH_CAPTURE=<file.png> saves a picture of the loading screen.
    const out = process.env.VO_CAPTURE ? process.env.VO_SPLASH_CAPTURE : undefined;
    if (out) setTimeout(() => { if (!splash.isDestroyed()) void splash.webContents.capturePage().then((img) => writeFileSync(out, img.toPNG())); }, 700);
  });
  void splash.loadURL(`${APP_SCHEME}://${APP_HOST}/ui/renderer/splash.html`);

  return {
    closeWhenReady(main: BrowserWindow): void {
      main.once('ready-to-show', () => {
        setTimeout(() => {
          main.show();
          if (!splash.isDestroyed()) splash.close();
        }, Math.max(0, MIN_MS - (Date.now() - shownAt)));
      });
      // If the main window never gets ready (an error), do not leave the loading screen up forever.
      main.once('closed', () => { if (!splash.isDestroyed()) splash.close(); });
    },
  };
}
