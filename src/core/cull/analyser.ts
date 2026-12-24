// Finds the bad parts of a clip for culling: black, too dark, blown out, blurry, shaky,
// frozen. Fed one small grey frame at a time (10 per second); works for clips of any length.
import type { CullIssue, CullIssueKind } from '../../shared/types.js';
import { frameStats, half, motionBetween, type Gray } from './frame-stats.js';

/** Seconds between the frames the analyser is given. */
export const CULL_STEP = 0.1;

/** Rules, in one place so they can be tuned. Brightness 0–255; moves as a share of the picture width. */
export const CULL_RULES = {
  blackLuma: 16, blackShare: 0.9,
  darkLuma: 40,
  brightShare: 0.35, brightLuma: 225,
  /** Too flat to judge focus or shake (a wall, the sky, a black frame). */
  minContrast: 10,
  /** Blurry: edge strength below this… */
  blurAbs: 18,
  /** …or below this share of the clip's own sharp frames (and below blurSoft). */
  blurRel: 0.3, blurSoft: 60,
  /** Shaky: jitter (move minus the smooth camera path) per frame, averaged over a second. */
  shake: 0.012,
  /** A cut or a flash: no good match between frames. */
  cutResidual: 28,
  /** Frozen: the very same picture. */
  frozenStill: 0.15,
  /** Shortest problem worth showing (seconds), and gaps that are joined. */
  minLength: { black: 0.5, dark: 1, bright: 1, blur: 1, shaky: 1.5, frozen: 1 } as Record<CullIssueKind, number>,
  joinGap: 0.5,
};

interface Sample { luma: number; contrast: number; dark: number; bright: number; sharp: number; dx: number; dy: number; cut: boolean; still: number }

/** Seconds per value of the kept shake curve. */
export const SHAKE_STEP = 0.5;

export class CullAnalyser {
  private samples: Sample[] = [];
  /** After finish(): the shake curve (CullScan.shake). */
  shake: number[] = [];
  private prev: { g: Gray; small: Gray } | null = null;

  /** Adds the next frame (any size; about 320 px wide works well). */
  push(frame: Gray): void {
    const s = frameStats(frame);
    const g = half(frame), small = half(g);
    let dx = 0, dy = 0, cut = true, still = 255;
    if (this.prev && this.prev.g.w === g.w && this.prev.g.h === g.h && g.w >= 24 && g.h >= 24) {
      const m = motionBetween(this.prev.g, g, this.prev.small, small);
      cut = m.residual > CULL_RULES.cutResidual;
      if (!cut) { dx = m.dx; dy = m.dy; }
      still = m.still;
    }
    this.prev = { g, small };
    this.samples.push({ ...s, dx, dy, cut, still });
  }

  get count(): number {
    return this.samples.length;
  }

  /** The problems found, in time order. */
  finish(): CullIssue[] {
    const R = CULL_RULES, S = this.samples, n = S.length;
    if (!n) return [];
    const black = S.map((s) => s.luma < R.blackLuma && s.dark > R.blackShare);
    const dark = S.map((s, i) => !black[i] && s.luma < R.darkLuma);
    const bright = S.map((s) => s.bright > R.brightShare || s.luma > R.brightLuma);
    // Focus and shake are only judged on pictures that are neither too dark, blown out nor flat.
    const judge = S.map((s, i) => !black[i] && !dark[i] && !bright[i] && s.contrast >= R.minContrast);

    // Blurry: weak edges, either outright or compared with this clip's own sharp frames.
    const sharpFrames = S.filter((_s, i) => judge[i]).map((s) => s.sharp).sort((a, b) => a - b);
    const ref = sharpFrames.length ? sharpFrames[Math.floor(sharpFrames.length * 0.9)] : 0;
    const blur = S.map((s, i) => judge[i] && (s.sharp < R.blurAbs || (s.sharp < R.blurSoft && s.sharp < ref * R.blurRel)));

    // Shaky: take away the smooth camera path (one-second average), then average what is left.
    const half = 5;
    const avg = (arr: number[], i: number) => {
      let s = 0, c = 0;
      for (let k = Math.max(0, i - half); k <= Math.min(n - 1, i + half); k++) { s += arr[k]; c++; }
      return s / c;
    };
    const dxs = S.map((s) => s.dx), dys = S.map((s) => s.dy);
    const jitter = S.map((_s, i) => Math.hypot(dxs[i] - avg(dxs, i), dys[i] - avg(dys, i)));
    // Each frame's shake (the one-second average of what is left), or −1 where it cannot be judged.
    const score = S.map((_s, i) => {
      if (!judge[i]) return -1;
      let s = 0, c = 0;
      for (let k = Math.max(0, i - half); k <= Math.min(n - 1, i + half); k++) if (!S[k].cut) { s += jitter[k]; c++; }
      return c >= half ? s / c : -1;
    });
    const shaky = score.map((v) => v > R.shake);
    this.shake = shakeCurve(score);

    const frozen = S.map((s, i) => i > 0 && !black[i] && s.still <= R.frozenStill);

    const out: CullIssue[] = [];
    // A frozen picture must repeat without a break; other problems may flicker in and out.
    const add = (kind: CullIssueKind, flags: boolean[]) => { for (const r of runs(flags, kind === 'frozen' ? 0 : R.joinGap, R.minLength[kind])) out.push({ kind, ...r }); };
    add('black', black);
    add('dark', dark);
    add('bright', bright);
    add('blur', blur);
    add('shaky', shaky);
    add('frozen', frozen);
    return out.sort((a, b) => a.from - b.from || a.to - b.to);
  }
}

/** Per-frame shake scores as the kept curve: the highest of each half second, ×10 000 and rounded; −1 when none judged. */
export function shakeCurve(score: number[], step = CULL_STEP): number[] {
  const per = Math.max(1, Math.round(SHAKE_STEP / step)), out: number[] = [];
  for (let i = 0; i < score.length; i += per) {
    const v = Math.max(-1, ...score.slice(i, i + per));
    out.push(v < 0 ? -1 : Math.round(v * 10000));
  }
  return out;
}

/** Turns per-frame flags into time ranges: short gaps joined, short runs dropped. */
export function runs(flags: boolean[], joinGap: number, minLength: number, step = CULL_STEP): Array<{ from: number; to: number }> {
  const raw: Array<{ from: number; to: number }> = [];
  let start = -1;
  for (let i = 0; i <= flags.length; i++) {
    const on = i < flags.length && flags[i];
    if (on && start < 0) start = i;
    else if (!on && start >= 0) { raw.push({ from: start * step, to: i * step }); start = -1; }
  }
  const joined: Array<{ from: number; to: number }> = [];
  for (const r of raw) {
    const last = joined[joined.length - 1];
    if (last && r.from - last.to <= joinGap + 1e-9) last.to = r.to;
    else joined.push({ ...r });
  }
  const round = (t: number) => Math.round(t * 1000) / 1000;
  return joined.filter((r) => r.to - r.from >= minLength - 1e-9).map((r) => ({ from: round(r.from), to: round(r.to) }));
}
