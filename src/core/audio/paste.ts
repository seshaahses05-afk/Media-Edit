// Copy and Paste in the Audio tool: one change to a stream of interleaved samples —
// Copy keeps only a stretch; Paste puts the copied sound in at a point (the sound after it moves later), or for a
// video writes it over the sound there (the length stays with the picture); Mix Paste lays it over what is there;
// Reverse plays a stretch backwards. Times are in seconds of the stream. Pure; tested.

export type PasteOp =
  | { kind: 'range'; from: number; to: number }
  | { kind: 'insert'; at: number }
  | { kind: 'replace'; at: number }
  | { kind: 'mix'; at: number; gain: number }
  | { kind: 'reverse'; from: number; to: number };

/** The copied sound is kept in memory; up to this long. */
export const CLIP_MAX = 10 * 60;

export class PasteStream {
  /** Stream frames passed so far, and clip frames written so far. */
  private pos = 0;
  private clipPos = 0;
  private readonly at: number;
  private readonly clipFrames: number;
  private readonly to: number;
  /** Reverse: the stretch held until it has all arrived. */
  private held: Float32Array[] = [];

  constructor(sampleRate: number, private readonly channels: number, private readonly op: PasteOp, private readonly clip: Float32Array = new Float32Array(0)) {
    const span = op.kind === 'range' || op.kind === 'reverse';
    this.at = Math.round((span ? op.from : op.at) * sampleRate);
    this.to = span ? Math.round(op.to * sampleRate) : 0;
    this.clipFrames = Math.floor(clip.length / channels);
  }

  /** The held stretch, back to front (each frame's channels stay in order). */
  private reversed(): Float32Array {
    const C = this.channels, all = new Float32Array(this.held.reduce((n, h) => n + h.length, 0));
    let o = 0;
    for (const h of this.held) { all.set(h, o); o += h.length; }
    this.held = [];
    const frames = all.length / C, out = new Float32Array(all.length);
    for (let f = 0; f < frames; f++) for (let c = 0; c < C; c++) out[f * C + c] = all[(frames - 1 - f) * C + c];
    return out;
  }

  push(chunk: Float32Array): Float32Array[] {
    const C = this.channels, n = chunk.length / C, a = this.pos, b = a + n;
    this.pos = b;
    const op = this.op;
    if (op.kind === 'range') {
      const s = Math.max(a, this.at), e = Math.min(b, this.to);
      return e > s ? [chunk.subarray((s - a) * C, (e - a) * C)] : [];
    }
    if (op.kind === 'reverse') {
      const s = Math.max(a, this.at), e = Math.min(b, this.to);
      if (e <= s) return [chunk];
      const out: Float32Array[] = [];
      if (s > a) out.push(chunk.subarray(0, (s - a) * C));
      this.held.push(chunk.slice((s - a) * C, (e - a) * C));
      if (e === this.to) out.push(this.reversed());
      if (e < b) out.push(chunk.subarray((e - a) * C));
      return out;
    }
    if (op.kind === 'insert') {
      if (this.at < a || this.at >= b) return [chunk];
      const cut = (this.at - a) * C;
      this.clipPos = this.clipFrames;
      return [chunk.subarray(0, cut), this.clip, chunk.subarray(cut)];
    }
    // Replace and mix: the clip's samples where it lies over this chunk.
    const s = Math.max(a, this.at), e = Math.min(b, this.at + this.clipFrames);
    if (e <= s) return [chunk];
    const out = chunk.slice(), g = op.kind === 'mix' ? op.gain : 0;
    for (let f = s; f < e; f++) {
      for (let c = 0; c < C; c++) {
        const i = (f - a) * C + c, v = this.clip[(f - this.at) * C + c];
        out[i] = op.kind === 'mix' ? out[i] + g * v : v;
      }
    }
    return [out];
  }

  /** End of the stream: a paste at (or past) the very end still goes in. */
  finish(): Float32Array[] {
    // A stretch to reverse that reaches past the end is let out now.
    if (this.held.length) return [this.reversed()];
    if (this.op.kind === 'insert' && this.clipPos < this.clipFrames && this.at >= this.pos) {
      this.clipPos = this.clipFrames;
      return [this.clip];
    }
    return [];
  }
}

/** How long the sound is after the change (s), from its length before and the clip's. */
export function lengthAfter(op: PasteOp, before: number, clip: number): number {
  if (op.kind === 'range') return Math.max(0, Math.min(before, op.to) - Math.max(0, op.from));
  if (op.kind === 'reverse') return before;
  return op.kind === 'insert' ? before + clip : before;
}
