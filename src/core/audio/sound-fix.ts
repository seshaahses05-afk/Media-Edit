// A clip's sound fixed in the Audio tool from an editor: what was done to it, so
// Edit audio again reopens it to change or undo. The clip plays the fixed sound (a lossless file the app keeps in its
// own folder); `orig` is the file it came from, `base` a copy of it with pasted sound in, if Paste was used. The length
// never changes, so the clip's place and trim stay right. Pure; tested.
import { cleanDenoise, type DenoiseOp } from './denoise.js';
import { cleanEdits, type SpecEdit } from './spectral-edit.js';
import { NO_FADE, type Fade } from './fades.js';

export interface SoundFix { orig: string; base?: string; edits: SpecEdit[]; denoise: DenoiseOp[]; fin: Fade; fout: Fade }

/** Anything done to the sound at all. */
export const fixChanged = (f: SoundFix): boolean => !!(f.base || f.edits.length || f.denoise.length || f.fin.len || f.fout.len);

function fadeFrom(raw: unknown): Fade {
  const f = (raw ?? {}) as Partial<Fade>;
  const fin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
  return fin(f.len) && f.len > 0 ? { len: Math.min(3600, f.len), curve: fin(f.curve) ? Math.max(-2, Math.min(2, Math.round(f.curve))) : 0 } : { ...NO_FADE };
}

/** A saved fix read back (undefined when malformed or empty). */
export function fixFromSaved(raw: unknown): SoundFix | undefined {
  const r = (raw ?? null) as Record<string, unknown> | null;
  if (!r || typeof r.orig !== 'string') return undefined;
  const f: SoundFix = {
    orig: r.orig, ...(typeof r.base === 'string' ? { base: r.base } : {}),
    edits: cleanEdits(r.edits), denoise: cleanDenoise(r.denoise), fin: fadeFrom(r.fin), fout: fadeFrom(r.fout),
  };
  return fixChanged(f) ? f : undefined;
}
