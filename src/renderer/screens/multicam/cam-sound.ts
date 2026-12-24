// Fixing the cameras' sound in Multicam: for each camera and sound-only
// mic, Edit audio (the Audio tool on its whole recording, Done / Cancel back here; a mic shows its camera in the mini
// video) and Clean voice; and DeNoise all cameras — the moment all of them are quietest together, each camera's own
// noise print taken there, DeNoise on every one. The fixed sound is heard instead of the camera's own; one Undo step.
import { combineEnvelopes } from '../../../core/audio/silence.js';
import { ENVELOPE_RATE } from '../../../core/sync/envelope.js';
import { toast } from '../../components/modal.js';
import { cleanVoice, denoiseFrom, quietest } from '../../lib/clean-voice.js';
import { h } from '../../lib/dom.js';
import { icon } from '../../icons/icons.js';
import type { EditFor } from '../audio-tool/edit-for.js';
import type { Camera, CamFix } from './camera.js';

export interface CamSoundHost {
  cams(): Camera[];
  range(): { from: number; to: number } | null;
  /** Saves the session for Undo before a change. */
  remember(): void;
  /** A camera's sound changed: its waveform is read again and everything redrawn. */
  soundChanged(c: Camera): void;
  editAudio(f: EditFor): void;
}

const fixOf = (r: { path: string; fix: CamFix['fix'] | null } | null): CamFix | null | undefined => (r ? (r.fix ? { path: r.path, fix: r.fix } : null) : undefined);

export class CamSound {
  private busy = false;
  constructor(private readonly host: CamSoundHost) {}

  /** The camera's own stretch of In … Out (its file seconds). */
  private stretch(c: Camera): [number, number] {
    const r = this.host.range() ?? { from: c.offset, to: c.offset + c.duration };
    return [Math.max(0, r.from - c.offset), Math.max(0, Math.min(c.duration, r.to - c.offset))];
  }

  private put(c: Camera, fix: CamFix | null): void {
    this.host.remember();
    c.setFix(fix);
    this.host.soundChanged(c);
  }

  /** Edit audio for camera `c`; `from` names where Done goes back to. */
  edit(c: Camera, from = 'Split screen'): void {
    // A mic file is shown with a camera that films then (the first one that plays over its stretch).
    const [a] = this.stretch(c), at = c.offset + a;
    const pic = c.isAudioOnly ? this.host.cams().find((v) => !v.isAudioOnly && v.inRange(at)) ?? this.host.cams().find((v) => !v.isAudioOnly) : undefined;
    this.host.editAudio({
      from, what: `${c.label} · ${c.name}`, orig: c.fix?.fix.orig ?? c.path, ...(c.fix ? { fix: c.fix.fix } : {}),
      range: this.stretch(c), ...(pic ? { mic: { video: pic.path, offset: c.offset - pic.offset, name: `${pic.label} · ${pic.name}` } } : {}),
      done: (r) => { const f = fixOf(r); if (f !== undefined) this.put(c, f); },
    });
  }

  async clean(c: Camera): Promise<void> {
    const [a, b] = this.stretch(c);
    const r = await cleanVoice(c.fix?.fix.orig ?? c.path, c.fix?.fix, a, b);
    if (r) this.put(c, { path: r.path, fix: r.fix });
  }

  /** DeNoise all cameras: one quiet moment of all of them together; each camera's own print there. */
  private async all(rerender: () => void): Promise<void> {
    const cams = this.host.cams().filter((c) => c.envelope(false)), r = this.host.range();
    if (!cams.length || !r) { toast('The cameras’ sound is not read yet.', 2400); return; }
    const together = combineEnvelopes(cams.map((c) => ({ env: c.envelope(false)!, offset: c.offset })), ENVELOPE_RATE, r.from, r.to);
    const at = quietest(together.values, together.rate, 0, r.to - r.from);
    if (at === null) { toast('No moment was found where every camera is quiet.', 2800); return; }
    this.busy = true; rerender();
    toast('Cleaning every camera…', 6000);
    const done: Array<[Camera, CamFix]> = [];
    for (const c of cams) {
      const f = await denoiseFrom(c.fix?.fix.orig ?? c.path, c.fix?.fix, r.from + at - c.offset);
      if (f) done.push([c, { path: f.path, fix: f.fix }]);
    }
    this.busy = false;
    if (done.length) {
      this.host.remember();
      for (const [c, f] of done) { c.setFix(f); this.host.soundChanged(c); }
      toast(`${done.length} camera${done.length === 1 ? '' : 's'} cleaned.`, 2600);
    }
    rerender();
  }

  /** The DeNoise all cameras button, under the Cameras list; none with fewer than two cameras. */
  allButton(rerender: () => void): HTMLElement | null {
    if (this.host.cams().length < 2) return null;
    return h('button', { class: 'btn sm', disabled: this.busy, title: 'One quiet moment of all cameras together; each camera’s noise is taken out', onClick: () => void this.all(rerender) }, icon('silence', 13), 'DeNoise all cameras');
  }

}
