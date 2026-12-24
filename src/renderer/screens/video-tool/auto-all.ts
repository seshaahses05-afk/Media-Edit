// Auto Reframe in one step: the shape is chosen
// above it in Reframe; here the motion (Slower / Default / Faster) and one button that puts
// every video clip on every track (not on a locked track) on Auto · follow person and finds the people in each file
// that has not been analysed yet, one after the other (Cancel stops). One Undo step; clips with their own keyframes
// are asked about first. Each clip then has an Offset: it moves the followed frame and
// keeps following.
import { CENTRE, type ClipFrame } from '../../../core/edit/clip-frame.js';
import { EMPTY_MOTION } from '../../../core/edit/motion.js';
import type { VideoClip } from '../../../core/edit/video-tracks.js';
import { confirmDialog, toast } from '../../components/modal.js';
import { h } from '../../lib/dom.js';
import { icon } from '../../icons/icons.js';
import type { AutoPerson } from './auto-person.js';

export interface AutoAllHost {
  /** Every clip on the timeline. */
  clips(): readonly VideoClip[];
  locked(track: number): boolean;
  /** Auto · follow person of a file. */
  autoFor(path: string): AutoPerson;
  smooth(): number;
  setSmooth(v: number): void;
  /** Before a change: kept for Undo. */
  remember(): void;
  setClips(clips: VideoClip[]): void;
  /** After a change: everything drawn again. */
  changed(): void;
  redraw(): void;
}

/** The motion choices, as the Smoothness they give. */
const MOTIONS: Array<[string, number, string]> = [
  ['Slower', 80, 'Slower motion: calm, for talking people'],
  ['Default', 50, 'Default motion'],
  ['Faster', 20, 'Faster motion: for people moving a lot'],
];

export class AutoAll {
  private running = false;
  private stop = false;
  private at = 0;
  private total = 0;
  private now: AutoPerson | null = null;

  constructor(private readonly host: AutoAllHost) {}

  /** The clips it frames: videos (not photos) on tracks that are not locked. */
  private targets(): VideoClip[] { return this.host.clips().filter((c) => !c.image && !this.host.locked(c.track)); }

  section(): HTMLElement {
    const sm = this.host.smooth(), near = MOTIONS.reduce((a, b) => (Math.abs(b[1] - sm) < Math.abs(a[1] - sm) ? b : a));
    const progress = this.running
      ? h('div', { class: 'vt-auto-run' },
        h('div', { class: 'vt-progress' }, h('span', { style: { width: `${Math.round(((this.at + (this.now?.done ?? 0)) / Math.max(1, this.total)) * 100)}%` } })),
        h('span', { class: 'mono muted' }, `File ${Math.min(this.total, this.at + 1)} of ${this.total}`),
        h('button', { class: 'btn sm', onClick: () => { this.stop = true; this.now?.cancel(); } }, 'Cancel'))
      : null;
    return h('section', { class: 'vt-sec vt-auto-all' }, h('div', { class: 'section-label' }, 'Auto Reframe'),
      h('div', { class: 'fp-choice', role: 'group', 'aria-label': 'Motion', style: { gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' } },
        MOTIONS.map(([label, v, tip]) => h('button', { 'aria-pressed': String(near[1] === v && Math.abs(sm - v) < 15), title: tip, onClick: () => this.host.setSmooth(v) }, label))),
      progress,
      h('button', { class: 'btn accent', disabled: this.running, title: 'Every video clip on every track follows its person in this shape', onClick: () => void this.run() },
        icon('reframe', 14), 'Auto Reframe all clips'));
  }

  async run(): Promise<void> {
    const clips = this.targets();
    if (!clips.length) { toast('No video clips to reframe.', 2600); return; }
    const own = clips.filter((c) => c.frame?.mode === 'manual' && (c.frame.motion.pos.length || c.frame.motion.scale.length || c.frame.motion.rot.length));
    if (own.length && !(await confirmDialog('Auto Reframe all clips?',
      `${own.length} clip${own.length === 1 ? ' has' : 's have'} own keyframes: replace them?`, 'Auto Reframe'))) return;
    const ids = new Set(clips.map((c) => c.id));
    this.host.remember();
    this.host.setClips(this.host.clips().map((c) => (ids.has(c.id) ? { ...c, frame: autoFrame(c.frame) } : c)));
    this.host.changed();
    // Each file once, those not analysed yet, one after the other.
    const paths = [...new Set(clips.map((c) => c.path))];
    const todo: AutoPerson[] = [];
    for (const p of paths) { const a = this.host.autoFor(p); await a.ready; if (!a.analysed) todo.push(a); }
    this.running = true; this.stop = false; this.at = 0; this.total = todo.length;
    let failed = 0;
    for (const a of todo) {
      if (this.stop) break;
      this.now = a;
      this.host.redraw();
      if (!(await a.analyse())) failed++;
      this.at++;
    }
    this.running = false; this.now = null;
    this.host.changed();
    toast(this.stop ? 'Stopped.'
      : failed ? `${failed} file${failed === 1 ? '' : 's'} could not be analysed: those stay centred.`
        : `${clips.length} clip${clips.length === 1 ? '' : 's'} follow their person.`, 2800);
  }
}

/** A clip's framing switched to Auto · follow person: its scale and offset stay, the rest is the path's. */
function autoFrame(f: ClipFrame | undefined): ClipFrame {
  return { mode: 'auto', pose: { ...CENTRE, z: f?.pose.z ?? 100 }, motion: EMPTY_MOTION, ...(f?.shift ? { shift: { ...f.shift } } : {}) };
}

/** The framed clip's Offset: left / right and up / down, keeping the following. */
export function offsetSection(c: VideoClip, set: (shift: { x: number; y: number }, done: boolean) => void): HTMLElement {
  const sh = c.frame?.shift ?? { x: 0, y: 0 };
  const slider = (f: 'x' | 'y', label: string) => {
    const text = h('span', { class: 'mono muted' }, String(Math.round(sh[f])));
    return h('label', { class: 'vt-slider' }, h('span', { class: 'row-between' }, h('span', null, label), text),
      h('input', {
        type: 'range', min: '-50', max: '50', step: '1', value: String(Math.round(sh[f])), 'aria-label': `Offset ${label}`,
        onInput: (e: Event) => { const v = Number((e.target as HTMLInputElement).value); text.textContent = String(v); set({ ...sh, [f]: v }, false); },
        onChange: (e: Event) => set({ ...sh, [f]: Number((e.target as HTMLInputElement).value) }, true),
      }));
  };
  return h('section', { class: 'vt-sec' }, h('div', { class: 'section-label' }, 'Offset'),
    slider('x', 'Left / right'), slider('y', 'Up / down'),
    sh.x || sh.y ? h('button', { class: 'btn sm', onClick: () => set({ x: 0, y: 0 }, true) }, 'Reset offset') : null);
}
