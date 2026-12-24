// Auto captions in the main process: finds the user's Whisper model file (or lets
// them pick one), remembers it with the language choice, and runs FFmpeg's whisper filter part by part. The app
// never downloads anything.
import { heavyStart } from '../jobs/heavy.js';
import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { existsSync, statSync } from 'node:fs';
import { mkdir, open, readdir, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { transcribe, type CaptionJob, type CaptionSound } from '../../services/ffmpeg/captions.js';
import { inPlaces, pickJobs } from '../../core/reel/caption-slots.js';
import { IPC } from '../../shared/ipc.js';
import type { CaptionSetup, FfmpegStatus } from '../../shared/types.js';
import { loadSettings, saveSettings } from '../settings.js';

/** A real whisper.cpp model: a .bin file of some size that starts with the GGML mark. */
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

/** Where people usually put a downloaded model; the one Help recommends (Small) first. */
export async function findModel(ffmpegPath?: string): Promise<string | null> {
  const home = app.getPath('home');
  const dirs = ['C:\\Users\\Public\\whisper-models', join(home, 'whisper-models'), app.getPath('downloads'), app.getPath('documents'),
    app.getPath('desktop'), ...(ffmpegPath ? [dirname(ffmpegPath), join(dirname(ffmpegPath), '..', 'models')] : [])];
  const rank = (n: string) => { const i = ['small', 'large-v3-turbo', 'medium', 'base', 'large', 'tiny'].findIndex((k) => n.includes(k)); return i < 0 ? 9 : i; };
  const found: string[] = [];
  for (const d of dirs) {
    const names = existsSync(d) ? await readdir(d).catch(() => [] as string[]) : [];
    for (const n of names) if (/^ggml-.*\.bin$/i.test(n)) found.push(join(d, n));
  }
  found.sort((a, b) => rank(basename(a).toLowerCase()) - rank(basename(b).toLowerCase()));
  for (const f of found) if (await isModel(f)) return f;
  return null;
}

const sizeOf = (path: string): number | undefined => { try { return statSync(path).size; } catch { return undefined; } };

export function registerCaptions(ffmpeg: () => Promise<FfmpegStatus>): void {
  const temp = join(app.getPath('temp'), 'media-edit-captions');
  let running: AbortController | null = null;
  const saved = () => loadSettings().captions ?? {};

  ipcMain.handle(IPC.captionsSetup, async (): Promise<CaptionSetup> => {
    const ff = await ffmpeg(), s = saved();
    // An FFmpeg whose filter list could not be read is not blocked.
    const whisper = !ff.found ? false : !ff.caps?.listsRead || ff.caps.filters.includes('whisper');
    let model = s.model && (await isModel(s.model)) ? s.model : null;
    if (!model) { model = await findModel(ff.ffmpegPath); if (model) saveSettings({ captions: { ...s, model } }); }
    return { ffmpeg: ff.found, whisper, model, modelBytes: model ? sizeOf(model) : undefined, language: s.language ?? 'auto', translate: s.translate === true };
  });

  ipcMain.handle(IPC.captionsPickModel, async (e): Promise<{ model?: string; modelBytes?: number; error?: string }> => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const opts = { title: 'Choose a Whisper model', properties: ['openFile' as const], filters: [{ name: 'Whisper model (ggml)', extensions: ['bin'] }] };
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    const path = r.filePaths[0];
    if (r.canceled || !path) return {};
    if (!(await isModel(path))) return { error: 'This file is not a Whisper model (ggml-….bin).' };
    saveSettings({ captions: { ...saved(), model: path } });
    return { model: path, modelBytes: sizeOf(path) };
  });

  ipcMain.handle(IPC.captionsMake, async (e, raw: unknown, language: unknown, translate: unknown) => {
    const ff = await ffmpeg(), s = saved();
    if (!ff.found || !ff.ffmpegPath) return { error: 'FFmpeg is not installed.' };
    if (!s.model || !(await isModel(s.model))) return { error: 'Choose a Whisper model first.' };
    const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
    const soundOk = (s: unknown): s is CaptionSound => !!s && typeof (s as CaptionSound).path === 'string' && existsSync((s as CaptionSound).path)
      && fin((s as CaptionSound).from) && fin((s as CaptionSound).at) && fin((s as CaptionSound).length) && fin((s as CaptionSound).volume);
    // Each answer goes back to its own part: a part that cannot be heard gets none (audit fix, 16 Nov 2026).
    const { jobs, places, total } = pickJobs(raw, (x) => {
      const j = x as CaptionJob;
      if (!j || typeof j.file !== 'string' || !existsSync(j.file) || !fin(j.start) || !fin(j.length) || j.length <= 0.05) return null;
      const c = j.mix ? { ...j, mix: (Array.isArray(j.mix) ? j.mix : []).filter(soundOk).slice(0, 32) } : j;
      return !c.mix || c.mix.length ? c : null;
    }, 200);
    if (!jobs.length) return { srt: inPlaces([], [], total, () => '') };
    const lang = typeof language === 'string' ? language : 'auto', tr = translate === true;
    saveSettings({ captions: { ...s, language: lang, translate: tr } });
    await mkdir(temp, { recursive: true });
    running?.abort();
    const ctl = new AbortController();
    running = ctl;
    // Light mode: background work waits while captions are made.
    const ended = heavyStart();
    const r = await transcribe(ff.ffmpegPath, jobs, { model: s.model, language: lang, translate: tr }, (i) => join(temp, `part-${i}.srt`),
      (f) => { if (!e.sender.isDestroyed()) e.sender.send(IPC.captionsProgress, f); }, ctl.signal).finally(ended);
    if (running === ctl) running = null;
    return r.srt ? { ...r, srt: inPlaces(r.srt, places, total, () => '') } : r;
  });

  ipcMain.handle(IPC.captionsCancel, () => { running?.abort(); running = null; });
}
