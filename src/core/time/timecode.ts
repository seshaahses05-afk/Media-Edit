// Time formatting used across the app (pure functions, no UI).

const pad = (n: number) => String(n).padStart(2, '0');

/** HH:MM:SS:FF at the given frame rate. */
export function timecode(sec: number, fps: number): string {
  const t = Math.max(0, sec);
  const rate = Math.max(1, Math.round(fps));
  const totalFrames = Math.floor(t * fps + 1e-6);
  const fr = totalFrames % rate;
  const whole = Math.floor(t);
  return `${pad(Math.floor(whole / 3600))}:${pad(Math.floor((whole % 3600) / 60))}:${pad(whole % 60)}:${pad(fr)}`;
}

/** 05:30 or 1:02:03 — short duration for tiles. */
export function shortDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${pad(m)}:${pad(r)}` : `${pad(m)}:${pad(r)}`;
}

/** HH:MM:SS for info rows. */
export function clock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

/** "+1.72 s" style signed offset. */
export function signedSeconds(sec: number, digits = 2): string {
  const v = Math.abs(sec) < 0.5 * 10 ** -digits ? 0 : sec;
  return (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(digits) + ' s';
}
