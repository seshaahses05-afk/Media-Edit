// Auto Reframe · follow person: samples 3 frames per second with the user's FFmpeg, finds the people in each
// with the detector (background thread), and saves the result. One video at a time; can be stopped.
import { existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import type { PersonSample } from '../../core/reframe/auto-person/path.js';
import { DETECT_SIZE } from '../../core/reframe/auto-person/detect.js';
import { ffmpegRgbFrames } from '../../services/ffmpeg/index.js';
import type { FfmpegStatus } from '../../shared/types.js';
import { loadAnalysis, METHOD, MODEL_ID, saveAnalysis, type PersonAnalysis } from './cache.js';
import type { FrameJob, FrameResult } from './person-worker.js';

export const SAMPLES_PER_SECOND = 3;

export interface AnalyserDeps {
  /** Project folder (where models/ and node_modules/ are). */
  root: string;
  workerFile: string;
  ffmpeg(): Promise<FfmpegStatus>;
  duration(path: string): Promise<number>;
}

export class PersonAnalyser {
  private worker: Worker | null = null;
  private waiting = new Map<number, (r: FrameResult) => void>();
  private nextId = 1;
  private abort: AbortController | null = null;

  constructor(private readonly d: AnalyserDeps) {}

  private get modelPath(): string { return join(this.d.root, 'models', 'person_detection_mediapipe', `${MODEL_ID}.onnx`); }
  private get ortDir(): string { return join(this.d.root, 'node_modules', 'onnxruntime-web', 'dist'); }

  /** False when the detection files are missing: Auto Reframe then says so and Centre / Manual still work. */
  available(): boolean {
    return existsSync(this.modelPath) && existsSync(join(this.ortDir, 'ort-wasm-simd-threaded.wasm'));
  }

  async cached(path: string): Promise<PersonAnalysis | null> {
    const st = await stat(path).catch(() => null);
    return st ? loadAnalysis(path, st.size, st.mtimeMs) : null;
  }

  /** Finds the people in `path` and saves the result. */
  async analyse(path: string, onProgress: (fraction: number) => void): Promise<{ analysis?: PersonAnalysis; error?: string; cancelled?: boolean }> {
    if (!this.available()) return { error: 'Auto Reframe needs its detection files. Use Centre or Manual instead.' };
    const ff = await this.d.ffmpeg();
    if (!ff.found || !ff.ffmpegPath) return { error: 'Install FFmpeg to use this feature.' };
    const st = await stat(path).catch(() => null);
    if (!st) return { error: 'The video could not be found.' };
    this.cancel();
    const abort = new AbortController();
    this.abort = abort;
    const seconds = await this.d.duration(path).catch(() => 0);
    const samples: PersonSample[] = [];
    let lastReport = 0;
    // Three times the detector's size: the frame is looked at whole and in squares, each shrunk to 224.
    const r = await ffmpegRgbFrames(ff.ffmpegPath, path, SAMPLES_PER_SECOND, DETECT_SIZE * 3, async (i, w, h, rgb) => {
      const res = await this.detect({ id: this.nextId++, w, h, rgb });
      if (res.error) throw new Error(res.error);
      samples.push({ t: i / SAMPLES_PER_SECOND, people: res.people ?? [] });
      const f = seconds > 0 ? Math.min(0.99, i / SAMPLES_PER_SECOND / seconds) : 0;
      if (f - lastReport >= 0.01) { lastReport = f; onProgress(f); }
    }, abort.signal);
    if (this.abort === abort) this.abort = null;
    if (r.cancelled) return { cancelled: true };
    if (!r.ok) return { error: r.error ?? 'The video could not be read.' };
    const analysis: PersonAnalysis = { model: MODEL_ID, method: METHOD, fps: SAMPLES_PER_SECOND, size: st.size, modified: st.mtimeMs, samples };
    saveAnalysis(path, analysis);
    onProgress(1);
    return { analysis };
  }

  cancel(): void {
    this.abort?.abort();
    this.abort = null;
  }

  /** Stops the background thread (app closing). */
  dispose(): void {
    this.cancel();
    void this.worker?.terminate();
    this.worker = null;
  }

  private detect(job: FrameJob): Promise<FrameResult> {
    if (!this.worker) {
      // Started on first use only, never at app start.
      this.worker = new Worker(this.d.workerFile, { workerData: { ortDir: this.ortDir, modelPath: this.modelPath } });
      this.worker.on('message', (m: FrameResult) => { this.waiting.get(m.id)?.(m); this.waiting.delete(m.id); });
      this.worker.on('error', (e: Error) => { for (const [id, fn] of this.waiting) fn({ id, error: e.message }); this.waiting.clear(); this.worker = null; });
    }
    const w = this.worker;
    return new Promise((res) => { this.waiting.set(job.id, res); w.postMessage(job, [job.rgb.buffer as ArrayBuffer]); });
  }
}
