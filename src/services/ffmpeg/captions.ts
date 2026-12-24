// Auto captions: FFmpeg's own whisper filter (whisper.cpp) listens to one part of
// a file and writes what is said, with times, as an SRT file. The model file is the user's own download.
import { readFile, rm } from 'node:fs/promises';
import { num } from './filter-text.js';
import { runFfmpeg } from './run.js';
import { atempoChain } from '../../core/reel/reel.js';

/** A path as a filter option value: forward slashes, ":" escaped, quoted (Windows paths have "C:"). */
export const filterPath = (p: string) => `'${p.replace(/\\/g, '/').replace(/'/g, "'\\''").replace(/:/g, '\\:')}'`;

/** A sound heard in the part: from where in its file, `at` seconds into the part, how long, how loud (0–1). */
export interface CaptionSound { path: string; from: number; at: number; length: number; volume: number; speed?: number; keepPitch?: boolean }
/** A stretch of one file, or (`mix`) the sounds the timeline plays there, mixed as the export mixes them. */
export interface CaptionJob { file: string; start: number; length: number; mix?: CaptionSound[] }
export interface CaptionOptions { model: string; language: string; translate: boolean }

/**
 * The command for one part: only its sound, at 16 kHz as Whisper wants, heard in 30-second pieces (Whisper's own
 * size: shorter pieces cut words), lines of up to 32 letters, written to `dest`.
 */
export function captionArgs(job: CaptionJob, o: CaptionOptions, dest: string): string[] {
  const lang = /^[a-z]{2,3}$|^auto$/.test(o.language) ? o.language : 'auto';
  const whisper = `whisper=model=${filterPath(o.model)}:language=${lang}:translate=${o.translate ? 1 : 0}:queue=30:format=srt:max_len=32:destination=${filterPath(dest)}`;
  const tail = ['-f', 'null', '-progress', 'pipe:1', '-'];
  if (job.mix?.length) {
    // What the timeline plays there: every sound under the part, at its volume and place, mixed to one.
    const inputs: string[] = [], graph: string[] = [];
    job.mix.forEach((s, i) => {
      const sp = s.speed && s.speed > 0 ? s.speed : 1;
      inputs.push('-ss', num(s.from), '-t', num(s.length * sp), '-i', s.path);
      const tempo = sp === 1 ? [] : s.keepPitch === false ? [`asetrate=${Math.round(16000 * sp)}`, 'aresample=16000'] : atempoChain(sp);
      graph.push(`[${i}:a:0]aresample=16000,aformat=channel_layouts=mono,volume=${num(Math.max(0, s.volume))}${tempo.length ? ',' + tempo.join(',') : ''},adelay=delays=${Math.round(s.at * 1000)}:all=1,apad[m${i}]`);
    });
    graph.push(`${job.mix.map((_s, i) => `[m${i}]`).join('')}amix=inputs=${job.mix.length}:duration=first:normalize=0,atrim=0:${num(job.length)},aresample=16000,${whisper}[out]`);
    return ['-hide_banner', '-nostdin', '-y', ...inputs, '-filter_complex', graph.join(';'), '-map', '[out]', '-vn', '-sn', '-dn', ...tail];
  }
  return ['-hide_banner', '-nostdin', '-y', '-ss', num(job.start), '-t', num(job.length), '-i', job.file, '-vn', '-sn', '-dn', '-af', `aresample=16000,${whisper}`, ...tail];
}

/** Runs each part in turn; the SRT text for each (empty when nothing was said). */
export async function transcribe(ffmpeg: string, jobs: CaptionJob[], o: CaptionOptions, tempFile: (i: number) => string,
  onProgress: (fraction: number) => void, signal: AbortSignal): Promise<{ srt?: string[]; error?: string; cancelled?: boolean }> {
  const total = jobs.reduce((s, j) => s + j.length, 0) || 1;
  const srt: string[] = [];
  let done = 0;
  for (const [i, job] of jobs.entries()) {
    const dest = tempFile(i);
    await rm(dest, { force: true });
    const r = await runFfmpeg(ffmpeg, captionArgs(job, o, dest), job.length, (f) => onProgress((done + f * job.length) / total), signal);
    if (r.cancelled) return { cancelled: true };
    if (!r.ok) return { error: r.error ?? 'FFmpeg could not make captions.' };
    srt.push(await readFile(dest, 'utf8').catch(() => ''));
    await rm(dest, { force: true });
    done += job.length;
  }
  return { srt };
}
