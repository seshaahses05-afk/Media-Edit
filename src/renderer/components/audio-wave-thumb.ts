// Audio tile waveforms: draws a sound file's peaks as green loudness bars (own drawing, no library) into the
// place where a picture would go — a tile, a List row icon or a Details row thumbnail. A thin flat line while it is
// made; the music note stays when it cannot be made.
import type { FileEntry } from '../../shared/types.js';
import { h } from '../lib/dom.js';
import { cachedPeaks, peaksPossible } from '../lib/audio-peaks.js';
import { icon } from '../icons/icons.js';

const GREEN = '#3FB950';
/** One picture per file and size, drawn once and reused by every tile showing it. */
const pictures = new Map<string, string>();
/** What each box held before (the music note), to put back when no waveform can be made. */
const originals = new WeakMap<HTMLElement, Node[]>();

/** Fills `box` for a sound file: waveform, loading line, or (unchanged) music note. `small`: List / Details rows. */
export function showWave(box: HTMLElement, f: FileEntry, small: boolean): void {
  if (!originals.has(box)) originals.set(box, [...box.childNodes]);
  const peaks = cachedPeaks(f);
  const note = small ? null : h('span', { class: 'wave-note' }, icon('audio', 12, { stroke: 2 }));
  if (peaks) {
    box.replaceChildren(h('img', { class: 'wave-pic', src: picture(f, peaks, small), alt: '', draggable: 'false' }), note ?? '');
  } else if (peaksPossible(f)) {
    box.replaceChildren(h('span', { class: 'wave-line' }), note ?? '');
  } else {
    box.replaceChildren(...originals.get(box)!);
  }
  box.classList.toggle('wave-box', !!peaks || peaksPossible(f));
}

function picture(f: FileEntry, peaks: number[], small: boolean): string {
  const key = `${f.path}|${f.size}|${f.modified}|${small ? 's' : 'l'}`;
  const hit = pictures.get(key);
  if (hit) return hit;
  const url = drawBars(small ? squeeze(peaks, 36) : peaks, small ? 120 : 480, small ? 60 : 200);
  pictures.set(key, url);
  return url;
}

/** Fewer, wider bars for the small row thumbnails (the loudest of each part). */
function squeeze(peaks: number[], bars: number): number[] {
  if (peaks.length <= bars) return peaks;
  return Array.from({ length: bars }, (_, b) => {
    const from = Math.floor((b * peaks.length) / bars), to = Math.floor(((b + 1) * peaks.length) / bars);
    return Math.max(...peaks.slice(from, Math.max(from + 1, to)));
  });
}

/** Bars mirrored around the middle line, on a transparent background (the tile's dark colour shows through). */
function drawBars(peaks: number[], w: number, hgt: number): string {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = hgt;
  const ctx = c.getContext('2d');
  if (!ctx) return '';
  const pitch = w / peaks.length, bar = Math.max(1, pitch * 0.62), mid = hgt / 2, room = hgt * 0.42;
  ctx.fillStyle = GREEN;
  peaks.forEach((p, i) => {
    const half = Math.max(0.75, p * room);
    ctx.fillRect(i * pitch + (pitch - bar) / 2, mid - half, bar, half * 2);
  });
  return c.toDataURL('image/png');
}
