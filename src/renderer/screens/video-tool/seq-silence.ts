// Remove silence on the Video tool's sequence: where the sequence
// has someone speaking — every sound clip that can be heard, at its place, trim and volume — and Advanced (Cut)'s
// Remove silence, which cuts everything else (silence and background noise) between In and Out out of every track and
// closes the gaps (one Undo step).
import { keptSpans, type Span } from '../../../core/audio/silence.js';
import { combineSpeech, findSpeechGaps, type SpeechTrack } from '../../../core/audio/speech.js';
import { seqSounds, type SeqSource } from '../../../core/edit/seq-out.js';
import { toast } from '../../components/modal.js';
import { openSilenceDialog } from '../../components/silence-dialog.js';
import { fileSpeech, isHeard } from '../../lib/file-speech.js';

/** The sequence's speech from 0 to `length` (on its own clock), or null when nothing in it can be heard or read. */
export async function seqSpeech(src: SeqSource, length: number): Promise<SpeechTrack | null> {
  const sounds = seqSounds(src);
  if (!sounds.length) return null;
  if (sounds.some((s) => !isHeard(s.path))) toast('Listening for speech…', 1500);
  const list: Array<{ track: SpeechTrack; offset: number; span: Span; gain: number; speed: number }> = [];
  for (const s of sounds) {
    const track = await fileSpeech(s.path);
    const sp = s.speed ?? 1;
    if (track) list.push({ track, offset: s.start - s.offset / sp, span: { start: s.start, end: s.start + s.length }, gain: s.volume, speed: sp });
  }
  return list.length ? combineSpeech(list, 0, length) : null;
}

/** A talking stretch shorter than this is not made a part. */
const MIN_TALK = 0.2;

export interface CutSilenceHost {
  seq(): SeqSource;
  /** The sequence's length, and the In / Out the parts are made in. */
  length(): number;
  range(): { from: number; to: number };
  /** The silent stretches (timeline time) cut out of every track, the gaps closed (one Undo step). */
  cut(spans: Span[]): void;
}

/** Advanced (Cut): Remove silence between In and Out. */
export async function removeCutSilence(h: CutSilenceHost): Promise<void> {
  const { from, to } = h.range();
  if (to - from < MIN_TALK) return;
  const l = await seqSpeech(h.seq(), h.length());
  if (!l) { toast('Nothing on the timeline has sound the app can read (Remove silence needs FFmpeg).', 3200); return; }
  const find = (strength: number) => findSpeechGaps(l, strength, from, to);
  openSilenceDialog({ total: to - from, find: (st) => find(st).map((s) => ({ start: s.start - from, end: s.end - from })) }, (st) => {
    const silent = find(st), talk = keptSpans(silent, from, to).filter((k) => k.end - k.start >= MIN_TALK);
    if (!talk.length) { toast('Nobody speaks here: nothing was cut.', 2600); return; }
    h.cut(silent);
    const gone = silent.reduce((n, x) => n + x.end - x.start, 0);
    toast(`${silent.length} silent stretch${silent.length === 1 ? '' : 'es'} cut out: the timeline is ${gone.toFixed(1)} s shorter.`, 2800);
  });
}
