// Edit audio and Clean voice in Reel: for the selected part (or the one at the
// playhead) — the video's own parts hear the sequence, so its sound clip there is fixed (as in Advanced); an added
// clip gets a fixed sound of its own, heard instead of its file's — and for the selected music. One Undo step each.
import type { SoundFix } from '../../../core/audio/sound-fix.js';
import { locate, reelLength, type ReelPart } from '../../../core/reel/reel.js';
import type { ReelMusic } from '../../../core/reel/reel-items.js';
import { toast } from '../../components/modal.js';
import { cleanVoice } from '../../lib/clean-voice.js';
import type { ReelCtx } from './reel-actions.js';

const name = (p: string) => p.split(/[\\/]/).pop() ?? p;
type Fixed = { path: string; fix: SoundFix | null } | null;

/** The selected part, or the one at the playhead. */
function partNow(c: ReelCtx): ReelPart | null {
  const s = c.st(), sel = c.sel;
  if (sel?.kind === 'part') return s.parts.find((p) => p.id === sel.id) ?? null;
  const at = locate(s.parts, Math.min(c.player.t, Math.max(0, reelLength(s.parts) - 1e-3)));
  return at ? s.parts[at.index] : null;
}

/** Edit audio (`clean` false) or Clean voice for the part. */
export async function partAudio(c: ReelCtx, clean: boolean): Promise<void> {
  const p = partNow(c);
  if (!p) return;
  c.player.pause();
  if (!p.src) { c.host.seqSound(p.start, p.end, clean); return; }
  if (p.image || !p.hasAudio) { toast('This clip has no sound.', 1800); return; }
  const id = p.id, orig = p.sound?.fix.orig ?? p.src, fix = p.sound?.fix;
  const put = (r: Fixed) => {
    if (!r) return;
    c.set({ parts: c.st().parts.map((x) => {
      if (x.id !== id) return x;
      const { sound: _s, ...rest } = x;
      return r.fix ? { ...rest, sound: { path: r.path, fix: r.fix } } : rest;
    }) });
  };
  if (clean) { put(await cleanVoice(orig, fix, p.start, p.end)); return; }
  c.host.editAudio({ from: 'Reel', what: name(p.src), orig, ...(fix ? { fix } : {}), range: [p.start, p.end], done: put });
}

/** Edit audio or Clean voice for a music clip: it then plays the fixed sound. */
export async function musicAudio(c: ReelCtx, m: ReelMusic, clean: boolean): Promise<void> {
  c.player.pause();
  const id = m.id, orig = m.fix?.orig ?? m.path;
  const put = (r: Fixed) => {
    if (!r) return;
    c.set({ music: c.st().music.map((x) => {
      if (x.id !== id) return x;
      const { fix: _f, ...rest } = x;
      return { ...rest, path: r.fix ? r.path : orig, ...(r.fix ? { fix: r.fix } : {}) };
    }) });
  };
  if (clean) { put(await cleanVoice(orig, m.fix, m.offset, m.offset + m.length)); return; }
  c.host.editAudio({ from: 'Reel', what: name(orig), orig, ...(m.fix ? { fix: m.fix } : {}), range: [m.offset, m.offset + m.length], done: put });
}
