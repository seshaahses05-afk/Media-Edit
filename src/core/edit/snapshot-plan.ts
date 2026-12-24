// Snapshot all: which frames
// of the opened video get a picture, in timeline order, and their names. Pure; tested.
import { speedOf } from './clip-speed.js';

export interface SnapPiece { start: number; offset: number; length: number; speed?: number }
/** Which frame of each clip: its first, its first and last, or its middle. */
export type SnapWhich = 'in' | 'both' | 'middle';
export interface SnapPoint { at: number; file: number; frame: number; kind: 'in' | 'out' | 'middle' | 'marker' }
export interface SnapChoice { clips: boolean; markers: boolean; which: SnapWhich }

const under = (pieces: readonly SnapPiece[], t: number) => pieces.find((p) => t >= p.start - 1e-6 && t < p.start + p.length - 1e-6);

/**
 * The frames to save: of the clips `spans` (timeline seconds, an end being the frame after the last one) and the
 * `markers` (seconds in the file), wherever the opened video's `pieces` show them. In timeline order, each frame once;
 * `left` counts those not on the opened video.
 */
export function snapshotPoints(spans: ReadonlyArray<{ from: number; to: number }>, markers: readonly number[], pieces: readonly SnapPiece[], fps: number, c: SnapChoice): { points: SnapPoint[]; left: number } {
  const all: SnapPoint[] = [];
  let left = 0;
  const frameOf = (file: number) => Math.max(0, Math.round(file * fps));
  const add = (t: number, kind: SnapPoint['kind']) => {
    const p = under(pieces, t);
    if (!p) { left++; return; }
    const file = p.offset + (t - p.start) * speedOf(p);
    all.push({ at: t, file, frame: frameOf(file), kind });
  };
  if (c.clips) {
    for (const s of spans) {
      const last = Math.max(s.from, s.to - 1 / fps);
      if (c.which === 'middle') add(s.from + (last - s.from) / 2, 'middle');
      else { add(s.from, 'in'); if (c.which === 'both') add(last, 'out'); }
    }
  }
  if (c.markers) {
    for (const m of markers) {
      const p = pieces.find((x) => m >= x.offset - 1e-6 && m < x.offset + x.length * speedOf(x) - 1e-6);
      if (!p) { left++; continue; }
      all.push({ at: p.start + (m - p.offset) / speedOf(p), file: m, frame: frameOf(m), kind: 'marker' });
    }
  }
  all.sort((a, b) => a.at - b.at);
  const seen = new Set<number>();
  return { points: all.filter((p) => !seen.has(p.frame) && !!seen.add(p.frame)), left };
}

/** "6K5A8818_001_F000123.jpg" for each point: the video's name, its place in the order, its frame number. */
export function snapshotNames(base: string, points: readonly SnapPoint[]): string[] {
  const order = Math.max(3, String(points.length).length), wide = Math.max(6, String(Math.max(0, ...points.map((p) => p.frame))).length);
  return points.map((p, i) => `${base}_${String(i + 1).padStart(order, '0')}_F${String(p.frame).padStart(wide, '0')}.jpg`);
}

/**
 * Where to ask FFmpeg for frame `frame`: it gives the first frame at or after the time asked, so just before the frame
 * lands on that frame whatever the rounding.
 */
export const seekTimeOf = (frame: number, fps: number): number => (frame <= 0 ? 0 : (frame - 0.1) / fps);

/** The picture marks' place: a time in the file on one frame. */
export const onFrame = (file: number, fps: number): number => Math.round(file * fps) / fps;

/** The markers with `file` added, or taken away when one is already on that frame; sorted. */
export function toggleMarker(markers: readonly number[], file: number, fps: number): { markers: number[]; added: boolean } {
  const near = markers.some((m) => Math.abs(m - file) < 0.5 / fps);
  return near
    ? { markers: markers.filter((m) => Math.abs(m - file) >= 0.5 / fps), added: false }
    : { markers: [...markers, file].sort((a, b) => a - b), added: true };
}
