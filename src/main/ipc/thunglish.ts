// Thunglish caption in the main process: finds the user's Whisper Large model (or lets them pick one,
// or opens the official model page in their browser — the app itself downloads nothing), remembers it apart from Auto
// captions' model, and hears the parts. Auto captions (captions.ts) is not touched.
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { existsSync, statSync } from 'node:fs';
import { mkdir, open, readdir, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { hearThunglish } from '../../services/ffmpeg/thunglish.js';
import type { CaptionJob, CaptionSound } from '../../services/ffmpeg/captions.js';
import { inPlaces, pickJobs } from '../../core/reel/caption-slots.js';
import { IPC } from '../../shared/ipc.js';
import type { FfmpegStatus, ThunglishSetup } from '../../shared/types.js';
import { heavyStart } from '../jobs/heavy.js';
import { loadSettings, saveSettings } from '../settings.js';

/** The official page of the whisper.cpp models (the only page Thunglish caption opens, in the user's browser). */
export const MODEL_PAGE = 'https://huggingface.co/ggerganov/whisper.cpp/tree/main';

async function isModel(path: string): Promise<boolean> {
  try {
    if (!/\.bin$/i.test(path) || (await stat(path)).size < 20e6) return false;
    const f = await open(path, 'r');
    const head = Buffer.alloc(4);
    await f.read(head, 0, 4, 0);
    await f.close();
    return head.toString('latin1') === 'lmgg';
  } catch { return false; }
}

/** Is it a Large model (Tamil needs one: the smaller ones were tested and get Tamil wrong)? */
export const isLarge = (path: string) => /large/i.test(basename(path));

/** A Large model where people put them; the full Large v3 first. */
async function findLarge(ffmpegPath?: string): Promise<string | null> {
  const home = app.getPath('home');
  const dirs = ['C:\\Users\\Public\\whisper-models', join(home, 'whisper-models'), app.getPath('downloads'), app.getPath('documents'),
    app.getPath('desktop'), ...(ffmpegPath ? [dirname(ffmpegPath), join(dirname(ffmpegPath), '..', 'models')] : [])];
  const rank = (n: string) => { const i = ['large-v3-q', 'large-v3.', 'large-v3-turbo', 'large-v2', 'large'].findIndex((k) => n.includes(k)); return i < 0 ? 9 : i; };
  const found: string[] = [];
  for (const d of dirs) {
    const names = existsSync(d) ? await readdir(d).catch(() => [] as string[]) : [];
    for (const n of names) if (/^ggml-.*large.*\.bin$/i.test(n)) found.push(join(d, n));
  }
  found.sort((a, b) => rank(basename(a).toLowerCase()) - rank(basename(b).toLowerCase()));
  for (const f of found) if (await isModel(f)) return f;
  return null;
}

const sizeOf = (path: string): number | undefined => { try { return statSync(path).size; } catch { return undefined; } };

export function registerThunglish(ffmpeg: () => Promise<FfmpegStatus>): void {
  const temp = join(app.getPath('temp'), 'media-edit-thunglish');
  let running: AbortController | null = null;
  const saved = () => loadSettings().thunglish ?? {};

  ipcMain.handle(IPC.thunglishSetup, async (): Promise<ThunglishSetup> => {
    const ff = await ffmpeg(), s = saved();
    const whisper = !ff.found ? false : !ff.caps?.listsRead || ff.caps.filters.includes('whisper');
    let model = s.model && (await isModel(s.model)) ? s.model : null;
    if (!model) { model = await findLarge(ff.ffmpegPath); if (model) saveSettings({ thunglish: { ...s, model } }); }
    return { ffmpeg: ff.found, whisper, model, modelBytes: model ? sizeOf(model) : undefined, large: model ? isLarge(model) : false, words: s.words ?? 1 };
  });

  ipcMain.handle(IPC.thunglishPickModel, async (e): Promise<{ model?: string; modelBytes?: number; large?: boolean; error?: string }> => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const opts = { title: 'Choose the Whisper Large model', properties: ['openFile' as const], filters: [{ name: 'Whisper model (ggml)', extensions: ['bin'] }] };
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    const path = r.filePaths[0];
    if (r.canceled || !path) return {};
    if (!(await isModel(path))) return { error: 'This file is not a Whisper model (ggml-….bin).' };
    saveSettings({ thunglish: { ...saved(), model: path } });
    return { model: path, modelBytes: sizeOf(path), large: isLarge(path) };
  });

  ipcMain.handle(IPC.thunglishModelPage, () => shell.openExternal(MODEL_PAGE));

  ipcMain.handle(IPC.thunglishMake, async (e, raw: unknown, words: unknown) => {
    const ff = await ffmpeg(), s = saved();
    if (!ff.found || !ff.ffmpegPath) return { error: 'FFmpeg is not installed.' };
    if (!s.model || !(await isModel(s.model))) return { error: 'Choose the Whisper Large model first.' };
    if (typeof words === 'number' && words >= 1 && words <= 4) saveSettings({ thunglish: { ...s, words: Math.round(words) } });
    const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
    const soundOk = (x: unknown): x is CaptionSound => !!x && typeof (x as CaptionSound).path === 'string' && existsSync((x as CaptionSound).path)
      && fin((x as CaptionSound).from) && fin((x as CaptionSound).at) && fin((x as CaptionSound).length) && fin((x as CaptionSound).volume);
    // Each answer goes back to its own part: a part that cannot be heard gets none (audit fix, 16 Nov 2026).
    const { jobs, places, total } = pickJobs(raw, (x) => {
      const j = x as CaptionJob;
      if (!j || typeof j.file !== 'string' || !existsSync(j.file) || !fin(j.start) || !fin(j.length) || j.length <= 0.05) return null;
      const c = j.mix ? { ...j, mix: (Array.isArray(j.mix) ? j.mix : []).filter(soundOk).slice(0, 32) } : j;
      return !c.mix || c.mix.length ? c : null;
    }, 200);
    if (!jobs.length) return { words: inPlaces([], [], total, () => []) };
    await mkdir(temp, { recursive: true });
    running?.abort();
    const ctl = new AbortController();
    running = ctl;
    const ended = heavyStart();
    const r = await hearThunglish(ff.ffmpegPath, jobs, s.model, temp, (f) => { if (!e.sender.isDestroyed()) e.sender.send(IPC.thunglishProgress, f); }, ctl.signal).finally(ended);
    if (running === ctl) running = null;
    return r.words ? { ...r, words: inPlaces(r.words, places, total, () => []) } : r;
  });

  ipcMain.handle(IPC.thunglishCancel, () => { running?.abort(); running = null; });
}
