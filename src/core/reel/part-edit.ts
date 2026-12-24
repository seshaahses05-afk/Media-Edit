// Each Cut part's own edits: a shape (Original as filmed, Reel 9:16, Post 4:5,
// Square) and a reel made in the Reel edit page for that part only. Also the reel itself, its saved form and the
// export fields made from it, shared with the Reframe tab's one reel. Pure.
import { kindOf } from '../../shared/media-types.js';
import { newItemId } from './reel-items.js';
import { partLength, partStart, partsFromSaved, reelFromRange, type ReelPart } from './reel.js';
import { lookFromSaved, NO_LOOK, type ReelLook } from './look.js';
import { musicFromSaved, stickersFromSaved, textsFromSaved, type ReelMusic, type ReelSticker, type ReelText } from './reel-items.js';
import { layersFromSaved, type ReelLayer } from './reel-layer.js';
import { oldRows, settleRows } from './rows.js';
import type { ExportRequest, VideoMarks } from '../../shared/types.js';

/**
 * A reel: its parts, look, music, texts and stickers, the video sound's volume, and the cover frame; also
 * its layers and the main video's row among the free rows (core/reel/rows.ts).
 */
export interface ReelState {
  parts: ReelPart[]; look: ReelLook; music: ReelMusic[]; texts: ReelText[]; stickers: ReelSticker[]; videoVolume: number;
  layers: ReelLayer[]; mainRow: number;
  /** Cover picture: the reel time of the chosen frame, or null. */
  cover: number | null;
}

export type PartShape = 'original' | '9:16' | '4:5' | '1:1';
export interface PartEdit { shape: PartShape; reel: ReelState }

export const SHAPES: Array<[PartShape, string]> = [['original', 'Original'], ['9:16', 'Reel 9:16'], ['4:5', 'Post 4:5'], ['1:1', 'Square']];

/** A part's first reel: its In to Out as one piece, nothing added. */
export function freshPartReel(inS: number, outS: number): ReelState {
  return { parts: reelFromRange(inS, outS), look: { ...NO_LOOK }, music: [], texts: [], stickers: [], layers: [], mainRow: 0, videoVolume: 1, cover: null };
}

export function copyReel(r: ReelState): ReelState {
  return {
    parts: r.parts.map((p) => ({ ...p, ...(p.trans ? { trans: { ...p.trans } } : {}) })), look: { ...r.look }, music: r.music.map((m) => ({ ...m })),
    texts: r.texts.map((t) => ({ ...t })), stickers: r.stickers.map((k) => ({ ...k })), videoVolume: r.videoVolume, cover: r.cover,
    layers: r.layers.map((l) => ({ ...l, ...(l.place ? { place: { ...l.place } } : {}) })), mainRow: r.mainRow,
  };
}

/** A saved reel read back (null when it has no parts). */
export function reelFromSaved(raw: unknown, duration: number): ReelState | null {
  const m = raw as { parts?: unknown; look?: unknown; music?: unknown; texts?: unknown; stickers?: unknown; layers?: unknown; mainRow?: unknown; cover?: unknown; videoVolume?: unknown } | null;
  if (!m) return null;
  const parts = partsFromSaved(m.parts, duration || 1e7);
  if (!parts.length) return null;
  // A sound file added as a layer in an older project is music (it has no picture to lay).
  const all = layersFromSaved(m.layers), heard = all.filter((l) => !l.image && kindOf(l.path.split(/[\\/]/).pop() ?? l.path) === 'audio');
  const r: ReelState = {
    parts, look: lookFromSaved(m.look), texts: textsFromSaved(m.texts), stickers: stickersFromSaved(m.stickers),
    music: [...musicFromSaved(m.music), ...heard.map((l) => ({ id: newItemId(), path: l.path, name: l.path.split(/[\\/]/).pop() ?? l.path, start: l.start, offset: l.offset, length: l.length, fileDur: l.fileDur, volume: l.volume, fadeIn: 0, fadeOut: 0 }))],
    layers: all.filter((l) => !heard.includes(l)), mainRow: typeof m.mainRow === 'number' && Number.isFinite(m.mainRow) ? Math.max(0, Math.round(m.mainRow)) : 0,
    cover: typeof m.cover === 'number' && Number.isFinite(m.cover) ? Math.max(0, m.cover) : null,
    videoVolume: typeof m.videoVolume === 'number' && Number.isFinite(m.videoVolume) ? Math.min(2, Math.max(0, m.videoVolume)) : 1,
  };
  // A reel saved before free rows keeps its old look; a newer one only has its rows made right.
  return { ...r, ...(typeof m.mainRow === 'number' ? settleRows(r) : oldRows(r)) };
}

/** The reel as saved with the video (ids are made again when it is read). */
export function reelToSaved(r: ReelState): NonNullable<VideoMarks['reel']> {
  return {
    parts: r.parts.map(({ id: _id, ...p }) => p), look: { ...r.look },
    music: r.music.map(({ id: _id, name: _n, ...m }) => m), texts: r.texts.map(({ id: _id, ...t }) => t), videoVolume: r.videoVolume,
    stickers: r.stickers.map(({ id: _id, ...k }) => k), cover: r.cover,
    layers: r.layers.map(({ id: _id, ...l }) => l), mainRow: r.mainRow,
  };
}

/** A part's saved edits read back; unknown shapes become Original. */
export function partEditFromSaved(raw: unknown, duration: number): PartEdit | undefined {
  const e = raw as { shape?: unknown; reel?: unknown } | null;
  const reel = e ? reelFromSaved(e.reel, duration) : null;
  if (!reel) return undefined;
  return { shape: SHAPES.some(([s]) => s === e!.shape) ? e!.shape as PartShape : 'original', reel };
}

/** The reel's fields of an export request (texts and stickers are made into pictures when exporting). */
export function reelFields(reel: ReelState): Pick<ExportRequest, 'segments'> & { reel: NonNullable<ExportRequest['reel']> } {
  return {
    segments: reel.parts.map((p) => ({ start: p.start, end: p.end })),
    reel: {
      speeds: reel.parts.map((p) => p.speed), look: { ...reel.look }, videoVolume: reel.videoVolume,
      // An added clip with its sound fixed is seen without its own sound; the fixed sound is mixed in at its time.
      clips: reel.parts.map((p) => (p.src ? { path: p.src, image: !!p.image, hasAudio: !!p.hasAudio && !p.sound, ...(p.place ? { place: { ...p.place } } : {}) } : null)),
      // A video layer's own sound is mixed in like music.
      music: [...reel.music.map((m) => ({ path: m.path, start: m.start, offset: m.offset, length: m.length, volume: m.volume / 100, fadeIn: m.fadeIn, fadeOut: m.fadeOut })),
        ...reel.parts.flatMap((p, i) => (p.sound ? [{ path: p.sound.path, start: partStart(reel.parts, i), offset: p.start, length: partLength(p), volume: reel.videoVolume, fadeIn: 0, fadeOut: 0, speed: p.speed }] : [])),
        ...reel.layers.filter((l) => l.hasAudio && !l.image).map((l) => ({ path: l.path, start: l.start, offset: l.offset, length: l.length, volume: l.volume / 100, fadeIn: 0, fadeOut: 0 }))],
      texts: [],
      trans: reel.parts.map((p, i) => (i < reel.parts.length - 1 && p.trans ? { ...p.trans } : null)),
      anims: reel.parts.map((p) => (p.animIn || p.animOut ? { ...(p.animIn ? { animIn: { ...p.animIn } } : {}), ...(p.animOut ? { animOut: { ...p.animOut } } : {}) } : null)),
      ...(reel.cover !== null ? { cover: reel.cover } : {}),
    },
  };
}

/** The picture size of a shape: the video's own (even numbers) for Original. */
export function shapeSize(shape: PartShape, vw: number, vh: number): { w: number; h: number } {
  if (shape === '9:16') return { w: 1080, h: 1920 };
  if (shape === '4:5') return { w: 1080, h: 1350 };
  if (shape === '1:1') return { w: 1080, h: 1080 };
  return { w: Math.max(2, Math.round(vw / 2) * 2), h: Math.max(2, Math.round(vh / 2) * 2) };
}
