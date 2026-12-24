// Thunglish caption: what is said in each part, word by word, heard by the user's FFmpeg whisper filter
// with Whisper's Large model. The part's sound is first written once as a small 16 kHz file; then it is heard in short
// overlapping pieces, each fresh and each starting at a quiet moment (one long run drifts into nonsense after about a
// minute, and a piece starting mid-word loses the rest — both measured on the sample). Each piece is heard by
// the graphics card first, then the second graphics chip, then the processor: the first result that did not stop, did
// not lose its way and has enough words is kept (the graphics card's driver sometimes stops on a piece and not the next
// time). Auto captions (captions.ts) is not touched.
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { atempoChain } from '../../core/reel/reel.js';
import { dropStretched, looksLost, pieces, quietNear, tooFewWords, wordsFromSrt, type CapWord } from '../../core/reel/thunglish.js';
import { filterPath, type CaptionJob } from './captions.js';
import { num } from './filter-text.js';
import { runFfmpeg } from './run.js';

/** How the hearing went: seconds, and how many pieces each way heard (a piece redone counts once, where it was kept). */
export interface ThunglishReport { seconds: number; pieces: number; card: number; chip: number; processor: number; retries: number }
/** `missed`: short stretches that could not be heard anywhere (left without captions; the rest is kept). */
export interface ThunglishResult { words?: CapWord[][]; error?: string; cancelled?: boolean; processorPieces?: number; missed?: number; report?: ThunglishReport }

/**
 * Where a piece is heard, in order: the main graphics card, the same card once
 * more (its driver stops on a piece now and then and not the next time — measured, a stopped piece then heard in 3 s,
 * against about 40 s on the processor), the second graphics chip, then the processor. `limit`: how long a try may
 * take per second of sound before it is stopped and the next way tried (measured: card 0.1–0.3, chip about 1,
 * processor about 1.6; Whisper once looped 2½ minutes on a 21 s piece).
 */
export type Where = { gpu: boolean; device: number; limit: number; name: 'card' | 'chip' | 'processor' };
export const ORDER: Where[] = [
  { gpu: true, device: 0, limit: 1, name: 'card' }, { gpu: true, device: 0, limit: 1, name: 'card' },
  { gpu: true, device: 1, limit: 2, name: 'chip' }, { gpu: false, device: 0, limit: 4, name: 'processor' },
];
/** No try is stopped sooner than this (s): the model takes a few seconds to load. */
const LIMIT_MIN = 15;

/**
 * How this run hears (audit fix, 16 Nov 2026), learnt as it goes. On a PC without a graphics card the "graphics card"
 * tries run on the processor too, with a card's short time limit, so they all ran out of time; and the processor's
 * own try had 4× the sound's length, too short for a normal laptop. So: after two pieces in a row where no
 * graphics-card try worked, they are skipped for the rest of the run; and the processor gets the time this PC needs
 * (12× at first, then 3× its slowest piece so far, 4×–20×), still stopping Whisper when it loops.
 */
export interface HearPlan { gpuMisses: number; skipGpu: boolean; cpuRatio: number | null }
export const freshPlan = (): HearPlan => ({ gpuMisses: 0, skipGpu: false, cpuRatio: null });
export const waysFor = (plan: HearPlan): Where[] => (plan.skipGpu ? ORDER.filter((w) => !w.gpu) : ORDER);
/** Seconds a try may take for `length` seconds of sound. */
export function limitFor(plan: HearPlan, where: Where, length: number): number {
  const per = where.gpu ? where.limit : plan.cpuRatio === null ? 12 : Math.min(20, Math.max(4, plan.cpuRatio * 3));
  return Math.max(LIMIT_MIN, length * per);
}
/** After a piece: whether any graphics-card try was made, and whether one worked. */
export function afterPiece(plan: HearPlan, gpuTried: boolean, gpuWorked: boolean): HearPlan {
  if (!gpuTried) return plan;
  const gpuMisses = gpuWorked ? 0 : plan.gpuMisses + 1;
  return { ...plan, gpuMisses, skipGpu: plan.skipGpu || gpuMisses >= 2 };
}
/** After the processor heard `length` seconds in `seconds`. */
export const afterProcessor = (plan: HearPlan, seconds: number, length: number): HearPlan =>
  ({ ...plan, cpuRatio: Math.max(plan.cpuRatio ?? 0, seconds / Math.max(1, length)) });
/** Loudness is measured every FRAME seconds of the 16 kHz sound. */
const FRAME = 0.02;

/** The command writing one part's sound (the timeline's mix when it has one) as 16 kHz mono to `dest`. */
export function soundArgs(job: CaptionJob, dest: string): string[] {
  const tail = ['-c:a', 'pcm_s16le', '-ar', '16000', '-ac', '1', '-f', 'wav', '-progress', 'pipe:1', dest];
  if (job.mix?.length) {
    const inputs: string[] = [], graph: string[] = [];
    job.mix.forEach((s, i) => {
      const sp = s.speed && s.speed > 0 ? s.speed : 1;
      inputs.push('-ss', num(s.from), '-t', num(s.length * sp), '-i', s.path);
      const tempo = sp === 1 ? [] : s.keepPitch === false ? [`asetrate=${Math.round(16000 * sp)}`, 'aresample=16000'] : atempoChain(sp);
      graph.push(`[${i}:a:0]aresample=16000,aformat=channel_layouts=mono,volume=${num(Math.max(0, s.volume))}${tempo.length ? ',' + tempo.join(',') : ''},adelay=delays=${Math.round(s.at * 1000)}:all=1,apad[m${i}]`);
    });
    graph.push(`${job.mix.map((_s, i) => `[m${i}]`).join('')}amix=inputs=${job.mix.length}:duration=first:normalize=0,atrim=0:${num(job.length)}[out]`);
    return ['-hide_banner', '-nostdin', '-y', ...inputs, '-filter_complex', graph.join(';'), '-map', '[out]', '-vn', '-sn', '-dn', ...tail];
  }
  return ['-hide_banner', '-nostdin', '-y', '-ss', num(job.start), '-t', num(job.length), '-i', job.file, '-vn', '-sn', '-dn', ...tail];
}

/** The command hearing `length` seconds from `from` of a 16 kHz file, word by word, into `dest`. */
export function pieceArgs(wav: string, from: number, length: number, model: string, where: Pick<Where, 'gpu' | 'device'>, dest: string): string[] {
  const whisper = `whisper=model=${filterPath(model)}:language=ta:translate=0:use_gpu=${where.gpu ? 1 : 0}:gpu_device=${where.device}:queue=30:format=srt:max_len=1:destination=${filterPath(dest)}`;
  return ['-hide_banner', '-nostdin', '-y', '-ss', num(from), '-t', num(length), '-i', wav, '-vn', '-af', whisper, '-f', 'null', '-progress', 'pipe:1', '-'];
}

/** The loudness of a 16-bit mono WAV, one value (RMS, 0–1) every FRAME seconds. */
export function wavLoudness(buf: Buffer): Float32Array {
  let off = 12, data = -1, size = 0;
  while (off + 8 <= buf.length) {
    const id = buf.toString('latin1', off, off + 4), len = buf.readUInt32LE(off + 4);
    if (id === 'data') { data = off + 8; size = Math.min(len, buf.length - data); break; }
    off += 8 + len + (len & 1);
  }
  if (data < 0) return new Float32Array(0);
  const per = Math.round(16000 * FRAME), n = Math.floor(size / 2 / per), out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let k = 0; k < per; k++) { const v = buf.readInt16LE(data + (i * per + k) * 2) / 32768; sum += v * v; }
    out[i] = Math.sqrt(sum / per);
  }
  return out;
}

export async function hearThunglish(ffmpeg: string, jobs: CaptionJob[], model: string, temp: string, onProgress: (fraction: number) => void, signal: AbortSignal): Promise<ThunglishResult> {
  const total = jobs.reduce((s, j) => s + j.length, 0) || 1;
  const words: CapWord[][] = [];
  let done = 0, processorPieces = 0, missed = 0, piecesAll = 0, plan = freshPlan();
  const started = Date.now(), report: ThunglishReport = { seconds: 0, pieces: 0, card: 0, chip: 0, processor: 0, retries: 0 };
  for (const [j, job] of jobs.entries()) {
    const wav = join(temp, `thunglish-${process.pid}-${j}.wav`);
    try {
      const w = await runFfmpeg(ffmpeg, soundArgs(job, wav), job.length, () => undefined, signal);
      if (w.cancelled) return { cancelled: true };
      if (!w.ok) return { error: w.error ?? 'FFmpeg could not read the sound.' };
      const loud = wavLoudness(await readFile(wav));
      // "Loud" for the too-few-words check: louder than the part's own quieter half.
      const sorted = Array.from(loud).sort((a, b) => a - b), floor = (sorted[Math.floor(sorted.length * 0.5)] ?? 0) * 0.6;
      const loudShare = (a: number, b: number) => { let n = 0, k = 0; for (let i = Math.floor(a / FRAME); i < Math.min(loud.length, b / FRAME); i++, k++) if (loud[i] > floor) n++; return k ? n / k : 0; };
      const heard: CapWord[] = [];
      for (const [k, p] of pieces(job.length, (t) => quietNear(loud, FRAME, t)).entries()) {
        const dest = join(temp, `thunglish-${process.pid}-${j}-${k}.srt`);
        const keepTo = Math.min(job.length, p.keepTo), share = loudShare(p.keepFrom, keepTo);
        let best: CapWord[] | null = null, by: Where | null = null;
        const kept = (ws: CapWord[]) => ws.filter((x) => x.s >= p.keepFrom && x.s < p.keepTo).length;
        /** Hears from `from` on each device in turn until one is good; the best result kept. True: good enough. */
        let gpuTried = false, gpuWorked = false;
        const hear = async (from: number, length: number): Promise<boolean | 'cancelled'> => {
          for (const [n, where] of waysFor(plan).entries()) {
            if (n) report.retries++;
            await rm(dest, { force: true });
            // This try alone can be stopped (too slow) without stopping the whole job.
            const own = new AbortController(), stop = () => own.abort();
            signal.addEventListener('abort', stop, { once: true });
            const timer = setTimeout(stop, 1000 * limitFor(plan, where, length)), began = Date.now();
            if (where.gpu) gpuTried = true;
            const r = await runFfmpeg(ffmpeg, pieceArgs(wav, from, length, model, where, dest), length, (f) => onProgress(Math.min(0.99, (done + p.from + f * p.length * 0.8) / total)), own.signal)
              .finally(() => { clearTimeout(timer); signal.removeEventListener('abort', stop); });
            if (signal.aborted) return 'cancelled';
            if (!r.ok) continue;
            if (!where.gpu) plan = afterProcessor(plan, (Date.now() - began) / 1000, length);
            const got = dropStretched(wordsFromSrt(await readFile(dest, 'utf8').catch(() => '')).map((x) => ({ s: x.s + from, e: x.e + from, w: x.w })));
            if (looksLost(got)) continue;
            if (where.gpu) gpuWorked = true;
            if (!best || kept(got) > kept(best)) { best = got; by = where; }
            if (!tooFewWords(got, p.keepFrom, keepTo, share)) return true;
          }
          return false;
        };
        let ok = await hear(p.from, p.length);
        // Not good anywhere: once more from 2 s earlier (where a piece starts matters).
        if (ok === false && p.from > 0) { const from = Math.max(0, p.from - 2); ok = await hear(from, Math.min(job.length - from, p.length + 2)); }
        if (ok === 'cancelled') return { cancelled: true };
        await rm(dest, { force: true });
        piecesAll++;
        const skipped = plan.skipGpu;
        plan = afterPiece(plan, gpuTried, gpuWorked);
        if (!skipped && plan.skipGpu) console.log('[thunglish] the graphics card did not work on two pieces in a row: the processor only from now on');
        // A piece heard nowhere is left without captions; the rest of the work is kept (it used to be thrown away).
        if (!best) { missed++; continue; }
        if (by && !(by as Where).gpu) processorPieces++;
        if (by) { report.pieces++; report[(by as Where).name]++; }
        for (const x of best as CapWord[]) if (x.s >= p.keepFrom && x.s < p.keepTo) heard.push(x);
      }
      words.push(heard.sort((a, b) => a.s - b.s));
      done += job.length;
      onProgress(Math.min(0.99, done / total));
    } finally {
      await rm(wav, { force: true });
    }
  }
  onProgress(1);
  report.seconds = Math.round((Date.now() - started) / 1000);
  // In the app's own log too, to see later how a run went.
  console.log(`[thunglish] ${report.seconds} s, ${report.pieces} pieces: ${report.card} graphics card, ${report.chip} second chip, ${report.processor} processor, ${report.retries} tries again`);
  if (piecesAll && missed === piecesAll) return { error: 'The speech model could not hear this part (it stopped on the graphics card and on the processor).' };
  return { words, processorPieces, report, ...(missed ? { missed } : {}) };
}
