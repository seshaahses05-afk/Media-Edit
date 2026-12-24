// What an export of the sequence needs: every visible video clip, lowest track first,
// for FFmpeg to lay on a black picture at the output size, and every sound clip mixed. When each part is simply one
// untouched piece of the opened video (and only its own sound is heard), the export is made the way it always was,
// from the video's own file — so old edits come out the same, and the quick copy (no re-encoding) still works.
// Pure; tested.
import { piecesIn } from './sequence.js';
import { mixList, trackGain, type SoundClip, type SoundTrack } from './sound-tracks.js';
import { clipText, type VideoClip, type VideoTrack } from './video-tracks.js';
import type { ReelText } from '../reel/reel-items.js';

export interface SeqSource {
  path: string; video: readonly VideoClip[]; vtracks: readonly VideoTrack[]; sound: readonly SoundClip[]; stracks: readonly SoundTrack[];
}

/** A video clip as an export lays it (opacity 0–1; Pen points as factors). */
export type SeqOutClip = Pick<VideoClip, 'path' | 'image' | 'track' | 'start' | 'offset' | 'length' | 'x' | 'y' | 'size' | 'fadeIn' | 'fadeOut' | 'speed' | 'r'> & {
  opacity: number; pts?: Array<{ t: number; v: number }>;
  /** Split screen's grid box. */
  cell?: { x: number; y: number; w: number; h: number };
  /** A text clip: its words as drawn; the Video tool makes them a picture before the export is sent. */
  text?: ReelText;
};

const near = (a: number, b: number) => Math.abs(a - b) < 1e-3;

/** The clips that can be seen: not on a hidden track, not see-through, bottom track first. */
export function seenClips(src: SeqSource): VideoClip[] {
  return src.video.filter((c) => !src.vtracks[c.track]?.hidden && c.length > 0.01 && (c.opacity > 0 || !!c.pts?.length))
    .slice().sort((a, b) => a.track - b.track || a.start - b.start);
}

/**
 * Sequence time [a, b) as a range of the opened video's own file, when it is one untouched piece of it (filling the
 * frame, fully seen, no fades or Pen points) with nothing else seen, and nothing heard but its own sound in step with
 * it (or nothing at all). `volume`: that sound's (1 = 100 %); `clip`: the piece's clip. Else null.
 */
export function plainRange(src: SeqSource, a: number, b: number): { start: number; end: number; volume: number; mute: boolean; clip: VideoClip } | null {
  const pics = piecesIn(seenClips(src), a, b);
  if (pics.length !== 1) return null;
  const p = pics[0], c = p.clip;
  const untouched = c.path === src.path && !c.image && !c.speed && !c.r && c.x === 50 && c.y === 50 && c.size === 100 && c.opacity === 100 && !c.pts?.length && !c.fadeIn && !c.fadeOut && !c.cell;
  if (!untouched || !near(p.length, b - a)) return null;
  const range = { start: p.fileFrom, end: p.fileFrom + (b - a), clip: c };
  const heard = piecesIn(src.sound.filter((s) => trackGain(src.stracks, s.track) > 0 && (s.volume > 0 || !!s.pts?.length)), a, b);
  if (!heard.length) return { ...range, volume: 1, mute: true };
  const h = heard[0];
  if (heard.length !== 1 || h.clip.path !== src.path || h.clip.speed || h.clip.pts?.length || !near(h.length, b - a) || !near(h.fileFrom, p.fileFrom)) return null;
  return { ...range, volume: (h.clip.volume / 100) * trackGain(src.stracks, h.clip.track), mute: false };
}

/** The export's clips: every seen clip as the export lays it, with its Reframe `frame` when `frameOf` gives one. */
export function seqOutClips<F>(src: SeqSource, frameOf: (c: VideoClip) => F | null = () => null): Array<SeqOutClip & { frame?: F }> {
  return seenClips(src).map((c) => {
    const frame = frameOf(c);
    return {
      path: c.path, image: c.image, track: c.track, start: c.start, offset: c.offset, length: c.length,
      x: c.x, y: c.y, size: c.size, opacity: c.opacity / 100, fadeIn: c.fadeIn, fadeOut: c.fadeOut,
      ...(c.speed && !c.image ? { speed: c.speed } : {}), ...(c.r ? { r: c.r } : {}),
      ...(c.pts?.length ? { pts: c.pts.map((q) => ({ t: q.t, v: q.v / 100 })) } : {}),
      ...(frame ? { frame } : {}),
      ...(c.cell ? { cell: { ...c.cell } } : {}),
      ...(c.text ? { text: clipText(c)! } : {}),
    };
  });
}

/**
 * The parts `segments` (sequence time) as the opened video's own file ranges, when every one is plain and they all
 * have the same sound volume; else null. A part that is not the sequence (`own: false`: a reel's added clip) stays.
 */
export function plainParts(src: SeqSource, segments: ReadonlyArray<{ start: number; end: number; own: boolean }>): { segments: Array<{ start: number; end: number }>; volume: number; mute: boolean; clips: VideoClip[] } | null {
  const out: Array<{ start: number; end: number }> = [], clips: VideoClip[] = [];
  let level: { volume: number; mute: boolean } | null = null;
  for (const s of segments) {
    if (!s.own) { out.push({ start: s.start, end: s.end }); continue; }
    const r = plainRange(src, s.start, s.end);
    if (!r) return null;
    const lv = { volume: r.mute ? 1 : r.volume, mute: r.mute };
    if (level && (level.mute !== lv.mute || !near(level.volume, lv.volume))) return null;
    level = lv;
    out.push({ start: r.start, end: r.end });
    clips.push(r.clip);
  }
  return { segments: out, ...(level ?? { volume: 1, mute: true }), clips };
}

/** Every sound an export of the sequence mixes (the video's own sound is a clip like the others). */
export const seqSounds = (src: SeqSource): ReturnType<typeof mixList> => mixList(src.sound, src.stracks);
