// Videos with AAC sound play with their sound without the Playback pack: the
// player gets the original's picture as it is and the sound decoded by Windows' own decoder, through VisaiDecode.exe
// (scripts/decode), a small program of the app's own. The original is only read; nothing is written to disk. Not used
// when the full playback file (the Playback pack) is in: that one plays AAC itself.
import { app } from 'electron';
import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync } from 'node:fs';
import { open, stat, type FileHandle } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { planSwap, readAacFile, type AacFormat, type AacTrack, type SwapPlan } from '../core/media/aac-swap.js';
import { isIsoMedia } from '../shared/media-types.js';

/** Pieces decoded at a time (about a second), and how long a decoder waits for the player before it ends. */
const BATCH = 48, IDLE_MS = 30_000, RUN_IN = 2, KEEP = 64, READ = 256 * 1024;

let helperOverride: string | null = null;
const helper = (): string => helperOverride ?? (app.isPackaged ? join(dirname(process.execPath), 'VisaiDecode.exe') : join(app.getAppPath(), 'build', 'decode', 'VisaiDecode.exe'));
let ready: Promise<boolean> | null = null;
/** Whether Windows can decode AAC here (some Windows "N" editions cannot without the Media Feature Pack). */
export function windowsAac(): Promise<boolean> {
  ready ??= new Promise((res) => {
    if (process.platform !== 'win32' || !existsSync(helper())) { res(false); return; }
    execFile(helper(), ['--check'], { windowsHide: true, timeout: 15_000 }, (err) => res(!err));
  });
  return ready;
}

/** VisaiDecode.exe running for one track: pieces in, samples out, always in order. */
class Decoder {
  private p: ChildProcessWithoutNullStreams;
  private got: Buffer[] = [];
  private size = 0;
  private wake: (() => void) | null = null;
  private ended = false;
  constructor(t: AacTrack) {
    this.p = spawn(helper(), ['aac'], { windowsHide: true, stdio: 'pipe' });
    const end = () => { this.ended = true; this.wake?.(); };
    this.p.on('error', end);
    this.p.on('close', end);
    this.p.stdin.on('error', () => undefined);
    this.p.stderr.resume();
    this.p.stdout.on('data', (b: Buffer) => { this.got.push(b); this.size += b.length; this.wake?.(); });
    const head = Buffer.alloc(12);
    head.writeUInt32LE(t.rate, 0); head.writeUInt32LE(t.channels, 4); head.writeUInt32LE(t.config.length, 8);
    this.p.stdin.write(Buffer.concat([head, t.config]));
  }
  private async take(n: number): Promise<Buffer | null> {
    while (this.size < n) { if (this.ended) return null; await new Promise<void>((r) => { this.wake = r; }); this.wake = null; }
    const all = this.got.length === 1 ? this.got[0] : Buffer.concat(this.got);
    this.got = all.length > n ? [all.subarray(n)] : [];
    this.size -= n;
    return all.subarray(0, n);
  }
  /** Each piece's samples with their format; null once the decoder has gone. */
  async decode(pieces: Uint8Array[]): Promise<Array<{ rate: number; channels: number; pcm: Buffer }> | null> {
    for (const b of pieces) { const n = Buffer.alloc(4); n.writeUInt32LE(b.length); this.p.stdin.write(n); this.p.stdin.write(b); }
    const out: Array<{ rate: number; channels: number; pcm: Buffer }> = [];
    for (let i = 0; i < pieces.length; i++) {
      const h = await this.take(12);
      const pcm = h && await this.take(h.readUInt32LE(8));
      if (!h || !pcm) return null;
      out.push({ rate: h.readUInt32LE(0), channels: h.readUInt32LE(4), pcm });
    }
    return out;
  }
  stop(): void { this.ended = true; this.wake?.(); this.p.stdin.destroy(); this.p.kill(); }
}

async function readAt(fh: FileHandle, at: number, n: number): Promise<Buffer> {
  const b = Buffer.alloc(n);
  let done = 0;
  while (done < n) { const { bytesRead } = await fh.read(b, done, n - done, at + done); if (!bytesRead) break; done += bytesRead; }
  return b.subarray(0, done);
}
async function piecesOf(fh: FileHandle, t: AacTrack, a: number, b: number): Promise<Uint8Array[]> {
  const out: Uint8Array[] = [];
  for (let i = a; i < b;) {
    // Pieces next to each other are read together.
    let j = i + 1;
    while (j < b && t.at[j] === t.at[j - 1] + t.len[j - 1]) j++;
    const from = t.at[i], data = await readAt(fh, from, t.at[j - 1] + t.len[j - 1] - from);
    for (; i < j; i++) out.push(data.subarray(t.at[i] - from, t.at[i] - from + t.len[i]));
  }
  return out;
}

/** The stream's sound, any part of it; one after another is fastest (the decoder goes on where it was). */
class SoundReader {
  private dec: Decoder | null = null;
  private next = -1;
  private idle: NodeJS.Timeout | null = null;
  private held = new Map<number, Buffer | null>();
  constructor(private readonly plan: SwapPlan, private readonly fh: FileHandle) {}

  stop(): void {
    if (this.idle) clearTimeout(this.idle);
    this.dec?.stop();
    this.dec = null;
    this.next = -1;
  }

  /** Windows' decoder gives a piece's samples when the piece after it goes in; after the last, that one goes in again. */
  private async give(dec: Decoder, a: number, b: number): ReturnType<Decoder['decode']> {
    const { track } = this.plan, n = track.at.length, list = await piecesOf(this.fh, track, a, Math.min(b, n));
    if (b > n) list.push((await piecesOf(this.fh, track, n - 1, n))[0]);
    return dec.decode(list);
  }

  private async fill(a: number, b: number): Promise<void> {
    if (this.idle) clearTimeout(this.idle);
    const { track, format } = this.plan;
    if (!this.dec || this.next !== a) {
      this.stop();
      this.dec = new Decoder(track);
      await this.give(this.dec, Math.max(0, a - RUN_IN), a + 1);
    }
    const r = await this.give(this.dec, a + 1, b + 1);
    for (let i = a; i < b; i++) {
      const x = r?.[i - a];
      // A piece that cannot be decoded is silent; the rest stays in step.
      this.held.set(i, x && x.pcm.length && x.rate === format.rate && x.channels === format.channels ? x.pcm : null);
    }
    if (r) this.next = b; else this.stop();
    this.idle = setTimeout(() => this.stop(), IDLE_MS);
    this.idle.unref();
  }

  /** `n` bytes of sound from byte `at`. */
  async read(at: number, n: number): Promise<Buffer> {
    const { plan } = this, fb = plan.frameBytes, out = Buffer.alloc(n);
    const first = plan.pieceAt(Math.floor(at / fb)), last = plan.pieceAt(Math.floor((at + n - 1) / fb));
    for (const k of this.held.keys()) if (k < first || k > last) this.held.delete(k);
    let from = first;
    while (from <= last && this.held.has(from)) from++;
    if (from <= last) await this.fill(from, last + 1);
    for (let k = first; k <= last; k++) {
      const pcm = this.held.get(k);
      if (!pcm) continue;
      // Where this piece lies in what was asked for.
      const p = plan.start(k) * fb - at, a = Math.max(0, p), b = Math.min(n, p + pcm.length);
      if (b > a) pcm.copy(out, a, a - p, b - p);
    }
    return out;
  }
}

/** Bytes `start`–`end` (both included) of the stream. */
export function swappedStream(path: string, plan: SwapPlan, start: number, end: number): ReadableStream<Uint8Array> {
  let fh: FileHandle | null = null, sound: SoundReader | null = null, pos = start, closed = false;
  const done = () => { closed = true; sound?.stop(); const f = fh; fh = null; void f?.close().catch(() => undefined); };
  const pcmMost = BATCH * plan.format.samples * plan.frameBytes;
  return new ReadableStream<Uint8Array>({
    async pull(ctrl) {
      try {
        const part = pos <= end ? plan.partAt(pos) : null;
        if (!part) { done(); ctrl.close(); return; }
        if (!fh) { const f = await open(path, 'r'); if (closed) { await f.close(); return; } fh = f; sound = new SoundReader(plan, f); }
        const want = Math.min(part.size, end - pos + 1, part.pcm >= 0 ? pcmMost : READ);
        const b = part.pcm >= 0 ? await sound!.read(part.pcm, want)
          : part.file >= 0 ? await readAt(fh, part.file, want) : plan.head.subarray(pos, pos + want);
        if (closed) return;
        if (!b.length) { done(); ctrl.error(new Error('The file ended early.')); return; }
        pos += b.length;
        ctrl.enqueue(new Uint8Array(b.buffer, b.byteOffset, b.byteLength));
      } catch (e) {
        if (closed) return;
        done();
        ctrl.error(e);
      }
    },
    cancel() { done(); },
  }, { highWaterMark: 2 * READ, size: (c) => c.byteLength });
}

async function tryFormat(fh: FileHandle, t: AacTrack): Promise<AacFormat | null> {
  const d = new Decoder(t);
  try {
    const r = await d.decode(await piecesOf(fh, t, 0, Math.min(12, t.at.length)));
    const x = r?.filter((o) => o.pcm.length).pop();
    return x && x.rate && x.channels ? { rate: x.rate, channels: x.channels, samples: x.pcm.length / (x.channels * 2) } : null;
  } finally { d.stop(); }
}

type Answer = SwapPlan | 'no-aac' | 'cannot';
const known = new Map<string, { stamp: string; answer: Promise<Answer> }>();

async function make(path: string, size: number): Promise<Answer> {
  const fh = await open(path, 'r');
  try {
    const f = await readAacFile({ size, read: (at, n) => readAt(fh, at, Math.max(0, Math.min(n, size - at))) });
    if (typeof f === 'string') return f;
    if (!await windowsAac()) return 'cannot';
    const format = f.track.format ?? await tryFormat(fh, f.track);
    return (format && planSwap(f, format)) || 'cannot';
  } finally { await fh.close(); }
}

/** How this file's sound is given to the player: a plan, or 'no-aac' (as it is), or 'cannot' (it would be silent). */
export async function aacPlan(path: string): Promise<Answer> {
  if (!isIsoMedia(path)) return 'no-aac';
  const st = await stat(path).catch(() => null);
  if (!st?.isFile()) return 'no-aac';
  const key = path.toLowerCase(), stamp = `${st.size}:${st.mtimeMs}`, had = known.get(key);
  known.delete(key);
  const entry = had?.stamp === stamp ? had : { stamp, answer: make(path, st.size).catch((): Answer => 'cannot') };
  known.set(key, entry);
  if (known.size > KEEP) known.delete(known.keys().next().value!);
  return entry.answer;
}
