// Snapshot under every preview: the frame is offered in a Save dialog, named after
// the video and the time (name_00-00-12-05.png, next to the original), PNG or JPG.
import { timecode } from '../../core/time/timecode.js';
import { api } from '../api.js';
import { toast } from '../components/modal.js';

/** Saves `picture` (a canvas or a PNG data URL) for the frame at `t` of `source` (`fps` for the time in the name). */
export async function saveStill(picture: HTMLCanvasElement | string | null, source: string, t: number, fps: number): Promise<void> {
  const url = typeof picture === 'string' ? picture : picture?.toDataURL('image/png');
  if (!url) { toast('There is no picture to save yet.', 2000); return; }
  const cut = Math.max(source.lastIndexOf('\\'), source.lastIndexOf('/'));
  const folder = source.slice(0, cut), base = source.slice(cut + 1).replace(/\.[^.]+$/, '');
  const tc = timecode(Math.max(0, t), fps > 1 ? fps : 25).replace(/:/g, '-');
  const saved = await api.saveImage(url, `${folder}${source[cut] ?? '\\'}${base}_${tc}.png`);
  if (saved) toast(`Saved ${saved}`);
}
