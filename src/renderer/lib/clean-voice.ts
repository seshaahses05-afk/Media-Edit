// Clean voice: one click in an editor — the quietest half-second of the clip's sound
// is found by itself, the noise print is taken there and DeNoise (40 %) is added to the clip's sound fix, so
// Edit audio can change or undo it later. The fixed sound is written by the user's FFmpeg into the app's folder.
import { noisePrint } from '../../core/audio/denoise.js';
import { NO_FADE } from '../../core/audio/fades.js';
import type { SoundFix } from '../../core/audio/sound-fix.js';
import { api } from '../api.js';
import { toast } from '../components/modal.js';
import { fileLoudness } from './file-loudness.js';
import { ffmpeg } from './ffmpeg-state.js';

const WINDOW = 0.5;
export const CLEAN_AMOUNT = 0.4;

/** The start of the quietest WINDOW in [from, to] (file seconds) that is not plain digital silence, or null. */
export function quietest(values: Float32Array, rate: number, from: number, to: number): number | null {
  const n = Math.round(WINDOW * rate), a = Math.max(0, Math.floor(from * rate)), b = Math.min(values.length, Math.ceil(to * rate));
  if (b - a < n) return null;
  let peak = 0;
  for (let i = a; i < b; i++) peak = Math.max(peak, values[i]);
  let sum = 0, best = Infinity, at = -1;
  for (let i = a; i < b; i++) {
    sum += values[i];
    if (i - a >= n) sum -= values[i - n];
    const mean = sum / n;
    if (i - a >= n - 1 && mean > peak * 1e-4 && mean < best) { best = mean; at = i - n + 1; }
  }
  return at < 0 ? null : at / rate;
}

/** The clip's sound (`orig`, with its fix if any) cleaned between `from` and `to` (file seconds): the new sound and fix. */
export async function cleanVoice(orig: string, fix: SoundFix | undefined, from: number, to: number): Promise<{ path: string; fix: SoundFix } | null> {
  if (!ffmpeg().found) { toast('Install FFmpeg to use this feature.', 2600); return null; }
  toast('Listening for the noise…', 4000);
  const l = await fileLoudness(fix?.base ?? orig);
  const at = l ? quietest(l.values, l.rate, from, to) : null;
  if (!l || at === null) { toast('No quiet moment was found to learn the noise from.', 2800); return null; }
  const r = await denoiseFrom(orig, fix, at);
  if (r) toast('Voice cleaned (Ctrl+Z to undo).', 2600);
  return r;
}

/**
 * DeNoise (40 %) over the whole of the clip's sound, the noise print taken at `at` (file seconds, half a second): the
 * new sound and fix, or null (with a message). Also used for every camera at one quiet moment.
 */
export async function denoiseFrom(orig: string, fix: SoundFix | undefined, at: number): Promise<{ path: string; fix: SoundFix } | null> {
  const input = fix?.base ?? orig, l = await fileLoudness(input);
  const pcm = l ? await api.audioPcm(input, Math.max(0, at), WINDOW, 1).catch(() => null) : null;
  const samples = pcm ? Float32Array.from(pcm.data, (v) => v / 32768) : null;
  const print = samples ? noisePrint([samples], pcm!.sampleRate) : null;
  if (!l || !print) { toast('The sound could not be read.', 2600); return null; }
  const seconds = l.values.length / l.rate;
  const next: SoundFix = {
    ...(fix ?? { orig, edits: [], denoise: [], fin: { ...NO_FADE }, fout: { ...NO_FADE } }),
    denoise: [...(fix?.denoise ?? []), { t0: 0, t1: seconds, print, amount: CLEAN_AMOUNT }],
  };
  const r = await api.soundFix({ fix: next, seconds });
  if (!r.ok || !r.path || !r.fix) { toast(r.error ?? 'FFmpeg could not write the sound.', 3200); return null; }
  return { path: r.path, fix: r.fix };
}
