// Developer check only (never used by normal users): when VO_CAPTURE=<file.png> is set,
// the app optionally runs VO_EVAL / VO_EVAL_FILE (JavaScript) in the main window, saves a
// screenshot, prints the window's console warnings/errors, and quits. VO_SIZE=WxH sets the window size.
import { app, type BrowserWindow } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function logConsole(win: BrowserWindow, tag: string): void {
  win.webContents.on('render-process-gone', (_e, d) => console.log(`[${tag} crash] ${d.reason} (exit ${d.exitCode})`));
  // VO_SHOTS_DIR: the check script logs "[shot] name" to have the window saved as name.png there (page-by-page checks).
  const shots = process.env.VO_SHOTS_DIR;
  win.webContents.on('console-message', (e) => {
    if (e.level === 'warning' || e.level === 'error') console.log(`[${tag} ${e.level}] ${e.message} (${e.sourceId}:${e.lineNumber})`);
    const m = shots ? /^\[shot\] ([\w-]{1,60})$/.exec(e.message) : null;
    if (m && shots) void win.webContents.capturePage().then((img) => writeFileSync(`${shots}/${m[1]}.png`, img.toPNG()));
  });
}

async function runAndCapture(win: BrowserWindow, tag: string, script: string | undefined, out: string): Promise<void> {
  await wait(Number(process.env.VO_WAIT ?? 2500));
  if (script) {
    try {
      console.log(`[${tag} eval]`, JSON.stringify(await win.webContents.executeJavaScript(script, true)));
    } catch (err) {
      console.log(`[${tag} eval error]`, (err as Error).message);
    }
    await wait(Number(process.env.VO_WAIT_AFTER ?? 1500));
  }
  writeFileSync(out, (await win.webContents.capturePage()).toPNG());
  console.log(`[${tag} capture] saved`, out);
}

function readScript(fileVar: string, inlineVar?: string): string | undefined {
  const f = process.env[fileVar];
  return f ? readFileSync(f, 'utf8') : inlineVar ? process.env[inlineVar] : undefined;
}

export function setupDevCapture(win: BrowserWindow): void {
  const out = process.env.VO_CAPTURE;
  if (!out) return;
  logConsole(win, 'main');
  // VO_SIZE=1024x700 checks the layout at a given window size.
  const size = /^(\d+)x(\d+)$/.exec(process.env.VO_SIZE ?? '');
  win.webContents.once('did-finish-load', async () => {
    if (size) { win.unmaximize(); win.setContentSize(Number(size[1]), Number(size[2])); }
    await runAndCapture(win, 'main', readScript('VO_EVAL_FILE', 'VO_EVAL'), out);
    app.quit();
  });
  // Safety net so a check never hangs.
  setTimeout(() => app.quit(), 120000);
}
