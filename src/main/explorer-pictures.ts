// Video and sound pictures in File Explorer (camera clips Windows cannot read showed only a program's icon: sound files
// show their waveform). The installer registers VisaiThumbs.dll
// for the whole PC; for a video it asks Windows' own picture maker first and reads one frame with the user's FFmpeg only
// when Windows gives nothing; for a sound file it draws the waveform from the sound FFmpeg reads. This file holds the app's side, for this
// Windows user only (HKEY_CURRENT_USER, no admin), with Windows' own reg.exe:
//   - where FFmpeg is (the same one the app uses), so the picture maker finds it;
//   - the Settings switch: off skips the FFmpeg step, so Explorer behaves as it did before.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';

const KEY = 'HKCU\\Software\\VISAI Studio\\Media Edit';
const CLSID = '{B06E9EF3-940B-457D-9AB2-7BBCB61C4F39}';

function reg(args: string[]): Promise<{ ok: boolean; out: string }> {
  return new Promise((res) => {
    execFile('reg', args, { windowsHide: true, timeout: 15000 }, (err, stdout, stderr) => res({ ok: !err, out: `${stdout}${stderr}` }));
  });
}

/** Installed (the picture maker is registered for the PC), and whether the FFmpeg step is on (on unless turned off). */
export async function explorerPicturesState(): Promise<{ available: boolean; on: boolean }> {
  if (process.platform !== 'win32') return { available: false, on: false };
  const installed = await reg(['query', `HKLM\\Software\\Classes\\CLSID\\${CLSID}\\InprocServer32`, '/ve']);
  if (!installed.ok) return { available: false, on: false };
  const r = await reg(['query', KEY, '/v', 'ExplorerPictures']);
  return { available: true, on: !(r.ok && /REG_DWORD\s+0x0\b/.test(r.out)) };
}

export async function setExplorerPictures(on: boolean): Promise<{ ok: boolean; error?: string }> {
  if (process.platform !== 'win32') return { ok: false, error: 'Only on Windows.' };
  const r = await reg(['add', KEY, '/v', 'ExplorerPictures', '/t', 'REG_DWORD', '/d', on ? '1' : '0', '/f']);
  return r.ok ? { ok: true } : { ok: false, error: `Windows did not accept the change: ${r.out.trim() || 'unknown reason'}` };
}

/** A full path for FFmpeg: as found, or (found by name on PATH) the first PATH folder that holds it. */
export function fullFfmpegPath(path: string, env: NodeJS.ProcessEnv = process.env): string | null {
  if (isAbsolute(path)) return existsSync(path) ? path : null;
  for (const dir of (env.PATH ?? env.Path ?? '').split(delimiter)) {
    if (!dir.trim()) continue;
    const p = join(dir.trim().replace(/^"|"$/g, ''), path);
    if (isAbsolute(p) && existsSync(p)) return p;
  }
  return null;
}

let told = '';
/** Tells the picture maker where the app's FFmpeg is (once per change; nothing when FFmpeg is missing). */
export async function tellExplorerFfmpeg(path: string | undefined): Promise<void> {
  if (process.platform !== 'win32' || !path) return;
  const full = fullFfmpegPath(path);
  if (!full || full === told || /["\r\n]/.test(full)) return;
  const r = await reg(['add', KEY, '/v', 'FFmpeg', '/t', 'REG_SZ', '/d', full, '/f']);
  if (r.ok) told = full;
}
