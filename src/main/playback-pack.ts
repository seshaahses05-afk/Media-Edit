// The Playback pack (see shared/playback-pack.ts). The installed app has Electron's
// patent-free ffmpeg.dll. Help › Playback Setup puts Electron's full one in its place, taken from the package the user
// downloaded from Electron's page, and only when it is byte for byte the one this Electron version ships.
// Windows does not let a running program's ffmpeg.dll be overwritten or deleted, but it may be renamed: the file in
// use is renamed, the new one put in its place, and it is used from the next start. The patent-free file is kept as
// ffmpeg.dll.free, so the pack can be taken out again (Undo). Only these fixed names in the app's own folder are
// ever written.
import { app } from 'electron';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { existsSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, readdirSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { PACK_ELECTRON, PACK_FREE_SHA256, PACK_FULL_SHA256, PACK_PAGE_URL, PACK_ZIP_NAME, type PackState, type PackStatus } from '../shared/playback-pack.js';
import { readZipEntry } from './zip-one.js';

const MAX_DLL = 64 * 1024 * 1024, MAX_ZIP = 1024 * 1024 * 1024;
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

/** The app's own folder (where its ffmpeg.dll is); null in a developer run. Tests give their own folder. */
let folderOverride: string | null = null;
export function setPackFolderForTest(dir: string | null): void { folderOverride = dir; loaded = null; }
const folder = (): string | null => folderOverride ?? (app.isPackaged ? dirname(process.execPath) : null);

function stateOf(file: string): PackState {
  try {
    if (!existsSync(file) || statSync(file).size > MAX_DLL) return 'unknown';
    const h = sha(readFileSync(file));
    return h === PACK_FULL_SHA256 ? 'full' : h === PACK_FREE_SHA256 ? 'free' : 'unknown';
  } catch { return 'unknown'; }
}

/** What this run plays: read once at start, before anything can change the file. */
let loaded: PackState | null = null;
export function packAtStart(): void {
  const dir = folder();
  if (!dir) return;
  loaded = stateOf(join(dir, 'ffmpeg.dll'));
  // Left from an earlier install or Undo (the file that was in use then): not in use now.
  for (const n of safeList(dir)) if (/^ffmpeg\.dll\.(old|new)(-\d+)?$/i.test(n)) rmSync(join(dir, n), { force: true });
}
function safeList(dir: string): string[] { try { return readdirSync(dir); } catch { return []; } }

/** What this run plays, without reading the file again (asked for every media request). */
export function packPlaying(): PackState {
  if (!folder()) return 'full';
  if (loaded === null) packAtStart();
  return loaded ?? 'unknown';
}

export function packStatus(): PackStatus {
  const dir = folder();
  const base = { electron: PACK_ELECTRON, zipName: PACK_ZIP_NAME, pageUrl: PACK_PAGE_URL };
  if (!dir) return { ...base, state: 'full', dev: true, canRemove: false, restartNeeded: false };
  if (loaded === null) packAtStart();
  const now = stateOf(join(dir, 'ffmpeg.dll'));
  return {
    ...base, state: loaded ?? 'unknown', dev: false,
    canRemove: now === 'full' && stateOf(join(dir, 'ffmpeg.dll.free')) === 'free',
    restartNeeded: now !== loaded,
  };
}

/** The full ffmpeg.dll from the chosen file (Electron's package, or the dll itself), or why not. */
async function fullFrom(path: string): Promise<Buffer | string> {
  if (typeof path !== 'string' || !path || !existsSync(path)) return 'The file was not found.';
  const st = statSync(path);
  if (!st.isFile()) return 'That is not a file.';
  const ext = extname(path).toLowerCase();
  let data: Buffer | string;
  if (ext === '.zip') {
    if (st.size > MAX_ZIP) return 'The file is too big to be Electron\'s package.';
    data = await readZipEntry(path, 'ffmpeg.dll', { maxBytes: MAX_DLL }).catch(() => 'The zip file could not be read.');
    if (typeof data === 'string') return `This is not Electron's package ${PACK_ZIP_NAME}: ${data}.`;
  } else if (ext === '.dll') {
    if (st.size > MAX_DLL) return 'The file is too big to be the playback file.';
    data = readFileSync(path);
  } else return `Choose ${PACK_ZIP_NAME} (the file downloaded from Electron's page).`;
  if (sha(data) !== PACK_FULL_SHA256) {
    return sha(data) === PACK_FREE_SHA256
      ? `That is the patent-free file, which Media Edit already has. Download ${PACK_ZIP_NAME}.`
      : `That file is not the playback file of Electron ${PACK_ELECTRON}. Download exactly ${PACK_ZIP_NAME} from Electron's page.`;
  }
  return data;
}

export interface PackResult { ok: boolean; error?: string; status: PackStatus }

/** Installs the pack from the chosen file; the app plays everything from its next start. */
export async function installPack(path: string): Promise<PackResult> {
  const dir = folder();
  if (!dir) return { ok: false, error: 'Not needed when run from the project folder.', status: packStatus() };
  const data = await fullFrom(path);
  if (typeof data === 'string') return { ok: false, error: data, status: packStatus() };
  const dll = join(dir, 'ffmpeg.dll'), keep = join(dir, 'ffmpeg.dll.free'), next = join(dir, `ffmpeg.dll.new-${Date.now()}`);
  if (stateOf(dll) === 'full') return { ok: true, status: packStatus() };
  try {
    writeFileSync(next, data);
    if (sha(readFileSync(next)) !== PACK_FULL_SHA256) throw new Error('written copy differs');
  } catch (e) {
    rmSync(next, { force: true });
    // Installed for all users: Program Files needs the administrator's OK.
    if (isDenied(e) && stateOf(dll) === 'free') return elevatedSwap('install', dir, data);
    return { ok: false, error: `Media Edit could not write into its folder (${dir}). (${(e as Error).message})`, status: packStatus() };
  }
  // The patent-free file in use is kept under its own name (Undo); an older kept copy goes first.
  const wasFree = stateOf(dll) === 'free';
  try {
    if (wasFree) { rmSync(keep, { force: true }); renameSync(dll, keep); } else renameSync(dll, join(dir, `ffmpeg.dll.old-${Date.now()}`));
  } catch (e) {
    rmSync(next, { force: true });
    return { ok: false, error: `Windows did not let the playback file be changed: ${(e as Error).message}`, status: packStatus() };
  }
  try {
    renameSync(next, dll);
  } catch (e) {
    // Put back what was there, so the app still starts.
    try { if (wasFree) renameSync(keep, dll); } catch { /* reported below */ }
    rmSync(next, { force: true });
    return { ok: false, error: `The playback file could not be put in place: ${(e as Error).message}`, status: packStatus() };
  }
  return { ok: true, status: packStatus() };
}

/** Undo: the patent-free file back in place (from the next start). */
export async function removePack(): Promise<PackResult> {
  const dir = folder();
  if (!dir) return { ok: false, error: 'Not used when run from the project folder.', status: packStatus() };
  const dll = join(dir, 'ffmpeg.dll'), keep = join(dir, 'ffmpeg.dll.free');
  if (stateOf(keep) !== 'free') return { ok: false, error: 'The patent-free file is not there to put back. Reinstall Media Edit to go back to it.', status: packStatus() };
  const old = join(dir, `ffmpeg.dll.old-${Date.now()}`);
  try { renameSync(dll, old); } catch (e) {
    if (isDenied(e)) return elevatedSwap('remove', dir, null);
    return { ok: false, error: `Windows did not let the playback file be changed: ${(e as Error).message}`, status: packStatus() };
  }
  try { renameSync(keep, dll); } catch (e) {
    try { renameSync(old, dll); } catch { /* the app keeps the file it has */ }
    return { ok: false, error: `The patent-free file could not be put back: ${(e as Error).message}`, status: packStatus() };
  }
  return { ok: true, status: packStatus() };
}

const isDenied = (e: unknown) => ['EPERM', 'EACCES'].includes((e as NodeJS.ErrnoException)?.code ?? '');
const psQuote = (s: string) => `'${s.replace(/'/g, "''")}'`;

/**
 * The step done with the administrator's OK (Media Edit installed for all users, in Program Files). It is run
 * with Windows' own PowerShell, given inline (no script file another program could change), and does only this: copy
 * the file in under a new name, check its fingerprint THERE (exit 2 if it is not Electron's), keep the file in use as
 * ffmpeg.dll.free and put the new one in its place — putting the old one back if that fails. Remove: the kept
 * patent-free file (checked too) back in place. Older set-aside files are cleared on the way.
 */
export function elevatedScript(kind: 'install' | 'remove', dir: string, src: string | null): string {
  const common = [
    "$ErrorActionPreference = 'Stop'",
    `$dir = ${psQuote(dir)}`,
    "$dll = Join-Path $dir 'ffmpeg.dll'; $keep = Join-Path $dir 'ffmpeg.dll.free'",
    'function Sha($p) { (Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLower() }',
    "Get-ChildItem -LiteralPath $dir -Filter 'ffmpeg.dll.old-*' -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue",
  ];
  const body = kind === 'install' ? [
    `$src = ${psQuote(src ?? '')}; $new = Join-Path $dir 'ffmpeg.dll.new'`,
    'Copy-Item -LiteralPath $src -Destination $new -Force',
    `if ((Sha $new) -ne '${PACK_FULL_SHA256}') { Remove-Item -LiteralPath $new -Force; exit 2 }`,
    `if ((Sha $dll) -ne '${PACK_FREE_SHA256}') { Remove-Item -LiteralPath $new -Force; exit 4 }`,
    'if (Test-Path -LiteralPath $keep) { Remove-Item -LiteralPath $keep -Force }',
    "Rename-Item -LiteralPath $dll -NewName 'ffmpeg.dll.free'",
    "try { Rename-Item -LiteralPath $new -NewName 'ffmpeg.dll' } catch { Rename-Item -LiteralPath $keep -NewName 'ffmpeg.dll'; exit 3 }",
  ] : [
    `if ((Sha $keep) -ne '${PACK_FREE_SHA256}') { exit 2 }`,
    `$old = 'ffmpeg.dll.old-' + [DateTimeOffset]::Now.ToUnixTimeMilliseconds()`,
    'Rename-Item -LiteralPath $dll -NewName $old',
    "try { Rename-Item -LiteralPath $keep -NewName 'ffmpeg.dll' } catch { Rename-Item -LiteralPath (Join-Path $dir $old) -NewName 'ffmpeg.dll'; exit 3 }",
  ];
  return ['try {', ...common, ...body, 'exit 0', '} catch { exit 3 }'].join('\n');
}

async function elevatedSwap(kind: 'install' | 'remove', dir: string, data: Buffer | null): Promise<PackResult> {
  const src = data ? join(app.getPath('temp'), `visai-pack-${Date.now()}.dll`) : null;
  try {
    if (src && data) writeFileSync(src, data);
    const ps = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const inner = Buffer.from(elevatedScript(kind, dir, src), 'utf16le').toString('base64');
    const outer = `$p = Start-Process -FilePath ${psQuote(ps)} -Verb RunAs -WindowStyle Hidden -Wait -PassThru -ArgumentList '-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand','${inner}'; exit $p.ExitCode`;
    const code = await new Promise<number>((res) => {
      execFile(ps, ['-NoProfile', '-NonInteractive', '-Command', outer], { windowsHide: true, timeout: 10 * 60 * 1000 }, (err) => {
        res(err ? (typeof (err as { code?: unknown }).code === 'number' ? (err as { code: number }).code : 1) : 0);
      });
    });
    if (code === 0) return { ok: true, status: packStatus() };
    const error = code === 2 ? 'The file did not pass the check, so nothing was changed.'
      : code === 4 ? 'The playback file in Media Edit\'s folder is not the one it was installed with; reinstall Media Edit first.'
        : 'Nothing was changed: Windows\' administrator OK was not given, or the change could not be made.';
    return { ok: false, error, status: packStatus() };
  } finally {
    if (src) rmSync(src, { force: true });
  }
}

/** Starts Media Edit again (after an install or Undo); closing asks about running exports as usual. */
export function restartApp(): void {
  app.relaunch();
  app.quit();
}
