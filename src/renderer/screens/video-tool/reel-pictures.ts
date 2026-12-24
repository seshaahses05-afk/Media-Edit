// What an exported reel's rows need: each text and sticker drawn at the reel's size into a
// picture in the app's temporary folder, and each layer with its place worked out in the reel's pixels; lowest row
// first, so a higher row is on top as in the preview, and marked when it is under the main video.
import { animDurs } from '../../../core/reel/anim.js';
import { clipRect } from '../../../core/reel/clip-place.js';
import type { ReelState } from '../../../core/reel/part-edit.js';
import { layerPlace, type ReelLayer } from '../../../core/reel/reel-layer.js';
import { seenRows, type RowItem } from '../../../core/reel/rows.js';
import type { ExportRequest } from '../../../shared/types.js';
import { api } from '../../api.js';
import { stickerPicture } from './reel-sticker.js';
import { textFrames, textPicture } from './reel-text.js';

type Entry = NonNullable<NonNullable<ExportRequest['reel']>['texts']>[number];

/** The rows of `reel` for an export at w × h; `size` gives a layer file's picture size (null when unknown). */
export async function reelPictures(reel: ReelState, w: number, h: number, size: (l: ReelLayer) => Promise<{ w: number; h: number } | null>): Promise<Entry[]> {
  const W = Math.max(2, Math.round(w / 2) * 2), H = Math.max(2, Math.round(h / 2) * 2);
  type Pic = Omit<Entry, 'path'> & { path: string | null };
  const still = async (draw: () => string, start: number, end: number): Promise<Pic[]> => (end - start > 1e-3 ? [{ path: await api.writeTempPng(draw()), start, end }] : []);
  const one = async (it: RowItem): Promise<Pic[]> => {
    const k = it.kind === 'sticker' ? reel.stickers.find((x) => x.id === it.id) : undefined;
    if (k) return still(() => stickerPicture(k, W, H), k.start, k.start + k.length);
    const l = it.kind === 'layer' ? reel.layers.find((x) => x.id === it.id) : undefined;
    if (l) {
      const m = await size(l);
      if (!m?.w || !m.h) return [];
      const p = clipRect(layerPlace(l, m.w, m.h), m.w, m.h, W, H);
      return [{ path: l.path, start: l.start, end: l.start + l.length, layer: { image: l.image, offset: l.offset, cx: p.cx, cy: p.cy, w: p.w, h: p.h, r: p.r, opacity: l.opacity } }];
    }
    const t = it.kind === 'text' ? reel.texts.find((x) => x.id === it.id) : undefined;
    if (!t) return [];
    // An animated text: its frames coming in and going out, the still picture between.
    const { din, dout } = animDurs(t, t.length);
    const runs = await Promise.all(textFrames(t, W, H).map(async (r) => ({ path: await api.writeTempSeq(r.frames), start: r.start, end: r.end, seq: true })));
    return [...await still(() => textPicture(t, W, H), t.start + din, t.start + t.length - dout), ...runs];
  };
  const { under, over } = seenRows(reel);
  const mark = async (list: RowItem[], below: boolean) => (await Promise.all(list.map(one))).flat().map((p) => (below ? { ...p, under: true } : p));
  return [...await mark(under, true), ...await mark(over, false)].filter((p): p is Entry => !!p.path);
}
