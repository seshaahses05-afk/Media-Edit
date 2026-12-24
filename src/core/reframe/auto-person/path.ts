// Auto Reframe · follow person: from the people found in each sampled frame to a smooth
// camera path, then to ◆ keyframes (only where the movement really changes). Pure; shared by the preview and the
// export, which use the keyframes exactly like Manual mode.
// People are linked from sample to
// sample into tracks, so ONE person is followed through the clip (not the biggest one in each sample); a short
// disappearance is bridged; and after smoothing the frame is kept so the person stays inside it with a margin.
import { placePicture, type ReframeKey } from '../../edit/reframe.js';
import type { PersonBox } from './detect.js';
import { linkTracks, type Track } from './tracks.js';

/** One sampled frame: its time (s) and the people found (parts 0–1 of the picture, best first). */
export interface PersonSample { t: number; people: PersonBox[] }

export interface AutoPathOptions {
  /** Source picture and output frame sizes (any units, only their shapes matter). */
  vw: number; vh: number; W: number; H: number;
  /** Zoom (100 = the picture just covers the frame). */
  zoom: number;
  /** Fit modes: the picture fits inside the frame instead of covering it. */
  fit?: boolean;
  /** Keep two people in frame when they both fit; otherwise follow the main person. */
  keepBoth: boolean;
  /** The Smoothness slider, 0 (Quick) … 100 (Very smooth). */
  smooth: number;
}

export interface AutoPath {
  keys: ReframeKey[];
  /** Stretches (s) with nobody found: the frame holds still there; marked on the timeline to check. */
  gaps: Array<{ from: number; to: number }>;
}

/** Room a person needs side to side, as a part of their upper-body circle (it also takes in raised arms). */
const BODY_WIDTH = 0.7;
/** Ignore moves smaller than this (in % of the frame's travel): no shaking. */
const DEAD_ZONE = 4;
/** Keyframes are kept only where the path bends by more than this (%). */
const KEY_TOLERANCE = 0.75;
const MIN_GAP = 1;
/** Nobody (or not the followed person) for up to this long: the frame glides across instead of holding, then jumping. */
const BRIDGE = 2;
/** A second person is kept with the first only when seen for at least this long (no passer-by). */
const PARTNER_MIN = 1;
/** Two people join when they fill at most this much of the frame's width, and part above `PAIR_LEAVE` (no flicker). */
const PAIR_JOIN = 0.85, PAIR_LEAVE = 0.95;
/** Room kept between the person and the frame's sides (part of the frame's width / height). */
const SIDE_MARGIN = 0.06, FACE_MARGIN = 0.15;

/** Where to look for the face (0–1): the detector's face, or a little below the top of the body box. */
const faceY = (p: PersonBox) => (Number.isFinite(p.fy) ? p.fy : p.y + 0.25 * p.h);
const centreX = (p: PersonBox) => p.x + p.w / 2;

/**
 * What each sample keeps in view: the people's room (lo – hi, 0–1) for framing, the core that must stay inside (the
 * middle of each body: face and chest, so a wide body or raised arms do not make the frame copy every move), its
 * centre, and the followed face.
 */
interface Want { lo: number; hi: number; coreLo: number; coreHi: number; cx: number; fx: number; fy: number }
/** The middle of the upper-body circle that must stay inside the frame. */
const CORE = 0.5;

/** The followed person in each sample (their box, or one in between where they were briefly not found). */
function followed(samples: PersonSample[], tracks: Track[]): Array<{ box: PersonBox; track: number } | null> {
  const n = samples.length, owner = new Array<number>(n).fill(-1);
  // The best track (big, near the middle, seen long) owns its time; others only fill the time it is not there.
  const order = tracks.map((_t, k) => k).sort((a, b) => tracks[b].weight - tracks[a].weight);
  for (const k of order) for (let i = tracks[k].first; i <= tracks[k].last; i++) if (owner[i] === -1) owner[i] = k;
  return owner.map((k, i) => {
    if (k < 0) return null;
    const tr = tracks[k], at = tr.at.get(i);
    if (at) return { box: at, track: k };
    // Not found here but before and after (within the track): in between, by time.
    let a = i, b = i;
    while (a > tr.first && !tr.at.has(a)) a--;
    while (b < tr.last && !tr.at.has(b)) b++;
    const A = tr.at.get(a), B = tr.at.get(b);
    if (!A || !B) return A ? { box: A, track: k } : B ? { box: B, track: k } : null;
    const f = (samples[i].t - samples[a].t) / Math.max(1e-6, samples[b].t - samples[a].t), mix = (u: number, v: number) => u + (v - u) * f;
    return { box: { x: mix(A.x, B.x), y: mix(A.y, B.y), w: mix(A.w, B.w), h: mix(A.h, B.h), fx: mix(A.fx, B.fx), fy: mix(faceY(A), faceY(B)), score: 0 }, track: k };
  });
}

/** Per sample what to keep in view, the followed person with a second one when "keep both" and they fit (with hysteresis). */
function wants(samples: PersonSample[], tracks: Track[], keepBoth: boolean, cw: number): Array<Want | null> {
  const main = followed(samples, tracks);
  const half = (p: PersonBox) => (p.w * BODY_WIDTH) / 2;
  let partner = -1;
  return main.map((m, i) => {
    if (!m) { partner = -1; return null; }
    const S = m.box, core = (p: PersonBox) => (p.w * CORE) / 2;
    const fxS = Number.isFinite(S.fx) ? S.fx : centreX(S);
    const own: Want = { lo: centreX(S) - half(S), hi: centreX(S) + half(S), coreLo: centreX(S) - core(S), coreHi: centreX(S) + core(S), cx: centreX(S), fx: fxS, fy: faceY(S) };
    if (!keepBoth) return own;
    const span = (p: PersonBox) => [Math.min(own.lo, centreX(p) - half(p)), Math.max(own.hi, centreX(p) + half(p))] as const;
    const seen = (k: number) => samples[tracks[k].last].t - samples[tracks[k].first].t >= PARTNER_MIN - 1e-6;
    // Stay with the same second person while they still fit; else the nearest one (seen long enough) that fits well.
    const keep = partner >= 0 && partner !== m.track ? tracks[partner].at.get(i) : undefined;
    let other: PersonBox | undefined;
    if (keep && span(keep)[1] - span(keep)[0] <= cw * PAIR_LEAVE) other = keep;
    else {
      partner = -1;
      let best = Infinity;
      tracks.forEach((tr, k) => {
        const p = tr.at.get(i);
        if (!p || k === m.track || !seen(k)) return;
        const [lo, hi] = span(p), d = Math.abs(centreX(p) - own.cx);
        if (hi - lo <= cw * PAIR_JOIN && d < best) { best = d; other = p; partner = k; }
      });
    }
    if (!other) return own;
    const [lo, hi] = span(other), o2 = other;
    return { ...own, lo, hi, cx: (lo + hi) / 2, coreLo: Math.min(own.coreLo, centreX(o2) - core(o2)), coreHi: Math.max(own.coreHi, centreX(o2) + core(o2)) };
  });
}

/** The camera path: per sample a position (x, y in %), the followed person kept in frame, gaps bridged or held. */
export function buildAutoPath(samples: PersonSample[], o: AutoPathOptions): AutoPath {
  // How much of the picture the frame shows (1 = all of it along that side).
  const pic = placePicture(o.vw, o.vh, o.W, o.H, !!o.fit, { x: 0, y: 0, z: o.zoom });
  const cw = Math.min(1, o.W / pic.w), ch = Math.min(1, o.H / pic.h);
  // Frame centre (0–1) ↔ position (%); faces sit a little above the middle of the frame, as in a normal shot.
  const toX = (c: number) => (cw < 1 ? clamp(((c - cw / 2) / (1 - cw)) * 100) : 50);
  const toY = (c: number) => (ch < 1 ? clamp(((c - ch / 2) / (1 - ch)) * 100) : 50);
  const tracks = linkTracks(samples);
  const want = wants(samples, tracks, o.keepBoth, cw);
  const gaps: AutoPath['gaps'] = [];
  let gapStart: number | null = null;
  samples.forEach((s, i) => {
    if (s.people.length) { if (gapStart !== null && s.t - gapStart >= MIN_GAP) gaps.push({ from: gapStart, to: s.t }); gapStart = null; } else if (gapStart === null) gapStart = s.t;
  });
  const end = samples[samples.length - 1]?.t;
  if (gapStart !== null && end !== undefined && end - gapStart >= MIN_GAP) gaps.push({ from: gapStart, to: end });

  // The aim in each sample (frame centre, 0–1); nothing to follow: in between when short, else held.
  const aimX: Array<number | null> = want.map((w) => (w ? w.cx : null));
  const aimY: Array<number | null> = want.map((w) => (w ? w.fy + ch * 0.12 : null));
  const times = samples.map((s) => s.t);
  const fx = fillGaps(aimX, times), fy = fillGaps(aimY, times);
  const per = rate(samples);
  const smoothX = smoothPath(fx.map(toX), o.smooth, per);
  const smoothY = smoothPath(fy.map(toY), o.smooth, per);
  // Kept inside: where the smoothing (or the shake filter) would leave the person at the edge, the frame moves just enough.
  const points = samples.map((s, i) => {
    const w = want[i];
    let x = smoothX[i], y = smoothY[i];
    if (w && cw < 1) {
      // The core inside with room at the sides; when even that is wider than the frame, at least the face.
      const m = SIDE_MARGIN * cw;
      let lo = w.coreHi - cw / 2 + m, hi = w.coreLo + cw / 2 - m;
      if (lo > hi) { const fm = 0.2 * cw; lo = w.fx - cw / 2 + fm; hi = w.fx + cw / 2 - fm; }
      x = Math.min(toX(hi), Math.max(toX(lo), x));
    }
    if (w && ch < 1) {
      const m = FACE_MARGIN * ch;
      y = Math.min(toY(w.fy + ch / 2 - m), Math.max(toY(w.fy - ch / 2 + m), y));
    }
    return { t: s.t, x: Number.isFinite(x) ? x : 50, y: Number.isFinite(y) ? y : 50 };
  });
  const keys = simplify(points, KEY_TOLERANCE).map((p) => ({ t: round(p.t, 3), x: round(p.x, 1), y: round(p.y, 1), z: o.zoom }));
  return { keys, gaps };
}

/** Samples with nothing to follow: before the first / after the last, the nearest; between, in between when short, else held. */
export function fillGaps(v: Array<number | null>, times: number[]): number[] {
  const out = v.slice();
  const first = out.findIndex((x) => x !== null);
  if (first < 0) return out.map(() => 0.5);
  for (let i = 0; i < first; i++) out[i] = out[first];
  for (let i = first + 1; i < out.length; i++) {
    if (out[i] !== null) continue;
    let j = i;
    while (j < out.length && out[j] === null) j++;
    const a = out[i - 1] as number, b = j < out.length ? (out[j] as number) : a;
    const span = j < out.length ? times[j] - times[i - 1] : Infinity;
    for (let k = i; k < j; k++) out[k] = span <= BRIDGE ? a + ((b - a) * (times[k] - times[i - 1])) / span : a;
    i = j;
  }
  return out as number[];
}

function rate(samples: PersonSample[]): number {
  return samples.length > 1 ? (samples.length - 1) / Math.max(1e-6, samples[samples.length - 1].t - samples[0].t) : 1;
}

/**
 * No shaking: small moves are ignored (dead zone), then the path is averaged over a stretch of time that grows
 * with the Smoothness slider (about 0.3 s for Quick up to 2.5 s for Very smooth).
 */
export function smoothPath(values: number[], smooth: number, perSecond: number): number[] {
  const held: number[] = [];
  let cur = Number.isFinite(values[0]) ? values[0] : 50;
  for (const v of values) { if (Number.isFinite(v) && Math.abs(v - cur) > DEAD_ZONE) cur = v; held.push(cur); }
  const k = Math.max(0, Math.round(((0.3 + (2.2 * Math.max(0, Math.min(100, smooth))) / 100) * perSecond) / 2));
  return held.map((_v, i) => {
    let s = 0, n = 0;
    for (let j = Math.max(0, i - k); j <= Math.min(held.length - 1, i + k); j++) { s += held[j]; n++; }
    return s / n;
  });
}

/** Keeps only the points where the path bends by more than `tol` (first and last always kept). */
export function simplify<P extends { t: number; x: number; y: number }>(pts: P[], tol: number): P[] {
  if (pts.length <= 2) return pts.slice();
  let worst = 0, at = 0;
  const a = pts[0], b = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const f = (pts[i].t - a.t) / Math.max(1e-9, b.t - a.t);
    const d = Math.max(Math.abs(pts[i].x - (a.x + (b.x - a.x) * f)), Math.abs(pts[i].y - (a.y + (b.y - a.y) * f)));
    if (d > worst) { worst = d; at = i; }
  }
  if (worst <= tol) return [a, b];
  return [...simplify(pts.slice(0, at + 1), tol).slice(0, -1), ...simplify(pts.slice(at), tol)];
}

const clamp = (v: number) => Math.min(100, Math.max(0, v));
const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;
