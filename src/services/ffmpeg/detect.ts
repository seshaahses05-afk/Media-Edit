// Finds the user's own FFmpeg install. Order: saved location → system PATH → usual folders.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { FfmpegStatus } from '../../shared/types.js';
import { readCaps } from './caps.js';

const EXE = process.platform === 'win32' ? '.exe' : '';

function commonFolders(): string[] {
  if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA ?? '';
    return [
      'C:\\ffmpeg\\bin',
      'C:\\Program Files\\ffmpeg\\bin',
      join(process.env.USERPROFILE ?? '', 'scoop', 'shims'),
      'C:\\ProgramData\\chocolatey\\bin',
      join(local, 'Microsoft', 'WinGet', 'Links'),
    ];
  }
  if (process.platform === 'darwin') return ['/opt/homebrew/bin', '/usr/local/bin', '/opt/local/bin'];
  return ['/usr/bin', '/usr/local/bin', '/snap/bin'];
}

/** Runs `<exe> -version` and returns the first line, or null if it does not run. */
function readVersion(exe: string): Promise<string | null> {
  return new Promise((resolve) => {
    let out = '';
    let done = false;
    const finish = (v: string | null) => { if (!done) { done = true; resolve(v); } };
    try {
      const p = spawn(exe, ['-hide_banner', '-version'], { windowsHide: true });
      p.stdout.on('data', (d: Buffer) => { out += d.toString(); });
      p.on('error', () => finish(null));
      p.on('close', (code) => finish(code === 0 ? out.split(/\r?\n/)[0] ?? '' : null));
      setTimeout(() => { p.kill(); finish(null); }, 5000);
    } catch {
      finish(null);
    }
  });
}

function shortVersion(line: string): string {
  const m = /version\s+(\S+)/i.exec(line);
  return m ? m[1] : line;
}

async function tryAt(ffmpegPath: string, source: FfmpegStatus['source']): Promise<FfmpegStatus | null> {
  const version = await readVersion(ffmpegPath);
  if (version === null) return null;
  const probeGuess = ffmpegPath.includes('/') || ffmpegPath.includes('\\')
    ? join(dirname(ffmpegPath), 'ffprobe' + EXE)
    : 'ffprobe';
  return {
    found: true,
    ffmpegPath,
    ffprobePath: probeGuess === 'ffprobe' || existsSync(probeGuess) ? probeGuess : undefined,
    version: shortVersion(version),
    source,
    caps: await readCaps(ffmpegPath, shortVersion(version)),
  };
}

export async function detectFfmpeg(savedPath?: string): Promise<FfmpegStatus> {
  if (savedPath && existsSync(savedPath)) {
    const s = await tryAt(savedPath, 'saved');
    if (s) return s;
  }
  const onPath = await tryAt('ffmpeg' + EXE, 'path');
  if (onPath) return onPath;
  for (const folder of commonFolders()) {
    const candidate = join(folder, 'ffmpeg' + EXE);
    if (!existsSync(candidate)) continue;
    const s = await tryAt(candidate, 'common');
    if (s) return s;
  }
  return { found: false };
}

/** Checks a file the user picked with "Locate FFmpeg…". */
export async function checkFfmpegAt(path: string): Promise<FfmpegStatus> {
  return (await tryAt(path, 'saved')) ?? { found: false };
}
