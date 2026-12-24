// Reframe per clip: the output shape is the sequence's, and
// each video clip has its own framing — Centre, Manual (place, scale and turn, with ◆ keyframes on the clip's own
// clock, i.e. its file's time) or Auto · follow person. A clip without one is laid where its place and size put it
// (as upper tracks always were). Pure; shared by the preview and the export.
import { clampPose, placePicture, type FramePose } from './reframe.js';
import { speedOf } from './clip-speed.js';
import { cloneMotion, EMPTY_MOTION, motionFromSaved, poseAtMotion, type Motion } from './motion.js';

export type FrameMode = 'centre' | 'manual' | 'auto';
/**
 * `shift` (Auto only): how far the followed frame is moved left / right and up /
 * down (−50 … 50), keeping the following.
 */
export interface ClipFrame { mode: FrameMode; pose: FramePose; motion: Motion; shift?: { x: number; y: number } }

export const CENTRE: FramePose = { x: 50, y: 50, z: 100, r: 0 };

/** A new framing: Centre, or the old Reframe settings of an edit from before the sequence. */
export const newFrame = (mode: FrameMode = 'centre', pose: FramePose = CENTRE, motion: Motion = EMPTY_MOTION): ClipFrame =>
  ({ mode, pose: { ...pose }, motion: cloneMotion(motion) });

/** The clip's own clock at sequence time `t`: the place in its file (a photo counts from its start). */
export const clipClock = (c: { start: number; offset: number; speed?: number }, t: number): number => c.offset + (t - c.start) * speedOf(c);

/**
 * The framing pose of a clip at its own time `clock`: Centre, its keyframes (or its one pose), or the Auto path
 * (`auto`: Position keyframes; its scale and turn stay the clip's own).
 */
export function framePoseAt(f: ClipFrame, clock: number, smooth: number, auto: Motion | null): FramePose {
  if (f.mode === 'centre') return { ...CENTRE };
  if (f.mode === 'auto') return poseAtMotion(clock, auto ?? EMPTY_MOTION, smooth, { ...f.pose, x: 50, y: 50 });
  return poseAtMotion(clock, f.motion, smooth, f.pose);
}

/**
 * The pose that puts a clip without a framing (natural size nw × nh) where its place and size put it on a W × H
 * output: so it does not jump when it is first framed. Crop (`fit` false) measures the zoom from covering the frame.
 */
export function layerPose(c: { x: number; y: number; size: number }, nw: number, nh: number, W: number, H: number, fit: boolean): FramePose {
  const s = Math.min(W / Math.max(1, nw), H / Math.max(1, nh)) * (c.size / 100);
  const w = nw * s, h = nh * s, base = placePicture(nw, nh, W, H, fit, { x: 0, y: 0, z: 100 }).s;
  const at = (room: number, centre: number, size: number) => (Math.abs(room) > 0.5 ? ((centre - size / 2) / room) * 100 : 50);
  return { x: at(W - w, (W * c.x) / 100, w), y: at(H - h, (H * c.y) / 100, h), z: (s / base) * 100, r: 0 };
}

/** A framing read back from saved marks (none when missing or malformed). */
export function frameFromSaved(raw: unknown): ClipFrame | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const f = raw as { mode?: unknown; pose?: Partial<FramePose>; motion?: { pos?: unknown; scale?: unknown; rot?: unknown } };
  const mode: FrameMode = f.mode === 'manual' || f.mode === 'auto' ? f.mode : 'centre';
  const p = f.pose ?? {}, fin = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const sh = (f as { shift?: { x?: unknown; y?: unknown } }).shift, lim = (v: number) => Math.max(-50, Math.min(50, v));
  const shift = sh && typeof sh === 'object' ? { x: lim(fin(sh.x, 0)), y: lim(fin(sh.y, 0)) } : null;
  return {
    mode, pose: clampPose({ x: fin(p.x, 50), y: fin(p.y, 50), z: fin(p.z, 100), r: fin(p.r, 0) }), motion: motionFromSaved(f.motion ?? {}),
    ...(shift && (shift.x || shift.y) ? { shift } : {}),
  };
}
