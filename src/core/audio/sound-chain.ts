// The Audio tool's changes to a stream of sound, in order: spectral edits, DeNoise, cut-out
// time, then one Copy / Paste change. Used when saving a new file and when the working copy is made. Pure.
import { DenoiseStream, type DenoiseOp } from './denoise.js';
import { PasteStream, type PasteOp } from './paste.js';
import { EditStream, type SpecEdit } from './spectral-edit.js';
import { CutFilter, type Cut } from './timeline.js';

export interface ChainSpec { edits: SpecEdit[]; denoise: DenoiseOp[]; cuts: Cut[]; paste?: { op: PasteOp; clip: Float32Array } | null }

export class SoundChain {
  private readonly edit: EditStream;
  private readonly noise: DenoiseStream;
  private readonly cut: CutFilter;
  private readonly paste: PasteStream | null;

  constructor(sampleRate: number, channels: number, spec: ChainSpec) {
    this.edit = new EditStream(sampleRate, channels, spec.edits);
    this.noise = new DenoiseStream(sampleRate, channels, spec.denoise);
    this.cut = new CutFilter(spec.cuts, sampleRate, channels);
    this.paste = spec.paste ? new PasteStream(sampleRate, channels, spec.paste.op, spec.paste.clip) : null;
  }

  push(chunk: Float32Array): Float32Array[] { return this.after(this.edit.push(chunk), false); }

  finish(): Float32Array[] { return this.after(this.edit.finish(), true); }

  private after(edited: Float32Array[], end: boolean): Float32Array[] {
    const cleaned = edited.map((c) => this.noise.push(c));
    if (end) cleaned.push(this.noise.finish());
    const kept = cleaned.map((c) => this.cut.push(c)).filter((c) => c.length);
    if (!this.paste) return kept;
    const out = kept.flatMap((c) => this.paste!.push(c));
    if (end) out.push(...this.paste.finish());
    return out.filter((c) => c.length);
  }
}
