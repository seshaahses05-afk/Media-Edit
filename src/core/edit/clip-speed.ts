// A clip's speed on the Video edit timeline (Speed / Duration): at speed s the clip
// shows s seconds of its file in each second of the timeline, so its file stretch is length × s. Reverse is made
// as a reversed copy of the stretch (the clip then plays that copy forwards), so speed is the only thing the time
// maths needs. Pure; tested.

export const SPEED_MIN = 0.1;
export const SPEED_MAX = 10;

export const speedOf = (c: { speed?: number }): number => (c.speed && Number.isFinite(c.speed) && c.speed > 0 ? c.speed : 1);

/** The file seconds the clip uses. */
export const fileSpan = (c: { length: number; speed?: number }): number => c.length * speedOf(c);

/** Where in its file the clip is at timeline time `t` (a photo is always at 0). */
export const fileAt = (c: { start: number; offset: number; image?: boolean; speed?: number }, t: number): number =>
  (c.image ? 0 : c.offset + (t - c.start) * speedOf(c));

/** The clip at another speed: the same stretch of its file, so its length changes (speed 1 is not stored). */
export function withSpeed<T extends { length: number; speed?: number }>(c: T, speed: number): T {
  const s = Math.max(SPEED_MIN, Math.min(SPEED_MAX, speed)), span = fileSpan(c);
  const { speed: _old, ...rest } = c;
  return { ...rest, length: span / s, ...(Math.abs(s - 1) > 1e-6 ? { speed: s } : {}) } as T;
}

/** A saved speed read back (undefined for 1 or anything malformed). */
export const speedFromSaved = (raw: unknown): { speed?: number } =>
  (typeof raw === 'number' && Number.isFinite(raw) && raw >= SPEED_MIN && raw <= SPEED_MAX && Math.abs(raw - 1) > 1e-6 ? { speed: raw } : {});
