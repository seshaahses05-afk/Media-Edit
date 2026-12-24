// Help › Environment test: what this PC has for Media Edit — FFmpeg and its
// features, the PC, and the app's own parts and folders — each line Pass,
// Warning or Fail. It only looks: nothing is changed and nothing goes online. The one write is a tiny test file in
// the app's own folders, removed at once, to prove they can be written.
import { app, ipcMain, screen } from 'electron';
import { existsSync, mkdirSync, readdirSync, rmSync, statfsSync, writeFileSync } from 'node:fs';
import { cpus, release, totalmem } from 'node:os';
import { join } from 'node:path';
import { IPC } from '../shared/ipc.js';
import type { EnvRow, FfmpegStatus } from '../shared/types.js';
import { workingHwEncoders } from '../services/ffmpeg/hw-check.js';
import { hasVidstab } from '../services/ffmpeg/cull-scan.js';
import { HW_NAMES, type HwEncoder } from '../core/encode/formats.js';
import { findModel } from './ipc/captions.js';

export interface EnvDeps {
  ffmpeg(): Promise<FfmpegStatus>;
  /** Auto Reframe's detection files are there. */
  reframeReady(): boolean;
}

const GB = 1024 ** 3;
const gb = (b: number) => `${(b / GB).toFixed(b < 10 * GB ? 1 : 0)} GB`;

/** Windows' own version name: 10.0.22000 and later is Windows 11. */
function windowsName(): string {
  const r = release(), build = Number(r.split('.')[2] ?? 0);
  return `${build >= 22000 ? 'Windows 11' : 'Windows 10'} (${r})`;
}

/** A folder can be written: a tiny file made and removed. */
function writable(dir: string): boolean {
  try {
    mkdirSync(dir, { recursive: true });
    const f = join(dir, `.visai-check-${process.pid}`);
    writeFileSync(f, 'ok', { flag: 'wx' });
    rmSync(f, { force: true });
    return true;
  } catch { return false; }
}

async function ffmpegRows(deps: EnvDeps): Promise<EnvRow[]> {
  const g = 'FFmpeg', ff = await deps.ffmpeg();
  if (!ff.found || !ff.ffmpegPath) return [{ group: g, label: 'FFmpeg', value: 'Not found — Help › FFmpeg Setup…', status: 'fail' }];
  const caps = ff.caps, has = (list: string[] | undefined, x: string) => !caps?.listsRead || !!list?.includes(x);
  const hw = (await workingHwEncoders(ff.ffmpegPath).catch(() => [] as HwEncoder[])).filter((x): x is Exclude<HwEncoder, 'software'> => x !== 'software');
  let vs = false;
  try { vs = hasVidstab(ff.ffmpegPath); } catch { /* unknown: shown as No */ }
  return [
    { group: g, label: 'FFmpeg', value: `Found · version ${ff.version ?? '?'}`, status: 'ok' },
    { group: g, label: 'Location', value: ff.ffmpegPath, status: 'info' },
    { group: g, label: 'H.264 / H.265 export', value: `${has(caps?.encoders, 'libx264') ? 'H.264 yes' : 'H.264 no'} · ${has(caps?.encoders, 'libx265') ? 'H.265 yes' : 'H.265 no'}`, status: has(caps?.encoders, 'libx264') ? 'ok' : 'warn' },
    { group: g, label: 'Graphics-card export', value: hw.length ? hw.map((x) => HW_NAMES[x].label).join(', ') : 'None working (exports use the processor)', status: hw.length ? 'ok' : 'warn' },
    { group: g, label: 'Accurate shake check', value: vs ? 'Yes (vidstab)' : 'No — the quicker shake check is used', status: vs ? 'ok' : 'warn' },
    { group: g, label: 'Auto captions (whisper)', value: has(caps?.filters, 'whisper') ? 'Yes' : 'No — needs FFmpeg 8 or later with Whisper', status: has(caps?.filters, 'whisper') ? 'ok' : 'warn' },
  ];
}

function pcRows(): EnvRow[] {
  const g = 'This PC', c = cpus(), ram = totalmem();
  const d = screen.getPrimaryDisplay();
  const drives: EnvRow[] = [];
  for (const letter of 'CDEFGHIJKLMNOPQRSTUVWXYZ') {
    const root = `${letter}:\\`;
    if (!existsSync(root)) continue;
    try {
      const s = statfsSync(root), free = s.bavail * s.bsize, total = s.blocks * s.bsize;
      if (!total) continue;
      drives.push({ group: g, label: `Drive ${letter}:`, value: `${gb(free)} free of ${gb(total)}`, status: free < 10 * GB ? 'warn' : 'ok' });
    } catch { /* a drive that cannot be read (empty card reader) is left out */ }
  }
  return [
    { group: g, label: 'Windows', value: windowsName(), status: 'info' },
    { group: g, label: 'Processor', value: `${c[0]?.model.trim() ?? '?'} · ${c.length} threads`, status: c.length >= 4 ? 'ok' : 'warn' },
    { group: g, label: 'Memory', value: gb(ram), status: ram >= 7.5 * GB ? 'ok' : 'warn' },
    { group: g, label: 'Screen', value: `${Math.round(d.size.width * d.scaleFactor)} × ${Math.round(d.size.height * d.scaleFactor)} · scaling ${Math.round(d.scaleFactor * 100)} %`, status: 'info' },
    ...drives,
  ];
}

async function gpuRow(): Promise<EnvRow> {
  try {
    const info = (await app.getGPUInfo('complete')) as { auxAttributes?: { glRenderer?: string } };
    const name = info.auxAttributes?.glRenderer?.replace(/^ANGLE \(|\)$/g, '').replace(/,? (Direct3D|D3D).*$/i, '').replace(/\s*\(0x[0-9a-f]+\)/gi, '').replace(/^(NVIDIA|AMD|Intel), /i, '') ?? '?';
    return { group: 'This PC', label: 'Graphics', value: name, status: 'info' };
  } catch { return { group: 'This PC', label: 'Graphics', value: 'Could not be read', status: 'info' }; }
}

async function appRows(deps: EnvDeps): Promise<EnvRow[]> {
  const g = 'App parts and folders', ff = await deps.ffmpeg();
  const model = await findModel(ff.ffmpegPath).catch(() => null);
  const data = app.getPath('userData');
  let free = 0;
  try { const s = statfsSync(data); free = s.bavail * s.bsize; } catch { /* unknown */ }
  return [
    { group: g, label: 'Auto Reframe detection files', value: deps.reframeReady() ? 'Present' : 'Missing — Auto · follow person is off', status: deps.reframeReady() ? 'ok' : 'warn' },
    { group: g, label: 'Auto captions model', value: model ? model.split(/[\\/]/).pop() ?? model : 'Not found — choose one in Auto captions', status: model ? 'ok' : 'warn' },
    { group: g, label: 'App data folder', value: `${writable(data) ? 'Can be written' : 'Cannot be written'} · ${data}`, status: writable(data) ? 'ok' : 'fail' },
    { group: g, label: 'Free space for the app', value: free ? gb(free) : '?', status: free && free < 5 * GB ? 'warn' : 'ok' },
    { group: g, label: 'Saved analyses', value: `${countFiles(join(data, 'auto-reframe'))} Auto Reframe · ${countFiles(join(data, 'thumbs'))} thumbnails`, status: 'info' },
  ];
}

const countFiles = (dir: string) => { try { return readdirSync(dir).length; } catch { return 0; } };

export function registerEnvTest(deps: EnvDeps): void {
  ipcMain.handle(IPC.envTest, async (): Promise<EnvRow[]> => {
    const [ff, gpu, apps] = await Promise.all([ffmpegRows(deps), gpuRow(), appRows(deps)]);
    const pc = pcRows();
    return [...pc.slice(0, 3), gpu, ...pc.slice(3), ...ff, ...apps];
  });
}
