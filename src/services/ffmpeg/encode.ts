// Export like a media encoder in the export queue: one output of the Export page made by the user's
// FFmpeg from its settings (core/encode). Picture sequences go into a folder of their own (name_0000.png …), the
// rest into one file; two-pass VBR measures first. Used by edit.ts and needs.ts.
import { basename, join } from 'node:path';
import { encodeCommands } from '../../core/encode/args.js';
import { formatDef } from '../../core/encode/formats.js';
import { describeEncode, type EncodeSettings } from '../../core/encode/settings.js';
import type { ExportRequest } from '../../shared/types.js';
import type { EditPlan, SourceInfo } from './edit.js';

const HEAD = ['-hide_banner', '-v', 'error', '-nostdin', '-y'];
const TAIL = ['-progress', 'pipe:1', '-nostats'];
const NULL_OUT = process.platform === 'win32' ? 'NUL' : '/dev/null';

/** A sequence goes into a folder: the queue's output path then has no extension. */
export const encodeIsFolder = (s: EncodeSettings) => formatDef(s.format).kind === 'sequence' && s.video.sequence;

export function encodeExt(s: EncodeSettings): string {
  return encodeIsFolder(s) ? '' : formatDef(s.format).ext;
}

export function describeEncodeOutput(s: EncodeSettings): string {
  return describeEncode(s);
}

/** The commands for one output; `out` is the file, or the folder for a sequence (made before running). */
export function encodePlan(req: ExportRequest, info: SourceInfo, out: string, tempDir: string): EditPlan {
  const s = req.encode!;
  const seconds = Math.max(0.1, (req.segments[0]?.end ?? 0) - (req.segments[0]?.start ?? 0));
  const folder = encodeIsFolder(s);
  // The pictures inside are named after the final name (the folder's own name has ".partial-N" while it is made).
  const target = folder ? join(out, `${basename(out).replace(/\.partial-\d+$/, '')}_%06d${formatDef(s.format).ext}`) : out;
  const src = { width: info.width ?? 0, height: info.height ?? 0, fps: 0, hasAudio: info.hasAudio, hasVideo: info.hasVideo };
  const range = req.segments[0] && req.segments[0].start > 0 ? ['-ss', String(req.segments[0].start)] : [];
  const steps = encodeCommands(s, src, target, join(tempDir, 'pass'), NULL_OUT)
    .map((args) => ({ args: [...HEAD, ...range, '-t', String(seconds), '-i', req.source, ...args.slice(0, -1), ...TAIL, args[args.length - 1]], seconds }));
  return { steps, files: [], temp: [], exact: true, dirs: folder ? [out] : [] };
}
