// Gallery right-click › Export: the selected videos' sound as
// MP3 (320 kbps), the picture alone in its own format (copied, no re-encoding, no sound), or both, each saved next to
// its original as name_audio.mp3 / name_video_only.<ext>. They go through the export queue (progress, Stop, half files removed); originals are only read; a
// taken name gets _2, _3…
import { api } from '../../api.js';
import { toast } from '../../components/modal.js';
import { ffmpeg } from '../../lib/ffmpeg-state.js';
import { openFfmpegSetup } from '../settings/ffmpeg-setup.js';
import type { ExportRequest, FileEntry } from '../../../shared/types.js';

export type QuickKind = 'audio' | 'video' | 'both';

/** The queue jobs for these videos (pure apart from reading each file's length and sound). */
export function quickRequests(f: FileEntry, kind: QuickKind, seconds: number, hasAudio: boolean | undefined): ExportRequest[] {
  const base = f.name.replace(/\.[^.]+$/, '');
  const common = {
    source: f.path, kind: 'convert' as const, segments: [{ start: 0, end: Math.max(0.1, seconds) }], save: 'exact' as const, format: 'same' as const,
    fadeIn: 0, fadeOut: 0, volume: 1, mute: false, rotate: 0, outDir: f.folder,
  };
  const out: ExportRequest[] = [];
  if (kind !== 'video' && hasAudio !== false) out.push({ ...common, name: `${base}_audio`, convert: { video: 'audio', audio: 'mp3', height: 0, quality: 'high' } });
  if (kind !== 'audio') out.push({ ...common, name: `${base}_video_only`, convert: { video: 'same', audio: 'aac', height: 0, quality: 'high', noAudio: true } });
  return out;
}

export async function quickExport(files: readonly FileEntry[], kind: QuickKind): Promise<void> {
  const videos = files.filter((f) => f.kind === 'video');
  if (!videos.length) return;
  if (!ffmpeg().found) { toast('Exporting needs FFmpeg.', 2400); openFfmpegSetup(); return; }
  const reqs: ExportRequest[] = [];
  let silent = 0;
  for (const f of videos) {
    const p = (await api.probe(f.path).catch(() => null)) ?? (await api.probeFull(f.path).catch(() => null)) ?? {};
    if (kind !== 'video' && p.hasAudio === false) silent++;
    reqs.push(...quickRequests(f, kind, p.durationSec ?? 0, p.hasAudio));
  }
  if (!reqs.length) { toast(silent === 1 ? 'That video has no sound to export.' : 'These videos have no sound to export.', 3000); return; }
  const r = await api.exportAdd(reqs).catch((e: Error) => ({ items: [], error: e.message }));
  if (r.error) { toast(r.error, 4000); return; }
  const n = r.items.length;
  toast(`${n} export${n === 1 ? '' : 's'} added to the queue; saved next to the originals.${silent ? ` ${silent} video${silent === 1 ? ' has' : 's have'} no sound (no audio file).` : ''}`, 3600);
}
