// Reel edit's Add clips: a video or photo after the selected part, or as a
// layer at the playhead on a row of its own over the main video. A sound file picked there is music on a sound row of
// its own, and a photo goes on the picture row just under the video.
import { addClip, reelLength } from '../../../core/reel/reel.js';
import { newLayer, type ReelLayer } from '../../../core/reel/reel-layer.js';
import { addMusic } from '../../../core/reel/reel-items.js';
import { kindOf } from '../../../shared/media-types.js';
import { api } from '../../api.js';
import { toast } from '../../components/modal.js';
import type { ReelCtx } from './reel-actions.js';

type Picked = { path: string; image: boolean; hasAudio: boolean; fileDur: number; audio: boolean };

/** A video or photo chosen by the user, with its sound and length; null when none or it cannot be read. */
async function pickMedia(): Promise<Picked | null> {
  const path = await api.pickLayerFile();
  if (!path) return null;
  const kind = kindOf(path.split(/[\\/]/).pop() ?? path), image = kind === 'image', audio = kind === 'audio';
  const probe = image ? null : await api.probeFull(path).catch(() => null);
  if (!image && !probe?.durationSec) { toast('This file cannot be read here. Install FFmpeg for more formats.', 3000); return null; }
  return { path, image, hasAudio: !!probe?.hasAudio, fileDur: probe?.durationSec ?? 0, audio };
}

/** A sound file: music at reel time `t` on a sound row of its own, its Audio panel open. */
function addSound(c: ReelCtx, f: Picked, t: number): void {
  const s = c.st(), m = addMusic([], { path: f.path, fileDur: f.fileDur }, Math.min(t, Math.max(0, reelLength(s.parts) - 0.2)), reelLength(s.parts));
  if (!m) { toast('There is no room for it here.', 2400); return; }
  c.sel = { kind: 'music', id: m.id };
  c.tool = 'audio';
  c.set({ music: [...s.music, m] });
}

/** A photo layer on a new picture row just under the main video; a video layer as before (over it). */
const underVideo = (l: ReelLayer, mainRow: number): ReelLayer => (l.image ? { ...l, row: mainRow - 0.5 } : l);

/** After this clip: a new part after the selected one (or at the end). */
export async function addClipPart(c: ReelCtx): Promise<void> {
  const f = await pickMedia();
  if (!f) return;
  if (f.audio) { addSound(c, f, c.player.t); return; }
  const s = c.st(), after = s.parts.findIndex((p) => c.sel?.kind === 'part' && p.id === c.sel.id);
  const parts = addClip(s.parts, { src: f.path, image: f.image, hasAudio: f.hasAudio, fileDur: f.fileDur }, after);
  const added = parts.find((p) => !s.parts.includes(p))!;
  c.sel = { kind: 'part', id: added.id };
  c.set({ parts });
  c.timeline.fit();
  c.render();
}

/**
 * Image: a photo at reel time `t` as its own layer over the main video (never into the
 * video's own timeline), its Image panel open. The photo file is only read.
 */
export async function addImageAt(c: ReelCtx, t: number): Promise<void> {
  const f = await pickMedia();
  if (!f) return;
  if (!f.image) { toast('Choose a photo (JPG, PNG…).', 4000); return; }
  const s = c.st(), l = underVideo(newLayer(f, t, reelLength(s.parts)), s.mainRow);
  c.sel = { kind: 'layer', id: l.id };
  c.tool = 'image';
  c.set({ layers: [...s.layers, l] });
}

/** As a layer: at reel time `t`, on its own row over the main video; its panel opens. */
export async function addLayerAt(c: ReelCtx, t: number): Promise<void> {
  const f = await pickMedia();
  if (!f) return;
  if (f.audio) { addSound(c, f, t); return; }
  const s = c.st(), l = underVideo(newLayer(f, t, reelLength(s.parts)), s.mainRow);
  c.sel = { kind: 'layer', id: l.id };
  c.tool = 'layer';
  c.set({ layers: [...s.layers, l] });
}
