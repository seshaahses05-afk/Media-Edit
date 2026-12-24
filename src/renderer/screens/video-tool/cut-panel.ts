// The Cut tab's right panel: Start / End of the current In / Out, fades, the turn,
// and — once there are parts — Save as (one file per part, or joined) with the file name pattern.
import { h, type Child } from '../../lib/dom.js';
import { icon } from '../../icons/icons.js';
import { FADES, lengthText, type Prefs } from './vt-state.js';

export interface CutCtx {
  inS: number; outS: number; duration: number; frame: number; rotate: number; prefs: Prefs;
  /** Number of parts in the list, the video's name without extension, the saved files' extension, the first part's name. */
  parts: number; base: string; ext: string; firstName: string;
  /** Join is chosen but a ticked part has its own edits: those are saved one file each. */
  joinBlocked: boolean;
  tc(t: number): string;
  section(title: string, ...children: Child[]): HTMLElement;
  choice<T>(label: string, opts: Array<[T, string]>, current: T, pick: (v: T) => void): HTMLElement;
  setRange(inS: number, outS: number): void;
  setRotate(deg: number): void;
  /** Save turned copy: the turn saved as a new copy next to the video; the original is not changed. */
  applyRotate: (() => void) | null;
  /** Undo on file (null: nothing to take back). */
  undoFileRotate: (() => void) | null;
  /** Remove silence: the talking stretches between In and Out become the parts. */
  removeSilence(): void;
  /** A choice changed; `typing`: only remembered (no redraw) while the pattern is typed. */
  setPrefs(change: Partial<Prefs>, typing?: boolean): void;
}

export function cutPanel(c: CutCtx): HTMLElement[] {
  const nudge = (which: 'in' | 'out', n: number) => () => {
    if (which === 'in') c.setRange(Math.max(0, Math.min(c.outS - c.frame, c.inS + n * c.frame)), c.outS);
    else c.setRange(c.inS, Math.min(c.duration, Math.max(c.inS + c.frame, c.outS + n * c.frame)));
  };
  const tcBox = (label: string, value: number, which: 'in' | 'out') => h('div', { class: 'vt-tcbox' },
    h('div', { class: 'muted' }, label), h('div', { class: 'mono vt-tcv' }, c.tc(value)),
    h('div', { class: 'vt-nudge' },
      h('button', { 'aria-label': `${label} back one frame`, onClick: nudge(which, -1) }, '−1f'),
      h('button', { 'aria-label': `${label} forward one frame`, onClick: nudge(which, 1) }, '+1f')));
  const len = c.outS - c.inS;
  const turn = (deg: number, label: string, glyph: string) => h('button', {
    'aria-pressed': String(c.rotate === deg), title: c.rotate === deg ? 'Click again to undo' : `Turn ${label}`,
    onClick: () => c.setRotate(c.rotate === deg ? 0 : deg),
  }, `${glyph} ${label}`);
  return [
    c.section('In / Out',
      h('div', { class: 'vt-tcgrid' }, tcBox('Start', c.inS, 'in'), tcBox('End', c.outS, 'out')),
      h('div', { class: 'vt-len' }, 'Length ', h('span', { class: 'mono' }, lengthText(len)), ' · removes ', h('span', { class: 'mono' }, lengthText(Math.max(0, c.duration - len)))),
      h('button', { class: 'link-btn', onClick: () => c.setRange(0, c.duration) }, 'Reset to full length'),
      h('button', { class: 'btn sm vt-sil', title: 'Cut out the silent stretches between Start and End (the gaps close up)', onClick: () => c.removeSilence() }, icon('silence', 14), 'Remove silence')),
    c.section('Fade (picture + sound)',
      h('div', { class: 'vt-label' }, 'Fade in'),
      c.choice('Fade in', FADES, c.prefs.fadeIn, (v) => c.setPrefs({ fadeIn: v })),
      h('div', { class: 'vt-label' }, 'Fade out'),
      c.choice('Fade out', FADES, c.prefs.fadeOut, (v) => c.setPrefs({ fadeOut: v }))),
    c.section('Rotation', h('div', { class: 'vt-rotate' }, turn(270, '90° left', '⟲'), turn(90, '90° right', '⟳'), turn(180, '180°', '')),
      c.rotate && c.applyRotate || c.undoFileRotate ? h('div', { class: 'vt-rotate' },
        c.rotate && c.applyRotate ? h('button', { class: 'btn sm accent', title: 'Save a turned copy in a “Turned copies” folder next to the video (no re-encoding). The original is not changed.', onClick: c.applyRotate }, 'Save turned copy') : null,
        c.undoFileRotate ? h('button', { class: 'btn sm', title: 'This video was turned in place by an older version: put it back as it was', onClick: c.undoFileRotate }, 'Undo old turn on file') : null) : null),
  ];
}
