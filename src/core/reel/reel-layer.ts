// A reel layer: a photo or video over (or under) the main video, on the reel's own
// clock, in a row of its own like texts and stickers. It is moved, scaled and turned with the same box as an added
// clip, and has an opacity and (a video) a volume. Pure; tested.
import { placeFromSaved, type ClipPlace } from './clip-place.js';
import { PHOTO_MAX } from './reel.js';
import { MIN_ITEM, newItemId } from './reel-items.js';

export interface ReelLayer {
  id: number; path: string; image: boolean; hasAudio: boolean;
  /** Where it starts in the reel (s), from where in its file, how long; the file's length (a photo has none). */
  start: number; offset: number; length: number; fileDur: number;
  /** Its row; a higher row is drawn on top. */
  row?: number;
  /** Place, size and turn; without one it sits in the middle at LAYER_SCALE. */
  place?: ClipPlace;
  /** Opacity and volume, 0–100 %. */
  opacity: number; volume: number;
}

/** A new layer's size: a little under half the frame, so it is seen as a layer at once. */
export const LAYER_SCALE = 45;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const fin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** A photo (3 s at first) or a video (its whole length, cut at the reel's end) at reel time `t`. */
export function newLayer(file: { path: string; image: boolean; hasAudio: boolean; fileDur: number }, t: number, total: number): ReelLayer {
  const room = Math.max(MIN_ITEM, total - t);
  return {
    id: newItemId(), path: file.path, image: file.image, hasAudio: file.hasAudio && !file.image,
    start: Math.max(0, Math.min(t, total - MIN_ITEM)), offset: 0, length: Math.min(file.image ? 3 : file.fileDur, room),
    fileDur: file.image ? PHOTO_MAX : file.fileDur, opacity: 100, volume: 100,
  };
}

/** The place it is drawn at: its own, or centred at LAYER_SCALE for a file of mw × mh. */
export const layerPlace = (l: ReelLayer, mw: number, mh: number): ClipPlace => l.place ?? { x: 50, y: 50, z: LAYER_SCALE, r: 0, w: mw, h: mh };

export function layersFromSaved(raw: unknown): ReelLayer[] {
  return (Array.isArray(raw) ? raw.slice(0, 50) : []).filter((l) => l && typeof l.path === 'string' && fin(l.start) && fin(l.length) && l.length > 0)
    .map((l) => {
      const image = l.image === true, place = placeFromSaved(l.place);
      return {
        id: newItemId(), path: l.path, image, hasAudio: !image && l.hasAudio === true,
        start: Math.max(0, l.start), offset: fin(l.offset) ? Math.max(0, l.offset) : 0, length: l.length,
        fileDur: image ? PHOTO_MAX : fin(l.fileDur) ? l.fileDur : (l.offset ?? 0) + l.length,
        ...(fin(l.row) ? { row: Math.round(l.row) } : {}), ...(place ? { place } : {}),
        opacity: fin(l.opacity) ? clamp(l.opacity, 0, 100) : 100, volume: fin(l.volume) ? clamp(l.volume, 0, 200) : 100,
      };
    });
}
