// An export of the Video tool's sequence. Each request is made from the sequence:
// when every part is one untouched piece of the opened video with only its own sound (and, in Reframe, they share
// one framing), it stays the request it always was, on the video's own file (old edits come out the same; Fast can
// copy); otherwise its picture is built from all the clips and every sound is mixed.
import { plainParts, seqOutClips, seqSounds, type SeqSource } from '../../../core/edit/seq-out.js';
import type { ExportRequest, SeqFrame } from '../../../shared/types.js';

export interface SeqPicture {
  /** The picture's size when the request has no Reframe (Cut: the video's own, upright). */
  w: number; h: number; fps: number;
  /** Reframe per clip: a clip's own framing (null: laid by its place and size). Without it, Cut's places and sizes. */
  frameOf?: (clip: SeqSource['video'][number]) => SeqFrame | null;
  /** Cut's own output shape: the picture is always built, at w × h. */
  shaped?: boolean;
}

/** The request's Reframe settings with a clip's framing. */
function withFrame(rf: NonNullable<ExportRequest['reframe']>, f: SeqFrame): NonNullable<ExportRequest['reframe']> {
  return { ...rf, position: f.x, positionY: f.y, zoom: f.z, rotation: f.r, keys: [], motion: f.motion, smooth: f.smooth, srcW: f.srcW ?? rf.srcW, srcH: f.srcH ?? rf.srcH };
}

export function fromSequence(req: ExportRequest, src: SeqSource, pic: SeqPicture): ExportRequest {
  const own = req.segments.map((s, i) => ({ ...s, own: !req.reel?.clips?.[i] }));
  const plain = plainParts(src, own), rf = req.reframe;
  if (plain && !pic.shaped) {
    const old = { ...req, segments: plain.segments, volume: plain.volume, mute: plain.mute, sounds: [], overlays: [], hideMain: false };
    if (!pic.frameOf || !rf) return old;
    // Reframe: the old request when the parts' clips are all framed the same way.
    const frames = plain.clips.map((c) => pic.frameOf!(c)), first = frames[0];
    if (!first && !frames.length) return old;
    if (first && frames.every((f) => f && JSON.stringify(f) === JSON.stringify(first))) return { ...old, reframe: withFrame(rf, first) };
  }
  const clips = seqOutClips(src, (c) => (pic.frameOf ? pic.frameOf(c) : null));
  return {
    ...req, volume: 1, mute: true, sounds: seqSounds(src), overlays: [], hideMain: false,
    seq: { width: rf?.width ?? pic.w, height: rf?.height ?? pic.h, fps: pic.fps, fill: rf?.fill ?? 'black', color: rf?.color ?? '#000000', clips },
  };
}
