// What the user's FFmpeg can do: version, encoders, filters, and newer options. Read once when
// FFmpeg is found, so features it cannot do are greyed out with a reason instead of failing later.
import { spawn } from 'node:child_process';
import type { FfmpegCaps } from '../../shared/types.js';
import { CAP_ENCODERS, CAP_FILTERS } from './needs.js';

/** Runs FFmpeg and returns its text output (stdout), or '' if it fails. Stops early once `until` is seen. */
function run(exe: string, args: string[], until?: string): Promise<string> {
  return new Promise((resolve) => {
    let out = '';
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(out); } };
    try {
      const p = spawn(exe, ['-hide_banner', ...args], { windowsHide: true });
      p.stdout.on('data', (d: Buffer) => {
        out += d.toString();
        if (until && out.includes(until)) { p.kill(); finish(); }
      });
      p.on('error', finish);
      p.on('close', finish);
      setTimeout(() => { p.kill(); finish(); }, 8000);
    } catch {
      finish();
    }
  });
}

/** Names in the `-encoders` list, e.g. "libx264", "aac". */
export function parseEncoders(text: string): Set<string> {
  const names = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*[VAS][A-Z.]{5}\s+(\S+)\s/.exec(line);
    if (m && m[1] !== '=') names.add(m[1]);
  }
  return names;
}

/** Names in the `-filters` list, e.g. "crop", "blurdetect". */
export function parseFilters(text: string): Set<string> {
  const names = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*[A-Z.|]{2,3}\s+(\S+)\s+[A-Z|N]*->[A-Z|N]*\s/.exec(line);
    if (m) names.add(m[1]);
  }
  return names;
}

/** Main version number from "9.0.1-full_build-www.gyan.dev" (null for builds named by date, like "N-118000-g…"). */
export function majorVersion(version?: string): number | null {
  const m = /^(\d+)\./.exec(version ?? '');
  return m ? Number(m[1]) : null;
}

export async function readCaps(exe: string, version?: string): Promise<FfmpegCaps> {
  const [enc, fil, help] = await Promise.all([
    run(exe, ['-encoders']),
    run(exe, ['-filters']),
    run(exe, ['-h', 'full'], '-display_rotation'),
  ]);
  const encoders = parseEncoders(enc);
  const filters = parseFilters(fil);
  return {
    major: majorVersion(version),
    encoders: CAP_ENCODERS.filter((e) => encoders.has(e)),
    filters: CAP_FILTERS.filter((f) => filters.has(f)),
    // If the help text could not be read, assume the option exists rather than block anything.
    displayRotation: help ? help.includes('-display_rotation') : true,
    // A list that could not be read at all means "unknown": nothing is greyed out because of it.
    listsRead: encoders.size > 0 && filters.size > 0,
  };
}
