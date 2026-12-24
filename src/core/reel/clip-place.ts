// Where an added clip or photo sits in the reel: moved, scaled (20–400 %) and
// turned with the box, like the video being reframed. Without a place it fills the frame, centred, as before. The
// file's own size is kept with the place (known when it is placed), so the export can turn it exactly. Pure.
import { placePicture, ZOOM_MAX, ZOOM_MIN } from '../edit/reframe.js';

/** x / y 0–100 as Reframe, z = scale %, r = turn (degrees); w × h = the file's picture size. */
export interface ClipPlace { x: number; y: number; z: number; r: number; w: number; h: number }

/** The picture in a W × H frame: its centre, size and turn (filled and centred without a place). */
export function clipRect(place: ClipPlace | undefined, mw: number, mh: number, W: number, H: number): { cx: number; cy: number; w: number; h: number; r: number; z: number } {
  const p = place ?? { x: 50, y: 50, z: 100, r: 0 };
  const q = placePicture(mw, mh, W, H, false, p);
  return { cx: q.left + q.w / 2, cy: q.top + q.h / 2, w: q.w, h: q.h, r: p.r, z: p.z };
}

/** The place that puts the picture's centre at cx / cy with scale z and turn r (x / y kept inside 0–100). */
export function placeFor(mw: number, mh: number, W: number, H: number, cx: number, cy: number, z: number, r: number): ClipPlace {
  const zz = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
  const q = placePicture(mw, mh, W, H, false, { x: 0, y: 0, z: zz });
  const along = (free: number, at: number) => (Math.abs(free) > 0.5 ? Math.min(100, Math.max(0, (at / free) * 100)) : 50);
  return { x: along(W - q.w, cx - q.w / 2), y: along(H - q.h, cy - q.h / 2), z: zz, r: Math.max(-180, Math.min(180, r)), w: mw, h: mh };
}

/** A saved place read back; undefined when missing or malformed. */
export function placeFromSaved(raw: unknown): ClipPlace | undefined {
  const p = raw as Partial<Record<keyof ClipPlace, unknown>> | null;
  const n = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : NaN);
  if (!p || typeof p !== 'object') return undefined;
  const out = { x: n(p.x, 0, 100), y: n(p.y, 0, 100), z: n(p.z, ZOOM_MIN, ZOOM_MAX), r: n(p.r, -180, 180), w: n(p.w, 1, 16384), h: n(p.h, 1, 16384) };
  return Object.values(out).every(Number.isFinite) ? out : undefined;
}
