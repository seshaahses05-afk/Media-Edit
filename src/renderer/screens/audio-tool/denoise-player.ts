// The DeNoise window's player: plays the selection from anywhere, cleaned as set now, and a change of
// the settings is heard at once while it plays (the cleaning starts again a moment ahead, with no restart). Bypass
// plays the sound as it was. It also gives the graph the sound at the playhead, before and after.
import { DenoiseStream, NOISE_FFT, type DenoiseOp } from '../../../core/audio/denoise.js';
import { FFT } from '../../../core/audio/fft.js';

type Piece = { channels: Float32Array[]; sampleRate: number; first: number };
export type Settings = Omit<DenoiseOp, 't0' | 't1'>;

const READ = 5;        // seconds read at a time
const AHEAD = 1.0;     // seconds cleaned and queued ahead of the playhead
const STEP = 0.25;     // seconds cleaned per piece
const PRE = 0.2;       // seconds of warm-up before the play point
const HANDOFF = 0.06;  // seconds ahead a change takes over

const WIN = Float64Array.from({ length: NOISE_FFT }, (_x, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / NOISE_FFT));

export class DenoisePlayer {
  private ctx: AudioContext | null = null;
  private sr = 48000;
  private ch = 1;
  /** Sound read so far (screen seconds from rawStart), per channel. */
  private raw: Float32Array[] = [];
  private rawStart = 0;
  /** File seconds of screen time 0 (the selection has no cuts inside it for this purpose). */
  private fileOffset = 0;
  private reading: Promise<void> | null = null;
  private stream: DenoiseStream | null = null;
  private inT = 0;
  private outT = 0;
  private dropUntil = 0;
  private ctxT = 0;
  private anchor = { ctx: 0, t: 0 };
  private sources: AudioBufferSourceNode[] = [];
  /** Cleaned sound queued, for the graph (screen seconds from outStart). */
  private outs: Array<{ t: number; data: Float32Array[] }> = [];
  private timer = 0;
  private gen = 0;
  playing = false;
  pos: number;
  private fft = new FFT(NOISE_FFT);

  constructor(private readonly read: (a: number, b: number) => Promise<Piece | null>, readonly range: [number, number],
    private readonly settings: () => Settings, private readonly bypass: () => boolean, private readonly onEnd: () => void) {
    this.pos = range[0];
  }

  /** Where it is now (screen seconds). */
  now(): number {
    if (!this.playing || !this.ctx) return this.pos;
    return Math.min(this.range[1], this.anchor.t + (this.ctx.currentTime - this.anchor.ctx));
  }

  async play(from = this.pos): Promise<void> {
    this.ctx ??= new AudioContext();
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    this.playing = true;
    await this.startAt(Math.max(this.range[0], Math.min(this.range[1] - 0.05, from)), this.ctx.currentTime + 0.03);
  }

  pause(): void {
    this.pos = this.now();
    this.playing = false;
    this.gen++;
    clearInterval(this.timer);
    for (const s of this.sources) { try { s.stop(); } catch { /* ended */ } }
    this.sources = [];
  }

  seek(t: number): void {
    this.pos = Math.max(this.range[0], Math.min(this.range[1], t));
    if (this.playing) void this.startAt(this.pos, this.ctx!.currentTime + HANDOFF);
  }

  /** The settings (or Bypass) changed: the new sound takes over a moment ahead. */
  changed(): void {
    if (!this.playing || !this.ctx) return;
    const at = this.ctx.currentTime + HANDOFF;
    void this.startAt(this.anchor.t + (at - this.anchor.ctx), at);
  }

  close(): void {
    this.pause();
    void this.ctx?.close();
    this.ctx = null;
  }

  // ---------- Reading ----------

  private get rawEnd(): number { return this.rawStart + (this.raw[0]?.length ?? 0) / this.sr; }

  /** Makes sure the sound from t (with warm-up) is read; drops what is far behind. */
  private async ensure(t: number, until: number): Promise<void> {
    const from = Math.max(this.range[0], t - PRE);
    if (!this.raw.length || from < this.rawStart - 1e-6 || from > this.rawEnd + 0.01) {
      const p = await this.read(from, Math.min(this.range[1], from + READ));
      if (!p) return;
      this.sr = p.sampleRate; this.ch = p.channels.length;
      this.raw = p.channels; this.rawStart = from; this.fileOffset = p.first - from;
    }
    while (this.rawEnd < Math.min(this.range[1], until) - 1e-6) {
      const a = this.rawEnd, p = await this.read(a, Math.min(this.range[1], a + READ));
      if (!p || !p.channels[0].length) break;
      this.raw = this.raw.map((r, c) => { const x = new Float32Array(r.length + p.channels[c].length); x.set(r); x.set(p.channels[c], r.length); return x; });
    }
    // Keep at most 20 s behind.
    const behind = Math.floor((t - PRE - 20 - this.rawStart) * this.sr);
    if (behind > 0) { this.raw = this.raw.map((r) => r.slice(behind)); this.rawStart += behind / this.sr; }
  }

  private slice(a: number, b: number): Float32Array[] {
    const i = Math.max(0, Math.round((a - this.rawStart) * this.sr)), j = Math.max(i, Math.min(this.raw[0]?.length ?? 0, Math.round((b - this.rawStart) * this.sr)));
    return this.raw.map((r) => r.subarray(i, j));
  }

  // ---------- Playing ----------

  private async startAt(t: number, atCtx: number): Promise<void> {
    const gen = ++this.gen;
    await this.ensure(t, t + AHEAD + STEP);
    if (gen !== this.gen || !this.ctx) return;
    for (const s of this.sources) { try { s.stop(Math.max(this.ctx.currentTime, atCtx)); } catch { /* ended */ } }
    this.sources = [];
    const warm = Math.max(this.range[0], t - PRE);
    const op = this.settings();
    this.stream = this.bypass() ? null : new DenoiseStream(this.sr, this.ch, [{ ...op, t0: this.range[0] + this.fileOffset, t1: this.range[1] + this.fileOffset }], Math.round((warm + this.fileOffset) * this.sr));
    this.inT = warm; this.outT = warm; this.dropUntil = t;
    this.ctxT = Math.max(atCtx, this.ctx.currentTime);
    this.anchor = { ctx: this.ctxT, t };
    this.outs = [];
    clearInterval(this.timer);
    this.timer = window.setInterval(() => void this.pump(gen), 60);
    await this.pump(gen);
  }

  private async pump(gen: number): Promise<void> {
    if (gen !== this.gen || !this.ctx || !this.playing) return;
    if (this.now() >= this.range[1] - 0.01) { this.pause(); this.pos = this.range[0]; this.onEnd(); return; }
    while (this.ctxT - this.ctx.currentTime < AHEAD && this.inT < this.range[1] - 1e-6) {
      const b = Math.min(this.range[1], this.inT + STEP);
      if (this.rawEnd < b - 1e-6) { await this.ensure(this.inT, b + READ); if (gen !== this.gen) return; if (this.rawEnd < b - 1e-6) break; }
      const part = this.slice(this.inT, b);
      this.inT = b;
      let out: Float32Array[];
      if (this.stream) {
        const n = part[0].length, inter = new Float32Array(n * this.ch);
        for (let i = 0; i < n; i++) for (let c = 0; c < this.ch; c++) inter[i * this.ch + c] = part[c][i];
        const y = this.stream.push(inter), last = this.inT >= this.range[1] - 1e-6 ? this.stream.finish() : new Float32Array(0);
        const all = new Float32Array(y.length + last.length); all.set(y); all.set(last, y.length);
        const m = all.length / this.ch;
        out = Array.from({ length: this.ch }, (_x, c) => Float32Array.from({ length: m }, (_v, i) => all[i * this.ch + c]));
      } else out = part.map((x) => x.slice());
      this.queue(out);
    }
  }

  /** Queues cleaned sound (its warm-up dropped) right after what is queued. */
  private queue(out: Float32Array[]): void {
    const ctx = this.ctx!;
    let n = out[0]?.length ?? 0, skip = 0;
    const drop = Math.round((this.dropUntil - this.outT) * this.sr);
    if (drop > 0) skip = Math.min(n, drop);
    this.outT += n / this.sr;
    n -= skip;
    if (n <= 0) return;
    const buf = ctx.createBuffer(this.ch, n, this.sr);
    out.forEach((x, c) => buf.copyToChannel(new Float32Array(x.subarray(skip, skip + n)), c));
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start(this.ctxT);
    this.sources.push(src);
    src.onended = () => { this.sources = this.sources.filter((s) => s !== src); };
    const t = this.anchor.t + (this.ctxT - this.anchor.ctx);
    this.outs.push({ t, data: out.map((x) => x.subarray(skip, skip + n)) });
    if (this.outs.length > 24) this.outs.shift();
    this.ctxT += n / this.sr;
  }

  // ---------- The graph ----------

  /** Magnitudes per frequency at the playhead: as it was and as it comes out (null when not playing). */
  spectra(): { orig: Float64Array | null; out: Float64Array | null } {
    if (!this.playing) return { orig: null, out: null };
    const t = this.now();
    const orig = this.mags(this.slice(t - NOISE_FFT / this.sr / 2, t + NOISE_FFT / this.sr / 2));
    const piece = this.outs.find((o) => t >= o.t && t < o.t + o.data[0].length / this.sr);
    let out: Float64Array | null = null;
    if (piece) {
      const i = Math.round((t - piece.t) * this.sr), a = Math.max(0, i - NOISE_FFT / 2);
      out = this.mags(piece.data.map((x) => x.subarray(a, a + NOISE_FFT)));
    }
    return { orig, out };
  }

  private mags(chans: Float32Array[]): Float64Array | null {
    const n = chans[0]?.length ?? 0;
    if (n < NOISE_FFT / 2) return null;
    const re = new Float64Array(NOISE_FFT), im = new Float64Array(NOISE_FFT);
    for (let i = 0; i < Math.min(n, NOISE_FFT); i++) { let s = 0; for (const x of chans) s += x[i]; re[i] = (s / chans.length) * WIN[i]; }
    this.fft.transform(re, im);
    return Float64Array.from({ length: NOISE_FFT / 2 + 1 }, (_x, k) => Math.hypot(re[k], im[k]));
  }
}
