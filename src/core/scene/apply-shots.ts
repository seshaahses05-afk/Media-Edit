// Scene detect: the shots found, cut into the timeline as "Apply a cut
// at each detected cut point". Only the given pieces of the opened video are cut, where each new shot starts in its
// file; clips, places and lengths stay, so nothing moves. Pure; tested.
import { fileSpan, speedOf } from '../edit/clip-speed.js';
import { MIN_PIECE, splitClip, type TrackClip } from '../edit/timeline-edits.js';

/** The clips with each `isPiece` clip cut at every shot start (`cuts`: seconds in its file) that falls inside it. */
export function splitAtShots<T extends TrackClip>(clips: readonly T[], isPiece: (c: T) => boolean, cuts: readonly number[], newId: () => number): T[] {
  return clips.flatMap((c) => {
    if (!isPiece(c) || c.image) return [c];
    const sp = speedOf(c), span = fileSpan(c);
    let pieces: T[] = [c], id = c.id;
    for (const f of [...cuts].sort((a, b) => a - b)) {
      if (f <= c.offset || f >= c.offset + span) continue;
      const t = c.start + (f - c.offset) / sp;
      if (t - c.start < MIN_PIECE || c.start + c.length - t < MIN_PIECE) continue;
      const next = newId(), after = splitClip(pieces, id, t, next);
      if (after.length > pieces.length) { pieces = after; id = next; }
    }
    return pieces;
  });
}

/**
 * Where each shot starts on the timeline, for its marker: every cut (seconds in the file) inside a piece, a piece's own
 * first frame included — once the timeline is cut, every shot starts on one.
 */
export function shotMarks(pieces: ReadonlyArray<{ start: number; offset: number; length: number; speed?: number }>, cuts: readonly number[]): number[] {
  const out: number[] = [];
  for (const p of pieces) {
    const sp = speedOf(p), span = p.length * sp;
    for (const c of cuts) if (c > p.offset - 1e-3 && c < p.offset + span - 1e-3) out.push(p.start + (c - p.offset) / sp);
  }
  return out.sort((a, b) => a - b);
}

interface Linked { id: number; start: number; offset: number; length: number; link?: number }
type Piece = TrackClip & Linked & { fadeIn?: number; fadeOut?: number; rev?: unknown };

/**
 * "Replace": the pieces become the whole video again, from the start of the timeline, each picture's own sound with
 * it. Null when that cannot be done without touching other work: another file or a sped-up or reversed clip among
 * them, or a sound clip in the way.
 */
export function wholeVideo<V extends Piece, S extends Linked & { track: number }>(video: readonly V[], sound: readonly S[], isPiece: (c: V) => boolean): { video: V[]; sound: S[] } | null {
  const pieces = video.filter(isPiece).sort((a, b) => a.start - b.start);
  if (!pieces.length || video.some((c) => c.track === pieces[0].track && !isPiece(c)) || pieces.some((c) => speedOf(c) !== 1 || c.rev)) return null;
  const first = pieces[0], last = pieces[pieces.length - 1], length = first.fileDur;
  const whole: V = { ...first, start: 0, offset: 0, length, ...('fadeOut' in last ? { fadeOut: last.fadeOut } : {}) };
  const links = new Set(pieces.flatMap((c) => (c.link === undefined ? [] : [c.link])));
  const own = first.link === undefined ? undefined : sound.find((s) => s.link === first.link);
  const kept = sound.filter((s) => s.link === undefined || !links.has(s.link));
  if (own && kept.some((s) => s.track === own.track && s.start < length - 1e-6 && 0 < s.start + s.length - 1e-6)) return null;
  return {
    video: [whole, ...video.filter((c) => !isPiece(c))],
    sound: own ? [{ ...own, start: 0, offset: 0, length }, ...kept] : kept,
  };
}
