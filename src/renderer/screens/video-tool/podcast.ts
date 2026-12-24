// Auto sync and Auto edit at the top of Reframe.
// The cameras are the selected video clips when they are two or more cameras, else every video clip on the timeline
// (clips of one file in step are one camera). Auto sync: one click, by the sound (its
// waves); the clips move with their linked sound so all play in step; it says how sure it is. Auto edit: whoever talks
// fills the frame, the first to talk at the start; when both talk the one on screen stays; at least 2 s a shot; the
// other cameras' pieces are taken off, the sound tracks are not cut. Both ask first and are one Undo step.
import type { VideoClip } from '../../../core/edit/video-tracks.js';
import type { SoundClip } from '../../../core/edit/sound-tracks.js';
import type { IdShot } from '../../../core/edit/grid-cells.js';
import { camGroups } from '../../../core/multicam/cam-groups.js';
import { whoSpeaks } from '../../../core/multicam/speakers.js';
import { speakerCuts } from '../../../core/multicam/speaker-cuts.js';
import { confirmDialog, toast } from '../../components/modal.js';
import { h } from '../../lib/dom.js';
import type { Camera } from '../multicam/camera.js';
import { CamSet } from './split-cams.js';
import { syncPlaces } from './split-sync.js';

export interface PodcastHost {
  /** The video clips selected on the timeline, and every video clip on it. */
  selected(): VideoClip[];
  all(): VideoClip[];
  /** Moves clips by seconds (clip id → seconds) with their linked sound; one Undo step. False when a place is taken. */
  shiftClips(by: Map<number, number>): boolean;
  /**
   * Cuts the cameras' clips, and their sound clips (the sound follows the picture), by the shots (camOf: a clip's
   * camera, or null for other clips); one Undo step.
   */
  cutByShots(shots: IdShot[], camOf: (c: VideoClip) => string | null, camOfSound: (s: SoundClip) => string | null): boolean;
  redraw(): void;
}

export class Podcast {
  private readonly cams = new CamSet(() => undefined);
  private busy: '' | 'sync' | 'edit' = '';

  constructor(private readonly host: PodcastHost) {}

  /** The clips it works on: the selection when it is two or more cameras, else every video clip. */
  private clips(): VideoClip[] {
    const sel = this.host.selected();
    return camGroups(sel).length >= 2 ? sel : this.host.all();
  }

  section(): HTMLElement {
    const groups = camGroups(this.clips()), n = groups.length, off = n < 2 || !!this.busy;
    const names = groups.map((g, i) => `CAM ${i + 1} · ${g.path.split(/[\\/]/).pop()}`).join('  ·  ');
    return h('section', { class: 'vt-sec vt-podcast' }, h('div', { class: 'section-label' }, 'Podcast'),
      h('div', { class: 'muted vt-small ell', title: n >= 2 ? names : 'Put each camera’s video on its own track (V1, V2 …)' }, n >= 2 ? names : 'No cameras'),
      h('div', { class: 'vt-podcast-btns' },
        h('button', { class: 'btn', disabled: off, title: 'Matches the clips by their sound so all play in step', onClick: () => void this.autoSync() },
          this.busy === 'sync' ? 'Syncing…' : 'Auto sync'),
        h('button', { class: 'btn accent', disabled: off, title: 'Whoever talks fills the frame', onClick: () => void this.autoEdit() },
          this.busy === 'edit' ? 'Listening…' : 'Auto edit')));
  }

  /** The cameras made from the clips, with their sound read; null (and a message) when one has none. */
  private async load(what: 'sync' | 'edit'): Promise<Camera[] | null> {
    this.busy = what; this.host.redraw();
    this.cams.update(this.clips());
    await this.cams.ready();
    this.busy = ''; this.host.redraw();
    const cams = this.cams.cams, missing = cams.find((c) => !c.envelope(false));
    if (cams.length < 2) { toast('Put each camera’s video on its own track first.', 2600); return null; }
    if (missing) {
      toast(missing.waveStatus === 'no-audio'
        ? `${missing.name} has no sound.`
        : `The sound of ${missing.name} could not be read (it needs FFmpeg for some files).`, 4200);
      return null;
    }
    return cams;
  }

  /** Auto sync: the cameras put in step by their sound; the clips move on the timeline (asks first; one Undo step). */
  private async autoSync(): Promise<void> {
    const cams = await this.load('sync');
    if (!cams) return;
    const r = await syncPlaces(cams, 'audio');
    if ('error' in r) { toast(r.error, 3000); return; }
    // Nothing may start before the timeline's start: everything moves later together if needed.
    const moveOf = (c: Camera) => (r.offsets.get(c.id) ?? c.offset) - c.offset;
    const low = Math.min(...cams.flatMap((c) => this.cams.clipsOf(c.id).map((x) => x.start + moveOf(c))));
    const lift = low < 0 ? -low : 0, by = new Map<number, number>();
    let moved = 0;
    for (const c of cams) {
      const d = moveOf(c) + lift;
      if (Math.abs(d) < 1e-3) continue;
      moved++;
      for (const x of this.cams.clipsOf(c.id)) by.set(x.id, d);
    }
    const sure = r.sure === undefined ? '' : ` · ${Math.round(r.sure * 100)}% sure`;
    if (!by.size) { toast(`The cameras are already in step${sure}.`, 2400); return; }
    const ok = await confirmDialog('Auto sync?', `Move ${moved} camera${moved === 1 ? '' : 's'} into step${sure}?`, 'Sync');
    if (!ok) return;
    if (this.host.shiftClips(by)) toast(r.note ?? `Synced${sure}.`, 3200);
  }

  /** Auto edit: the clips cut where the speaker changes; the person talking fills the frame (asks first; one Undo step). */
  private async autoEdit(): Promise<void> {
    const cams = await this.load('edit');
    if (!cams) return;
    const r = together(cams.map((c) => this.cams.clipsOf(c.id)));
    if (!r) { toast('The cameras are not in step: Auto sync first.', 3000); return; }
    const voices = cams.map((c) => { const e = c.envelope(false)!; return { values: e.values, rate: e.rate, offset: c.offset }; });
    const shots: IdShot[] = speakerCuts(whoSpeaks(voices, r.from, r.to), r.from, cams.map((_c, i) => i))
      .map((s) => ({ from: s.from, to: s.to, ids: s.cams.map((i) => cams[i].id) }));
    if (shots.length < 2) { toast('Only one person is heard here: nothing to cut.', 2600); return; }
    const ok = await confirmDialog('Auto edit?',
      `Cut ${shots.length} shots between ${fmt(r.from)} and ${fmt(r.to)}?`, 'Auto edit');
    if (!ok) return;
    // A sound clip belongs to the camera whose file it is, playing in step with it.
    const camOfSound = (s: SoundClip): string | null => {
      const sp = s.speed && s.speed > 0 ? s.speed : 1, path = s.fix?.orig ?? s.path;
      return cams.find((c) => c.path === path && Math.abs(s.start - s.offset / sp - c.offset) < 0.1)?.id ?? null;
    };
    if (this.host.cutByShots(shots, (c) => this.cams.camOf(c.id), camOfSound)) toast(`Auto edit: ${shots.length} shots.`, 2200);
  }

  dispose(): void { this.cams.dispose(); }
}

/** Where every camera has a clip at the same time (from the latest start to the earliest end), or null. */
function together(per: VideoClip[][]): { from: number; to: number } | null {
  const ends = per.filter((l) => l.length).map((l) => ({ from: Math.min(...l.map((x) => x.start)), to: Math.max(...l.map((x) => x.start + x.length)) }));
  if (ends.length < 2) return null;
  const from = Math.max(...ends.map((e) => e.from)), to = Math.min(...ends.map((e) => e.to));
  return to - from >= 1 ? { from, to } : null;
}

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
