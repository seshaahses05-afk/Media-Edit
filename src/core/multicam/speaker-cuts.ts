// Auto edit's speaker cuts: one person full screen at a time — whoever is
// talking. When both talk the one on screen stays; in a pause the last speaker stays; before anyone speaks, the first
// speaker is shown. Every shot lasts at least `minShot` seconds (a laugh or a quick "yes" does not flicker). Pure.
import { STEP } from './speakers.js';

/** One shot: from … to (s) and the cameras seen (their numbers). */
export interface Shot { from: number; to: number; cams: number[] }

/**
 * `talk`: for each STEP moment from `from`, the indexes of the people speaking (whoSpeaks). `cams[i]`: person i's
 * camera number in the shots. Returns full-screen shots covering the whole stretch.
 */
export function speakerCuts(talk: readonly number[][], from: number, cams: readonly number[], minShot = 2): Shot[] {
  if (!talk.length || !cams.length) return [];
  // Who is on screen at each moment: the current speaker stays while they talk (also over the other) and in pauses.
  const on: number[] = [];
  let cur: number | null = null;
  for (const who of talk) {
    if (who.length && (cur === null || !who.includes(cur))) cur = who[0];
    on.push(cur ?? -1);
  }
  const first = on.find((p) => p >= 0) ?? 0;
  let shots: Shot[] = [];
  on.forEach((p, k) => {
    const cam = cams[p >= 0 ? p : first] ?? cams[0], t = from + k * STEP, last = shots[shots.length - 1];
    if (last && last.cams[0] === cam) last.to = t + STEP;
    else shots.push({ from: t, to: t + STEP, cams: [cam] });
  });
  // Short shots go into the longer neighbour, shortest first, until every shot is long enough.
  for (let guard = 0; guard < 10000 && shots.length > 1; guard++) {
    let i = -1;
    shots.forEach((s, j) => { if (s.to - s.from < minShot && (i < 0 || s.to - s.from < shots[i].to - shots[i].from)) i = j; });
    if (i < 0) break;
    const a = shots[i - 1], b = shots[i + 1];
    const into = !a ? b : !b ? a : a.to - a.from >= b.to - b.from ? a : b;
    if (into === a) a.to = shots[i].to; else b.from = shots[i].from;
    shots.splice(i, 1);
    shots = shots.reduce<Shot[]>((out, s) => {
      const l = out[out.length - 1];
      if (l && l.cams[0] === s.cams[0]) l.to = s.to; else out.push({ ...s });
      return out;
    }, []);
  }
  return shots.map((s) => ({ ...s, from: Math.round(s.from * 1000) / 1000, to: Math.round(s.to * 1000) / 1000 }));
}
