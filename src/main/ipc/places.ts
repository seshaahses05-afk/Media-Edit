// The left-panel places, the way the system file browser shows them:
// Home, Quick access (Windows' own list, with pinned folders), and This PC (drives with their names).
import { app } from 'electron';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Place } from '../../shared/types.js';

/** Reads Windows' Quick access and drive names in one PowerShell call (no online calls). */
const WINDOWS_SCRIPT = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$qa = @()
try {
  $sh = New-Object -ComObject Shell.Application
  $qa = @($sh.Namespace('shell:::{679f85cb-0220-4080-b29b-5540cc05aab6}').Items() | Where-Object { $_.IsFolder -and $_.Path -match '^[A-Za-z]:\\\\|^\\\\\\\\' } |
    ForEach-Object { [pscustomobject]@{ name = $_.Name; path = $_.Path; pinned = [bool]$_.ExtendedProperty('System.Home.IsPinned') } })
} catch {}
$drives = @(Get-CimInstance Win32_LogicalDisk | ForEach-Object { [pscustomobject]@{ id = $_.DeviceID; label = $_.VolumeName; type = $_.DriveType; provider = $_.ProviderName } })
[pscustomobject]@{ quick = $qa; drives = $drives } | ConvertTo-Json -Compress -Depth 4
`;

interface WinQuick { name: string; path: string; pinned: boolean }
interface WinDrive { id: string; label: string | null; type: number; provider: string | null }

function runPowerShell(script: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { windowsHide: true, timeout: 10000, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout) => resolve(err ? null : stdout));
  });
}

/** "Local Disk (C:)", "BackUP 2 (E:)", "Shared (\\NAS) (Y:)" — as Explorer names them. */
export function driveName(d: WinDrive): string {
  if (d.type === 4 && d.provider) {
    const m = /^(\\\\[^\\]+)\\(.+)$/.exec(d.provider);
    const share = d.label || (m ? m[2] : d.provider);
    return m ? `${share} (${m[1]}) (${d.id})` : `${share} (${d.id})`;
  }
  const fallback = d.type === 2 ? 'USB Drive' : d.type === 5 ? 'CD Drive' : 'Local Disk';
  return `${d.label || fallback} (${d.id})`;
}

const STANDARD: Array<[string, Parameters<typeof app.getPath>[0]]> = [
  ['Desktop', 'desktop'], ['Documents', 'documents'], ['Downloads', 'downloads'],
  ['Pictures', 'pictures'], ['Music', 'music'], ['Videos', 'videos'],
];

function standardFolders(): Place[] {
  const out: Place[] = [];
  for (const [name, key] of STANDARD) {
    try {
      const p = app.getPath(key);
      if (existsSync(p)) out.push({ name: process.platform === 'darwin' && key === 'videos' ? 'Movies' : name, path: p, kind: 'quick', pinned: true });
    } catch { /* not available on this OS */ }
  }
  return out;
}

async function windowsPlaces(): Promise<Place[]> {
  const out: Place[] = [];
  const raw = await runPowerShell(WINDOWS_SCRIPT);
  let parsed: { quick?: WinQuick[] | WinQuick; drives?: WinDrive[] | WinDrive } | null = null;
  try { parsed = raw ? JSON.parse(raw) : null; } catch { parsed = null; }
  const quick = parsed?.quick ? ([] as WinQuick[]).concat(parsed.quick) : [];
  const drives = parsed?.drives ? ([] as WinDrive[]).concat(parsed.drives) : [];

  if (quick.length) for (const q of quick) out.push({ name: q.name, path: q.path, kind: 'quick', pinned: q.pinned });
  else out.push(...standardFolders());

  if (drives.length) {
    for (const d of drives) out.push({ name: driveName(d), path: d.id + '\\', kind: d.type === 4 ? 'network' : 'drive' });
  } else {
    for (let c = 65; c <= 90; c++) {
      const root = String.fromCharCode(c) + ':\\';
      if (existsSync(root)) out.push({ name: `Local Disk (${String.fromCharCode(c)}:)`, path: root, kind: 'drive' });
    }
  }
  return out;
}

async function otherPlaces(): Promise<Place[]> {
  const out = standardFolders();
  out.push({ name: 'Computer', path: '/', kind: 'drive' });
  const volumes = process.platform === 'darwin' ? '/Volumes' : '/media';
  try {
    for (const d of await readdir(volumes, { withFileTypes: true })) {
      if (d.isDirectory()) out.push({ name: d.name, path: join(volumes, d.name), kind: 'drive' });
    }
  } catch { /* no mounted volumes folder */ }
  return out;
}

export async function listPlaces(): Promise<Place[]> {
  const home: Place = { name: 'Home', path: app.getPath('home'), kind: 'home' };
  return [home, ...(process.platform === 'win32' ? await windowsPlaces() : await otherPlaces())];
}
