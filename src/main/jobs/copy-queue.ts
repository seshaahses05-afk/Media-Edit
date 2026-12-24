// Editing copies: in Light mode heavy videos get a small copy for the preview, made one at a time in
// the background by the user's FFmpeg at a low priority. Copies and their list live in the app's own folder; the
// original is only read. The app:// handler asks `copyFor` which file to play.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, statfsSync, writeFileSync } from 'node:fs';
import { constants, setPriority } from 'node:os';
import { join } from 'node:path';
import { copiesToDrop, copyArgs, needsCopy, type CopyEntry, type CopyStatus } from '../../core/perf/copies.js';
import { canPreviewNatively } from '../../shared/media-types.js';


export interface CopyQueueDeps {
  root: string;
  ffmpeg(): Promise<string | null>;
  info(path: string): Promise<{ width?: number; height?: number; codec?: string; duration?: number } | null>;
  light(): boolean;
  onChange(s: CopyStatus): void;
}

/** Leave at least this much free on the drive. */
const MIN_FREE = 2 * 1024 ** 3;

type Entry = CopyEntry & { src: string };

export class CopyQueue {
  private index: Record<string, Entry> = {};
  private waiting: Array<{ path: string; duration: number }> = [];
  private current: { path: string; fraction: number; stop: () => void } | null = null;
  private failed = new Set<string>();
  private paused = false;
  private saveTimer: NodeJS.Timeout | null = null;

  constructor(private readonly d: CopyQueueDeps) {
    mkdirSync(d.root, { recursive: true });
    try { this.index = JSON.parse(readFileSync(this.listFile(), 'utf8')) as Record<string, Entry>; } catch { this.index = {}; }
    for (const [k, e] of Object.entries(this.index)) if (!existsSync(join(d.root, e.file))) delete this.index[k];
  }

  private listFile(): string { return join(this.d.root, 'copies.json'); }
  private save(): void { writeFileSync(this.listFile(), JSON.stringify(this.index)); }

  /** A copy belongs to one version of a file: its path, size and time changed. */
  private keyOf(path: string): string | null {
    try {
      const st = statSync(path);
      return createHash('sha1').update(`${path.toLowerCase()}|${st.size}|${st.mtimeMs}`).digest('hex').slice(0, 24);
    } catch { return null; }
  }

  /** The copy to play instead of `path` (Light mode on and a copy made), or null for the original. */
  /** The ready copy of this video whether Light mode is on or not (the check reads it); null when none. */
  readyCopy(path: string): string | null {
    const key = this.keyOf(path), e = key ? this.index[key] : undefined;
    if (!e) return null;
    const file = join(this.d.root, e.file);
    return existsSync(file) ? file : null;
  }

  copyFor(path: string): string | null {
    if (!this.d.light()) return null;
    const key = this.keyOf(path), e = key ? this.index[key] : undefined;
    if (!e) return null;
    const file = join(this.d.root, e.file);
    if (!existsSync(file)) { delete this.index[key!]; return null; }
    e.lastUsed = Date.now();
    // Which copies were used last decides which go first; written now and then, not at every request.
    if (!this.saveTimer) this.saveTimer = setTimeout(() => { this.saveTimer = null; this.save(); }, 5000);
    return file;
  }

  /** A file the app changed in place (its rotation flag): its copy shows the old picture, so it is dropped. */
  forget(path: string): void {
    let gone = false;
    for (const [k, e] of Object.entries(this.index)) {
      if (e.src?.toLowerCase() !== path.toLowerCase()) continue;
      rmSync(join(this.d.root, e.file), { force: true });
      delete this.index[k];
      gone = true;
    }
    this.failed.delete(path.toLowerCase());
    if (gone) { this.save(); this.emit(path); }
  }

  status(path: string): CopyStatus {
    const same = (a: string) => a.toLowerCase() === path.toLowerCase();
    if (this.current && same(this.current.path)) return { path, state: 'making', fraction: this.current.fraction };
    if (this.waiting.some((w) => same(w.path))) return { path, state: 'waiting', fraction: 0 };
    const key = this.keyOf(path);
    if (key && this.index[key]) return { path, state: 'ready', fraction: 1 };
    return { path, state: this.failed.has(path.toLowerCase()) ? 'failed' : 'none', fraction: 0 };
  }

  /** A video opened for editing: a copy is made when Light mode is on and the video is heavy. */
  async want(path: string): Promise<CopyStatus> {
    const now = this.status(path);
    if (!this.d.light() || now.state !== 'none') return now;
    const v = await this.d.info(path);
    if (!v || !needsCopy(v, canPreviewNatively(path))) return now;
    this.waiting.push({ path, duration: v.duration ?? 0 });
    this.emit(path);
    void this.next();
    return this.status(path);
  }

  /** Waits while an export or Auto captions run (step 3), then goes on. */
  pause(on: boolean): void {
    this.paused = on;
    if (!on) void this.next();
  }

  usage(): { bytes: number; count: number } {
    const list = Object.values(this.index);
    return { bytes: list.reduce((a, e) => a + e.bytes, 0), count: list.length };
  }

  /** Settings › Delete editing copies: all of them, and the one being made is stopped. */
  clear(): void {
    this.waiting = [];
    this.current?.stop();
    for (const e of Object.values(this.index)) rmSync(join(this.d.root, e.file), { force: true });
    this.index = {};
    this.save();
  }

  private emit(path: string): void { this.d.onChange(this.status(path)); }

  private async next(): Promise<void> {
    if (this.current || this.paused || !this.waiting.length) return;
    const { path, duration } = this.waiting.shift()!;
    const ff = await this.d.ffmpeg(), key = this.keyOf(path);
    let free = Infinity;
    try { const s = statfsSync(this.d.root); free = s.bavail * s.bsize; } catch { /* unknown: go on */ }
    if (!ff || !key || free < MIN_FREE) { this.failed.add(path.toLowerCase()); this.emit(path); void this.next(); return; }
    const file = `${key}.mp4`, part = join(this.d.root, `${key}.part.mp4`);
    const p = spawn(ff, copyArgs(path, part), { windowsHide: true });
    // The PC stays usable: the copy only gets time the user is not using.
    try { if (p.pid) setPriority(p.pid, constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* not allowed: normal priority */ }
    let stopped = false;
    this.current = { path, fraction: 0, stop: () => { stopped = true; p.kill(); } };
    this.emit(path);
    let last = 0;
    p.stdout.on('data', (b: Buffer) => {
      const m = /out_time_us=(\d+)/.exec(b.toString());
      if (!m || !duration || !this.current) return;
      this.current.fraction = Math.min(1, Number(m[1]) / 1e6 / duration);
      if (Date.now() - last > 500) { last = Date.now(); this.emit(path); }
    });
    p.stderr.resume();
    const code = await new Promise<number | null>((res) => { p.on('close', res); p.on('error', () => res(-1)); });
    this.current = null;
    if (code === 0 && !stopped && existsSync(part)) {
      renameSync(part, join(this.d.root, file));
      const bytes = statSync(join(this.d.root, file)).size;
      for (const old of copiesToDrop(Object.values(this.index), undefined, bytes)) {
        rmSync(join(this.d.root, old.file), { force: true });
        delete this.index[old.key];
      }
      this.index[key] = { key, file, bytes, lastUsed: Date.now(), src: path };
      this.save();
    } else {
      rmSync(part, { force: true });
      if (!stopped) this.failed.add(path.toLowerCase());
    }
    this.emit(path);
    void this.next();
  }
}
