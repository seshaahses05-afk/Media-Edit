// A sound clip's waveform on the Video edit timeline: the loud and quiet parts of the
// stretch of its file the clip uses, at its volume, drawn into the clip when its track is opened tall. The sound is
// read once per file (lib/file-loudness.ts) and the picture is drawn as soon as it is there.
import { fileLoudness } from '../../lib/file-loudness.js';
import { h } from '../../lib/dom.js';

const W = 600, H = 48;

/**
 * A canvas filling the clip, showing file seconds offset … offset + length of `path` at `volume` %; `px`: the clip's
 * width on screen (Reel edit), so a long clip stays sharp; `cls`: the canvas's class.
 */
export function waveStrip(path: string, offset: number, length: number, volume: number, px = W, cls = 'sr-wave'): HTMLCanvasElement {
  const W = Math.max(40, Math.min(4000, Math.round(px)));
  const c = h('canvas', { class: cls, width: W, height: H, 'aria-hidden': 'true' }) as HTMLCanvasElement;
  void fileLoudness(path).then((l) => {
    if (!l || !c.isConnected && !c.parentElement) return;
    const g = c.getContext('2d')!, gain = Math.min(2, Math.max(0, volume / 100)), mid = H / 2;
    g.clearRect(0, 0, W, H);
    g.fillStyle = '#A7F3CF';
    for (let x = 0; x < W; x++) {
      const a = Math.floor((offset + (x / W) * length) * l.rate), b = Math.max(a + 1, Math.floor((offset + ((x + 1) / W) * length) * l.rate));
      let v = 0;
      for (let i = a; i < b && i < l.values.length; i++) if (i >= 0 && l.values[i] > v) v = l.values[i];
      // Loud parts near the full height; the square root keeps quiet speech visible.
      const half = Math.max(0.5, Math.min(1, Math.sqrt(v) * gain) * (mid - 1));
      g.fillRect(x, mid - half, 1, half * 2);
    }
  });
  return c;
}
