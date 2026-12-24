// The culling check queue: selected videos are checked one at a time in the background
// with the user's FFmpeg; results are saved with the clip's marks.
import { backgroundThreads, trackBackground } from './background-priority.js';
import { stat } from 'node:fs/promises';
import { ffmpegCullScan } from '../../services/ffmpeg/index.js';
import type { CullInfo, CullScanStatus, FfmpegStatus } from '../../shared/types.js';
import type { CullStore } from '../cull-store.js';

export interface CullQueueDeps {
  store: CullStore;
  ffmpeg(): Promise<FfmpegStatus>;
  duration(path: string): Promise<number>;
  onStatus(s: CullScanStatus): void;
  onInfo(path: string, info: CullInfo): void;
  /** A ready editing copy of the video (Light mode's small copy), read instead when it is as long. */
  copyFor?(path: string): string | null;
}

export class CullQueue {
  private waiting: string[] = [];
  private current: string | null = null;
  private fraction = 0;
  private abort: AbortController | null = null;
  private failed: CullScanStatus['failed'];
  private paused = false;

  constructor(private readonly d: CullQueueDeps) {}

  status(): CullScanStatus {
    return { current: this.current, fraction: this.fraction, waiting: [...this.waiting], failed: this.failed };
  }

  /** Adds videos to check (ones already waiting or being checked are skipped). Returns false without FFmpeg. */
  async add(paths: string[]): Promise<boolean> {
    const ff = await this.d.ffmpeg();
    if (!ff.found || !ff.ffmpegPath) return false;
    const same = (a: string, b: string) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
    for (const p of paths) {
      if (typeof p !== 'string' || (this.current && same(this.current, p)) || this.waiting.some((w) => same(w, p))) continue;
      this.waiting.push(p);
    }
    this.failed = undefined;
    this.emit();
    void this.next();
    return true;
  }

  /** Stops the check now and empties the queue. */
  cancelAll(): void {
    this.waiting = [];
    this.abort?.abort();
    this.emit();
  }

  private emit(): void {
    this.d.onStatus(this.status());
  }

  /** Light mode: the next check waits while an export or Auto captions run (the one going on finishes). */
  pause(on: boolean): void {
    this.paused = on;
    if (!on) void this.next();
  }

  private async next(): Promise<void> {
    if (this.current || this.paused || !this.waiting.length) return;
    const path = this.waiting.shift()!;
    this.current = path;
    this.fraction = 0;
    this.abort = new AbortController();
    this.emit();
    const ff = await this.d.ffmpeg();
    const [seconds, st] = await Promise.all([this.d.duration(path).catch(() => 0), stat(path).catch(() => null)]);
    // The small editing copy, when there is one and it is as long, is read in place of a heavy original.
    const copy = this.d.copyFor?.(path) ?? null;
    const copyLen = copy ? await this.d.duration(copy).catch(() => 0) : 0;
    const input = copy && seconds > 0 && Math.abs(copyLen - seconds) <= 0.25 ? copy : path;
    let lastEmit = 0;
    const r = ff.ffmpegPath && st
      ? await ffmpegCullScan(ff.ffmpegPath, input, seconds, (f) => {
        this.fraction = f;
        if (Date.now() - lastEmit > 400) { lastEmit = Date.now(); this.emit(); }
      }, this.abort.signal, { hw: true, extra: backgroundThreads(), started: trackBackground })
      : { ok: false, cancelled: false, issues: [], seconds: 0, error: st ? 'FFmpeg not found' : 'File not found' };
    if (r.ok && st) {
      const before = this.d.store.get(path) ?? { state: null, parts: [] };
      const info: CullInfo = {
        ...before,
        scan: { issues: r.issues, duration: seconds || r.seconds, checked: Date.now(), size: st.size, modified: st.mtimeMs, ...(r.shake ? { shake: r.shake } : {}), ...(r.shakeBy ? { shakeBy: r.shakeBy } : {}) },
      };
      this.d.store.set(path, info);
      this.d.onInfo(path, info);
    } else if (!r.cancelled) {
      this.failed = { path, error: r.error ?? 'Could not check this clip' };
    }
    this.current = null;
    this.abort = null;
    this.fraction = 0;
    this.emit();
    void this.next();
  }
}
