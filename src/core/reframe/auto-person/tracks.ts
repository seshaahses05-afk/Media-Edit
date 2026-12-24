// Auto Reframe: the people found in each sample linked into tracks — the same person from sample to sample —
// so one person can be followed through a clip even when someone bigger walks past. Matched by where each person was
// heading and how big they are; a person not found for up to 2 s keeps their track. Pure; tested.
import type { PersonBox } from './detect.js';

export interface Track {
  /** The person in each sample (by sample index) where found. */
  at: Map<number, PersonBox>;
  first: number; last: number;
  /** How much this person counts as "the one to follow": big, near the middle and long in view. */
  weight: number;
}

/** Up to this long unseen, a person keeps their track. */
const KEEP_FOR = 2;
/** How far a person may move between samples (in their own widths), plus this much per second unseen. */
const STEP = 0.9, STEP_PER_S = 0.9;
/** Size may change this much between samples (turning, walking nearer) and still be the same person. */
const SIZE_RATIO = 1.8;

const cx = (p: PersonBox) => p.x + p.w / 2;
const cy = (p: PersonBox) => p.y + p.h / 2;
/** One sample's worth for following: the square root of the size (so a big passer-by does not win at once), centre, sureness. */
const worth = (p: PersonBox) => Math.sqrt(Math.max(0, p.w * p.h)) * (1 - 0.6 * Math.abs(cx(p) - 0.5)) * (Number.isFinite(p.score) ? p.score : 0.5);

export function linkTracks(samples: Array<{ t: number; people: PersonBox[] }>): Track[] {
  const tracks: Track[] = [];
  samples.forEach((s, i) => {
    const live = tracks.filter((tr) => s.t - samples[tr.last].t <= KEEP_FOR + 1e-6);
    const pairs: Array<{ tr: Track; p: PersonBox; cost: number }> = [];
    for (const tr of live) {
      const last = tr.at.get(tr.last)!, dt = s.t - samples[tr.last].t;
      // Where they were heading (from their last two sightings), a little.
      const prevI = [...tr.at.keys()].filter((k) => k < tr.last).pop();
      const prev = prevI !== undefined ? tr.at.get(prevI)! : undefined;
      const v = prev ? (cx(last) - cx(prev)) / Math.max(1e-6, samples[tr.last].t - samples[prevI!].t) : 0;
      const px = cx(last) + Math.max(-0.5, Math.min(0.5, v)) * Math.min(dt, 1);
      for (const p of s.people) {
        const size = (last.w + p.w) / 2, ratio = Math.max(p.w / last.w, last.w / p.w);
        if (!(ratio <= SIZE_RATIO)) continue;
        const d = Math.hypot(cx(p) - px, (cy(p) - cy(last)) * 0.7) / Math.max(1e-6, size);
        if (d <= STEP + STEP_PER_S * dt) pairs.push({ tr, p, cost: d + 0.3 * Math.log(ratio) });
      }
    }
    pairs.sort((a, b) => a.cost - b.cost);
    const usedT = new Set<Track>(), usedP = new Set<PersonBox>();
    for (const { tr, p } of pairs) {
      if (usedT.has(tr) || usedP.has(p)) continue;
      usedT.add(tr); usedP.add(p);
      tr.at.set(i, p); tr.last = i; tr.weight += worth(p);
    }
    for (const p of s.people) if (!usedP.has(p)) tracks.push({ at: new Map([[i, p]]), first: i, last: i, weight: worth(p) });
  });
  return tracks;
}
