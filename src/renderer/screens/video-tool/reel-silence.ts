// Remove silence in Reel: reads the sound of every part that has some (the
// sequence's, or an added clip's own; photos and silent clips are left whole), opens the Remove silence window, and cuts the
// silences out of the reel in one Undo step (core/reel/silence-cut.ts).
import type { Span } from '../../../core/audio/silence.js';
import { findSpeechGaps } from '../../../core/audio/speech.js';
import { reelLength } from '../../../core/reel/reel.js';
import { cutSilences, removedOnReel } from '../../../core/reel/silence-cut.js';
import { toast } from '../../components/modal.js';
import { openSilenceDialog } from '../../components/silence-dialog.js';
import { fileSpeech, isHeard } from '../../lib/file-speech.js';
import type { ReelCtx } from './reel-actions.js';
import { seqSpeech } from './seq-silence.js';

export async function removeReelSilence(c: ReelCtx): Promise<void> {
  const s = c.st();
  // The video's parts are pieces of the sequence: they hear what it sounds like there; an added clip its own file.
  const clips = [...new Set(s.parts.filter((p) => p.src && p.hasAudio && !p.image).map((p) => p.src!))];
  const mainEnd = Math.max(0, ...s.parts.filter((p) => !p.src).map((p) => p.end));
  const main = mainEnd > 0 ? await seqSpeech(c.host.sequence(), mainEnd) : null;
  if (clips.some((f) => !isHeard(f))) toast('Listening for speech…', 1500);
  const heard = new Map(await Promise.all(clips.map(async (f) => [f, await fileSpeech(f)] as const)));
  const of = (i: number) => { const p = s.parts[i]; return p.image ? null : p.src ? (p.hasAudio ? heard.get(p.src) ?? null : null) : main; };
  if (!s.parts.some((_p, i) => of(i))) { toast('This reel has no sound the app can read (Remove silence needs FFmpeg).', 3200); return; }
  // Each part's silences in its own seconds, for a strength (the last one asked is kept).
  let memo: { strength: number; list: Array<Span[] | null> } | null = null;
  const silences = (strength: number) => {
    if (memo?.strength !== strength) {
      memo = { strength, list: s.parts.map((p, i) => { const l = of(i); return l ? findSpeechGaps(l, strength, p.start, p.end) : null; }) };
    }
    return memo.list;
  };
  openSilenceDialog({ total: reelLength(s.parts), find: (st) => removedOnReel(s.parts, silences(st)) }, (st) => {
    const next = cutSilences(c.st(), silences(st));
    if (!next) { toast('Nobody speaks in this reel: nothing was removed.', 2600); return; }
    const before = reelLength(c.st().parts);
    c.sel = null;
    c.set(next);
    c.player.seek(Math.min(c.player.t, reelLength(next.parts)));
    c.timeline.fit();
    c.render();
    toast(`Silence removed: the reel is ${(before - reelLength(next.parts)).toFixed(1)} s shorter.`, 2800);
  });
}
