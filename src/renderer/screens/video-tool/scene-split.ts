// Scene detect in Video edit: finds the camera cuts inside the opened video and, as chosen in its window,
// cuts the timeline at each shot, makes each shot a part in Clips, and / or marks each shot on the
// timeline; ◀ ▶ jump shot to shot. The cuts are kept with the video's marks, so a video is read only once; a file that
// changed since is read again. All of it is one Undo step — the video itself is never changed.
import { shotsOf, nextShot } from '../../../core/scene/shot-cuts.js';
import { shotMarks } from '../../../core/scene/apply-shots.js';
import { speedOf } from '../../../core/edit/clip-speed.js';
import type { VideoMarks } from '../../../shared/types.js';
import { api } from '../../api.js';
import { openModal, toast } from '../../components/modal.js';
import { h } from '../../lib/dom.js';
import { ffmpeg } from '../../lib/ffmpeg-state.js';
import { icon, type IconName } from '../../icons/icons.js';
import { openFfmpegSetup } from '../settings/ffmpeg-setup.js';

type Saved = NonNullable<VideoMarks['scenes']>;
interface Piece { start: number; offset: number; length: number; speed?: number }
type Shots = Array<{ from: number; to: number }>;

/** What to do with the shots found. */
export interface SceneChoice { cut: boolean; clips: boolean; markers: boolean }

/** How the cuts were found: cuts saved by an older way are read again (finds far more). */
const METHOD = 2;
const KEY = 'vo.sceneDetect';

function choices(): SceneChoice {
  const d: SceneChoice = { cut: true, clips: false, markers: false };
  try { return { ...d, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<SceneChoice>) }; } catch { return d; }
}

export interface SceneHost {
  path(): string;
  /** The opened video's pieces on V1 (the timeline is a sequence). */
  pieces(): Piece[];
  time(): number;
  seek(t: number): void;
  /** Redraw the icon bar and the timeline. */
  changed(): void;
  /** The cuts found changed: save them with the video's marks. */
  stored(): void;
  /** Make these shots (timeline seconds) Cut's parts. */
  toParts(shots: Shots): void;
  /** Does what was chosen as one Undo step, asking first about edits already there; false when cancelled. */
  apply(choice: SceneChoice, cuts: number[], shots: Shots, setMarkers: () => void): Promise<boolean>;
}

export class SceneSplit {
  /** Cuts in the video's own seconds, or null when not looked for yet. */
  private cuts: number[] | null = null;
  private file = { size: 0, modified: 0 };
  private fraction: number | null = null;
  private token = 0;
  /** Whether each shot is marked on the timeline (part of Undo). */
  flags = false;

  constructor(private readonly host: SceneHost) {
    api.onSceneProgress((p, f) => { if (p === this.host.path() && this.fraction !== null) { this.fraction = f; this.host.changed(); } });
  }

  /** On opening a video: its saved cuts, if the file is still the same and they were found the current way. */
  async load(saved: Saved | undefined): Promise<void> {
    const path = this.host.path(), token = ++this.token;
    this.cuts = null;
    this.fraction = null;
    this.flags = false;
    const info = await api.filesInfo([path]).catch(() => ({ files: [], missing: [] }));
    if (token !== this.token) return;
    const f = info.files[0];
    this.file = { size: f?.size ?? 0, modified: f?.modified ?? 0 };
    if (saved && f && saved.method === METHOD && saved.size === f.size && Math.abs(saved.modified - f.modified) < 2000) { this.cuts = [...saved.cuts]; this.flags = !!saved.flags; }
    this.host.changed();
  }

  saved(): Saved | undefined {
    return this.cuts ? { cuts: [...this.cuts], ...this.file, method: METHOD, flags: this.flags } : undefined;
  }

  get busy(): boolean { return this.fraction !== null; }

  /** The window: what to do with the shots. Pressed while reading, it stops. */
  open(): void {
    if (this.busy) { void api.sceneCancel(); return; }
    if (!ffmpeg().found) { openFfmpegSetup(); return; }
    const c = choices(), known = this.cuts;
    let again = false;
    const go = h('button', { class: 'btn accent' }, 'Detect') as HTMLButtonElement;
    const tick = (label: string, on: boolean, set: (v: boolean) => void) => h('label', { class: 'fp-check' },
      h('input', { type: 'checkbox', checked: on, onChange: (e: Event) => { set((e.target as HTMLInputElement).checked); go.disabled = !c.cut && !c.clips && !c.markers; } }), label);
    openModal('Scene detect', h('div', { class: 'ste' },
      tick('Cut the timeline at each shot', c.cut, (v) => { c.cut = v; }),
      tick('Make each shot a clip in Clips', c.clips, (v) => { c.clips = v; }),
      tick('Add a marker at each shot', c.markers, (v) => { c.markers = v; }),
      known ? h('p', { class: 'muted' }, `Already read: ${known.length + 1} shot${known.length ? 's' : ''}`) : null,
      known ? tick('Read the video again', false, (v) => { again = v; }) : null),
    (close) => {
      go.addEventListener('click', () => {
        try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* kept for next time only when it can be */ }
        close();
        void this.detect(c, again);
      });
      return [h('button', { class: 'btn', onClick: close }, 'Cancel'), go];
    });
  }

  /** Reads the video if needed, then does what was chosen. */
  private async detect(c: SceneChoice, again: boolean): Promise<void> {
    if (!this.cuts || again) { if (!(await this.scan())) return; }
    const cuts = this.cuts;
    if (!cuts) return;
    if (!cuts.length) { toast('One shot: no camera cuts found.', 2600); return; }
    const shots = this.onTimeline(true).shots.filter((s) => s.to - s.from > 0.02), n = cuts.length + 1;
    const done = await this.host.apply(c, cuts, shots, () => { this.flags = c.markers || (this.flags && !c.cut && !c.clips); });
    if (!done) return;
    const did = [c.cut ? 'timeline cut at each shot' : '', c.clips ? 'each shot in Clips' : '', c.markers ? 'each shot marked' : ''].filter(Boolean).join(', ');
    toast(`${n} shots found: ${did}.`, 3200);
  }

  /** Reads the video for its cuts; true when it was read to the end. */
  private async scan(): Promise<boolean> {
    const path = this.host.path(), token = ++this.token;
    this.fraction = 0;
    this.host.changed();
    const r = await api.sceneScan(path).catch((e: Error) => ({ ok: false, cancelled: false, cuts: [] as number[], seconds: 0, error: e.message }));
    if (token !== this.token) return false;
    this.fraction = null;
    if (r.ok) {
      this.cuts = r.cuts;
      this.host.stored();
    } else if (r.cancelled) toast('Scene detect stopped. Nothing was changed.', 2200);
    else toast(`Scene detect could not read the video${r.error ? `: ${r.error}` : '.'}`, 4000);
    this.host.changed();
    return r.ok;
  }

  /** Video seconds → timeline seconds for every piece of the opened video on V1 it falls in. */
  private onTimeline(all = false): { cuts: number[]; shots: Shots } {
    const cuts: number[] = [], shots: Shots = [];
    if (!this.cuts || (!all && !this.cuts.length)) return { cuts, shots };
    for (const p of this.host.pieces()) {
      const sp = speedOf(p), span = p.length * sp, to = (v: number) => p.start + (v - p.offset) / sp;
      const inside = this.cuts.filter((c) => c > p.offset + 1e-3 && c < p.offset + span - 1e-3);
      cuts.push(...inside.map(to));
      for (const s of shotsOf(inside.map((c) => c - p.offset), span)) shots.push({ from: to(p.offset + s.from), to: to(p.offset + s.to) });
    }
    return { cuts: cuts.sort((a, b) => a - b), shots: shots.sort((a, b) => a.from - b.from) };
  }

  /** Where each new shot starts on the timeline, when each shot is marked. */
  marks(): number[] { return this.flags && this.cuts ? shotMarks(this.host.pieces(), this.cuts) : []; }

  private go(dir: 1 | -1): void {
    const starts = this.onTimeline().shots.map((s) => s.from);
    const t = nextShot(starts.filter((s) => s > 0), this.host.time(), dir);
    const at = t ?? (dir < 0 && starts.length ? starts[0] : null);
    if (at === null) { toast(dir > 0 ? 'Last shot.' : 'First shot.', 1000); return; }
    this.host.seek(at);
  }

  private send(): void {
    const shots = this.onTimeline().shots.filter((s) => s.to - s.from > 0.02);
    if (shots.length) this.host.toParts(shots);
  }

  /** The icon bar's Scene detect group: the window (a progress bar while reading; press to stop), ◀ ▶, Send to Clips. */
  buttons(b: (glyph: IconName, label: string, run: () => void, cls?: string) => HTMLElement): HTMLElement {
    const n = this.onTimeline().shots.length, found = !!this.cuts;
    const pc = Math.round((this.fraction ?? 0) * 100);
    return h('div', { class: 'vt-tgroup vt-scenes' },
      this.busy
        ? h('button', { class: 'vt-tbtn vt-scene-busy', 'aria-label': `Stop Scene detect, ${pc}%`, title: 'Finding the camera cuts — click to stop', onClick: () => this.open() },
          icon('scenes', 17), h('span', { class: 'vt-scene-bar' }, h('i', { style: { width: `${pc}%` } })), h('span', { class: 'vt-count' }, `${pc}%`))
        : b('scenes', found ? `Scene detect — ${n} shot${n === 1 ? '' : 's'} found` : 'Scene detect — find every shot and cut it automatically', () => this.open()),
      found && n > 1 ? [
        b('chevLeft', 'Previous shot', () => this.go(-1)),
        b('chevRight', 'Next shot', () => this.go(1)),
        b('shotsToClips', `Send the ${n} shots to Clips — each a part, to export as separate files`, () => this.send()),
      ] : null);
  }
}
