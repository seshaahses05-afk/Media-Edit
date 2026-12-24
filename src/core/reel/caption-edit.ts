// Auto captions in Reel edit: which parts to listen to, the captions made from
// what was heard (replacing the old ones, keeping their look), and one look shared by all captions. Pure.
import { CAPTION_LOOK, captionTexts, linesOnReel, parseSrt } from './captions.js';
import type { ReelPart } from './reel.js';
import { sourceAt } from './source-map.js';
import type { ReelText } from './reel-items.js';

/** A sound heard in a part: from where in its file, `at` seconds into the part, how long, and how loud (0–1). */
export interface CaptionSound { path: string; from: number; at: number; length: number; volume: number; speed?: number; keepPitch?: boolean }

/**
 * One stretch to listen to: a file's, or (`mix`) what the timeline really plays there — the sounds under the
 * part, mixed as the export mixes them — so the captions match what is heard, however the sound was moved or cut.
 */
export interface CaptionJob { file: string; start: number; length: number; mix?: CaptionSound[] }

/** A sound clip as the export lists it (core/edit/sound-tracks.ts mixList). */
type MixSound = { path: string; start: number; offset: number; length: number; volume: number; speed?: number; keepPitch?: boolean };

/** The sounds heard between timeline times a and b, as a caption job needs them. */
export function soundsUnder(sounds: readonly MixSound[], a: number, b: number): CaptionSound[] {
  const out: CaptionSound[] = [];
  for (const s of sounds) {
    const from = Math.max(a, s.start), to = Math.min(b, s.start + s.length), sp = s.speed && s.speed > 0 ? s.speed : 1;
    if (to - from < 0.05 || s.volume <= 0) continue;
    out.push({ path: s.path, from: s.offset + (from - s.start) * sp, at: from - a, length: to - from, volume: s.volume,
      ...(sp !== 1 ? { speed: sp } : {}), ...(sp !== 1 && s.keepPitch === false ? { keepPitch: false } : {}) });
  }
  return out;
}

/**
 * The parts with sound to listen to (photos and silent clips are left out), and which part each one is. With
 * `sounds` (the timeline's) the video's parts listen to what plays there; an added clip to its own file.
 */
export function captionJobs(parts: readonly ReelPart[], source: string, sourceSound: boolean, sounds?: readonly MixSound[]): { jobs: CaptionJob[]; index: number[] } {
  const jobs: CaptionJob[] = [], index: number[] = [];
  parts.forEach((p, i) => {
    if (p.image) return;
    if (p.src) {
      if (!p.hasAudio) return;
      jobs.push({ file: p.src, start: p.start, length: p.end - p.start });
    } else if (sounds) {
      const mix = soundsUnder(sounds, p.start, p.end);
      if (!mix.length) return;
      jobs.push({ file: mix[0].path, start: p.start, length: p.end - p.start, mix });
    } else {
      if (!sourceSound) return;
      jobs.push({ file: source, start: p.start, length: p.end - p.start });
    }
    index.push(i);
  });
  return { jobs, index };
}


/**
 * The texts with new captions: the old captions go, the new ones take their look (if there were any). They have no
 * row yet: core/reel/rows.ts gives them all one row, the first free at their times.
 */
export function withCaptions(texts: readonly ReelText[], parts: readonly ReelPart[], srt: readonly string[], index: readonly number[], font: string): { texts: ReelText[]; added: ReelText[] } {
  const perPart = parts.map((_p, i) => (index.includes(i) ? parseSrt(srt[index.indexOf(i)] ?? '') : null));
  const old = texts.find((t) => t.caption), others = texts.filter((t) => !t.caption);
  const look = old ? Object.fromEntries(CAPTION_LOOK.map((k) => [k, old[k]])) as Partial<ReelText> : {};
  const added = captionTexts(linesOnReel(parts, perPart), font).map(({ row: _r, ...c }) => ({ ...c, ...look, ...(old ? { y: old.y, x: old.x } : {}) }));
  return { texts: [...others, ...added], added };
}

/** A change to one caption: its look goes to every caption, its words, time and place only to it. */
export function editCaption(texts: readonly ReelText[], id: number, change: Partial<ReelText>): ReelText[] {
  const look = Object.fromEntries(Object.entries(change).filter(([k]) => (CAPTION_LOOK as readonly string[]).includes(k))) as Partial<ReelText>;
  return texts.map((t) => (t.id === id ? { ...t, ...change } : t.caption ? { ...t, ...look } : t));
}

// ---------- The Captions row on the Video edit timeline ----------

/** A caption as a block on the video's own clock: from … to (s), and the caption. */
export interface CaptionBlock { id: number; text: string; from: number; to: number }

/** Where each caption sits on the video's clock (a caption in an added clip or photo is left out). */
export function captionBlocks(texts: readonly ReelText[], parts: readonly ReelPart[]): CaptionBlock[] {
  const out: CaptionBlock[] = [];
  for (const t of texts) {
    if (!t.caption) continue;
    const a = sourceAt(parts, t.start), b = sourceAt(parts, t.start + t.length);
    if (!a) continue;
    out.push({ id: t.id, text: t.text, from: a.t, to: Math.max(a.t + 0.05, b ? b.t : a.t + t.length * a.speed) });
  }
  return out.sort((x, y) => x.from - y.from);
}

/** The smallest a caption can be made (s). */
export const MIN_CAPTION = 0.2;

/**
 * A caption moved by `dt` seconds of the video's clock (`edge`: only that end, trimming), kept inside the reel
 * (`reelLen`) and never shorter than MIN_CAPTION. Reel time moves by dt / speed where the part plays faster.
 */
export function nudgeCaption(texts: readonly ReelText[], parts: readonly ReelPart[], id: number, dt: number, edge: 'start' | 'end' | null, reelLen: number): ReelText[] {
  return texts.map((t) => {
    if (t.id !== id) return t;
    const sp = sourceAt(parts, t.start)?.speed ?? 1, d = dt / sp;
    if (edge === 'start') { const s = Math.max(0, Math.min(t.start + t.length - MIN_CAPTION, t.start + d)); return { ...t, start: s, length: t.start + t.length - s }; }
    if (edge === 'end') return { ...t, length: Math.max(MIN_CAPTION, Math.min(reelLen - t.start, t.length + d)) };
    return { ...t, start: Math.max(0, Math.min(reelLen - t.length, t.start + d)) };
  });
}
