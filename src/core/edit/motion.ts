// Reframe motion with separate keyframes per property: Position (x, y),
// Scale (zoom %) and Rotation (degrees) each have their own ◆ keyframes, like a video editor's Motion settings.
// Pure; shared by the preview and the FFmpeg export.
import { clampPose, ease, sortedKeys, type FramePose, type ReframeKey } from './reframe.js';

export interface ValueKey { id: number; t: number; v: number }
export interface PosKey { id: number; t: number; x: number; y: number }
export interface Motion { pos: PosKey[]; scale: ValueKey[]; rot: ValueKey[] }
export type MotionProp = keyof Motion;

export const EMPTY_MOTION: Motion = { pos: [], scale: [], rot: [] };
export const PROPS: MotionProp[] = ['pos', 'scale', 'rot'];

let nextId = 1;
/** A new keyframe id (ids keep a keyframe selected while it is moved or edited). */
export function newKeyId(): number {
  return nextId++;
}

/** Older single keyframes ({t, x, y?, z?}) → Position keys, plus Scale keys only if the zoom ever changed. */
export function motionFromKeys(keys: ReframeKey[]): Motion {
  const k = sortedKeys(keys);
  const zoomed = k.some((x) => (x.z ?? 100) !== 100);
  return {
    pos: k.map((x) => ({ id: newKeyId(), t: x.t, x: x.x, y: x.y ?? x.x })),
    scale: zoomed ? k.map((x) => ({ id: newKeyId(), t: x.t, v: x.z ?? 100 })) : [],
    rot: [],
  };
}

/** Value at time `t` along keyframes (eased like the position always was); `fallback` without keyframes. */
export function valueAt(t: number, keys: Array<{ t: number; v: number }>, smooth: number, fallback: number): number {
  if (!keys.length) return fallback;
  const k = keys.slice().sort((a, b) => a.t - b.t);
  if (t <= k[0].t) return k[0].v;
  for (let i = 0; i < k.length - 1; i++) {
    const a = k[i], b = k[i + 1];
    if (t < b.t) return b.t > a.t ? a.v + (b.v - a.v) * ease((t - a.t) / (b.t - a.t), smooth) : b.v;
  }
  return k[k.length - 1].v;
}

/** Position, scale and rotation at time `t`: each from its own keyframes, or the one value for the whole video. */
export function poseAtMotion(t: number, m: Motion, smooth: number, base: FramePose): FramePose {
  return clampPose({
    x: valueAt(t, m.pos.map((k) => ({ t: k.t, v: k.x })), smooth, base.x),
    y: valueAt(t, m.pos.map((k) => ({ t: k.t, v: k.y })), smooth, base.y),
    z: valueAt(t, m.scale, smooth, base.z),
    r: valueAt(t, m.rot, smooth, base.r),
  });
}

const sameTime = (a: number, b: number, frame: number) => Math.abs(a - b) < frame / 2;

/** Adds a keyframe for one property at `t`, or updates the one already there. */
export function putKey(m: Motion, prop: MotionProp, t: number, p: FramePose, frame: number): Motion {
  const round = (v: number) => Math.round(v * 10) / 10;
  if (prop === 'pos') {
    const old = m.pos.find((k) => sameTime(k.t, t, frame));
    const key: PosKey = { id: old?.id ?? newKeyId(), t: old?.t ?? t, x: round(p.x), y: round(p.y) };
    return { ...m, pos: [...m.pos.filter((k) => k !== old), key].sort((a, b) => a.t - b.t) };
  }
  const list = m[prop];
  const old = list.find((k) => sameTime(k.t, t, frame));
  const key: ValueKey = { id: old?.id ?? newKeyId(), t: old?.t ?? t, v: round(prop === 'scale' ? p.z : p.r) };
  return { ...m, [prop]: [...list.filter((k) => k !== old), key].sort((a, b) => a.t - b.t) };
}

/** Which properties a change from `a` to `b` touches. */
export function changedProps(a: FramePose, b: FramePose): MotionProp[] {
  const out: MotionProp[] = [];
  if (Math.abs(a.x - b.x) > 1e-6 || Math.abs(a.y - b.y) > 1e-6) out.push('pos');
  if (Math.abs(a.z - b.z) > 1e-6) out.push('scale');
  if (Math.abs(a.r - b.r) > 1e-6) out.push('rot');
  return out;
}

/** Moves the chosen keyframes in time by `dt` (kept inside 0 … duration). */
export function moveKeys(m: Motion, ids: ReadonlySet<number>, dt: number, duration: number): Motion {
  const mv = <K extends { id: number; t: number }>(list: K[]) =>
    list.map((k) => (ids.has(k.id) ? { ...k, t: Math.max(0, Math.min(duration, k.t + dt)) } : k)).sort((a, b) => a.t - b.t);
  return { pos: mv(m.pos), scale: mv(m.scale), rot: mv(m.rot) };
}

export function deleteKeys(m: Motion, ids: ReadonlySet<number>): Motion {
  return { pos: m.pos.filter((k) => !ids.has(k.id)), scale: m.scale.filter((k) => !ids.has(k.id)), rot: m.rot.filter((k) => !ids.has(k.id)) };
}

/** Changes values of the chosen keyframes (only the fields given). */
export function editKeys(m: Motion, ids: ReadonlySet<number>, change: { t?: number; x?: number; y?: number; v?: number; prop?: MotionProp }): Motion {
  const fix = <K extends { id: number; t: number }>(list: K[], f: (k: K) => K) => list.map((k) => (ids.has(k.id) ? f(k) : k)).sort((a, b) => a.t - b.t);
  return {
    pos: fix(m.pos, (k) => ({ ...k, t: change.t ?? k.t, x: change.x ?? k.x, y: change.y ?? k.y })),
    scale: fix(m.scale, (k) => ({ ...k, t: change.t ?? k.t, v: change.prop === 'scale' && change.v !== undefined ? change.v : k.v })),
    rot: fix(m.rot, (k) => ({ ...k, t: change.t ?? k.t, v: change.prop === 'rot' && change.v !== undefined ? change.v : k.v })),
  };
}

/** Keyframes read back from a saved file (new ids; anything malformed is left out). */
export function motionFromSaved(raw: { pos?: unknown; scale?: unknown; rot?: unknown }): Motion {
  const fin = (n: unknown) => typeof n === 'number' && Number.isFinite(n);
  const list = (v: unknown) => (Array.isArray(v) ? v.slice(0, 2000) : []) as Array<Record<string, unknown>>;
  return {
    pos: list(raw.pos).filter((k) => fin(k.t) && fin(k.x) && fin(k.y)).map((k) => ({ id: newKeyId(), t: k.t as number, x: k.x as number, y: k.y as number })),
    scale: list(raw.scale).filter((k) => fin(k.t) && fin(k.v)).map((k) => ({ id: newKeyId(), t: k.t as number, v: k.v as number })),
    rot: list(raw.rot).filter((k) => fin(k.t) && fin(k.v)).map((k) => ({ id: newKeyId(), t: k.t as number, v: k.v as number })),
  };
}

/** Copies (keyframes keep their ids). */
export function cloneMotion(m: Motion): Motion {
  return { pos: m.pos.map((k) => ({ ...k })), scale: m.scale.map((k) => ({ ...k })), rot: m.rot.map((k) => ({ ...k })) };
}
