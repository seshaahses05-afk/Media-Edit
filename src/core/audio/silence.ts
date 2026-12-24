// Remove silence: the quiet stretches of a loudness envelope (core/sync/envelope.ts).
// Quiet = softer than the file's own speaking level by the slider's amount, for long enough; a little sound is kept
// at each end next to words. One Gentle (0) … Strong (1) setting: Gentle keeps short pauses, Strong removes almost
// every pause. Also the stretches kept, and several envelopes heard together (Split screen). Pure; tested.
import type { Envelope } from '../../shared/types.js';

export interface Span { start: number; end: number }

/** The slider's setting as numbers: how much softer than speech (dB), the shortest pause (s), sound kept (s). */
export function silenceParams(strength: number): { dropDb: number; minLen: number; pad: number } {
  const s = Math.max(0, Math.min(1, strength)), mix = (a: number, b: number) => a + (b - a) * s;
  return { dropDb: mix(30, 16), minLen: mix(1.2, 0.3), pad: mix(0.25, 0.08) };
}

/** A sound shorter than this between two pauses is a click, not a word. */
const BLIP = 0.08;
/** The envelope is smoothed over this (s), so the dips between syllables are not taken for pauses. */
const SMOOTH = 0.03;

/** The file's speaking level: the loudness reached 10 % of the time. */
export function speakingLevel(values: ArrayLike<number>): number {
  if (!values.length) return 0;
  const sorted = Float32Array.from(values).sort();
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9))];
}

function smooth(values: ArrayLike<number>, n: number): Float32Array {
  const out = new Float32Array(values.length), half = Math.floor(n / 2);
  let sum = 0, from = 0, to = 0;
  for (let i = 0; i < values.length; i++) {
    while (to < values.length && to <= i + half) sum += values[to++];
    while (from < i - half) sum -= values[from++];
    out[i] = sum / (to - from);
  }
  return out;
}

/** Runs of quiet samples as [first, last + 1) sample indexes, with clicks between them taken as quiet. */
function quietRuns(v: Float32Array, limit: number, blip: number): Array<[number, number]> {
  const runs: Array<[number, number]> = [];
  let start = -1;
  for (let i = 0; i <= v.length; i++) {
    const quiet = i < v.length && v[i] < limit;
    if (quiet && start < 0) start = i;
    if (!quiet && start >= 0) {
      const last = runs[runs.length - 1];
      if (last && start - last[1] < blip) last[1] = i; else runs.push([start, i]);
      start = -1;
    }
  }
  return runs;
}

/** An envelope made ready for finding silences: smoothed, with its speaking level (that of the whole file). */
export interface Loudness { rate: number; values: Float32Array; level: number }

export function loudness(env: Envelope): Loudness {
  const values = smooth(env.values, Math.max(1, Math.round(SMOOTH * env.rate)));
  return { rate: env.rate, values, level: speakingLevel(values) };
}

/**
 * The silent stretches between `from` and `to` (s, the envelope's own clock): quiet for at least the slider's
 * shortest pause, each end moved in by the sound kept — except at `from` / `to`, where no word is cut.
 */
export function findSilences(l: Loudness, strength: number, from = 0, to = l.values.length / l.rate): Span[] {
  const { dropDb, minLen, pad } = silenceParams(strength), rate = l.rate;
  const a = Math.max(0, Math.floor(from * rate)), b = Math.min(l.values.length, Math.ceil(to * rate));
  if (b - a < 2) return [];
  if (l.level <= 0) return [{ start: from, end: to }];
  const v = l.values.subarray(a, b), out: Span[] = [];
  for (const [i, j] of quietRuns(v, l.level * 10 ** (-dropDb / 20), Math.round(BLIP * rate))) {
    if ((j - i) / rate < minLen) continue;
    const s = i === 0 ? from : (a + i) / rate + pad, e = j === v.length ? to : (a + j) / rate - pad;
    if (e - s >= 0.1) out.push({ start: Math.max(from, s), end: Math.min(to, e) });
  }
  return out;
}

/** What is kept: `from` … `to` less the silences (in order, not overlapping). */
export function keptSpans(silences: readonly Span[], from: number, to: number): Span[] {
  const out: Span[] = [];
  let at = from;
  for (const s of [...silences].sort((x, y) => x.start - y.start)) {
    if (s.start > at + 1e-6) out.push({ start: at, end: Math.min(to, s.start) });
    at = Math.max(at, s.end);
  }
  if (to > at + 1e-6) out.push({ start: at, end: to });
  return out.filter((k) => k.end - k.start > 1e-6);
}

export const spansLength = (list: readonly Span[]) => list.reduce((s, x) => s + Math.max(0, x.end - x.start), 0);

/**
 * Several sounds heard together, on one clock: each envelope scaled to its own speaking level, placed at its
 * `offset` (the shared time of its file's start), and the loudest of them taken at each moment. `span`: only there
 * on the shared clock is it heard (a clip trimmed on a timeline); `gain`: its volume (1 = as recorded); `speed`: its
 * file plays this many times as fast (`offset` is then where its file's start would be at that speed). Where no
 * sound plays, it is quiet.
 */
export function combineEnvelopes(list: ReadonlyArray<{ env: Envelope; offset: number; span?: Span; gain?: number; speed?: number }>, rate: number, from: number, to: number): Envelope {
  const n = Math.max(0, Math.round((to - from) * rate)), values = new Float32Array(n);
  for (const { env, offset, span, gain = 1, speed = 1 } of list) {
    const level = speakingLevel(env.values) / gain;
    if (!(level > 0) || !Number.isFinite(level)) continue;
    const a = span ? Math.max(0, Math.ceil((span.start - from) * rate)) : 0, b = span ? Math.min(n, Math.ceil((span.end - from) * rate)) : n;
    for (let i = a; i < b; i++) {
      const k = Math.floor((from + i / rate - offset) * speed * env.rate);
      if (k >= 0 && k < env.values.length) values[i] = Math.max(values[i], env.values[k] / level);
    }
  }
  return { rate, values };
}
