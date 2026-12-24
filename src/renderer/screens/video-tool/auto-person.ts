// Reframe · Auto · follow person: finds the people in the video (in the app's background),
// keeps the main person — or both, when they fit — in the frame, and turns that into ◆ keyframes. The controls
// here; the maths in core/reframe/auto-person; the detector in main/auto-reframe.
import { buildAutoPath, type AutoPath, type PersonSample } from '../../../core/reframe/auto-person/path.js';
import type { ReframeKey } from '../../../core/edit/reframe.js';
import { api } from '../../api.js';
import { h } from '../../lib/dom.js';
import { icon } from '../../icons/icons.js';

export interface AutoHost {
  /** The output frame and source picture shapes, the zoom and the Smoothness slider. */
  shape(): { W: number; H: number; vw: number; vh: number; zoom: number; smooth: number; fit: boolean };
  keepBoth(): boolean;
  setKeepBoth(on: boolean): void;
  /** Redraw the preview, timeline and right panel. */
  refresh(): void;
  /** Make the auto path normal keyframes (Manual mode). */
  convert(keys: ReframeKey[]): void;
}

export class AutoPerson {
  private samples: PersonSample[] | null = null;
  private path = '';
  private running = false;
  private progress = 0;
  private error = '';
  private available: boolean | null = null;
  private built: { key: string; result: AutoPath } | null = null;

  constructor(private readonly host: AutoHost) {
    api.onAutoReframeProgress((p, f) => { if (p === this.path && this.running) { this.progress = f; this.host.refresh(); } });
  }

  /** A video was opened: use its earlier analysis, if any (never analyses on its own). */
  /** Ready: its earlier analysis (if any) has been looked for. */
  ready: Promise<void> = Promise.resolve();

  async open(path: string): Promise<void> {
    this.path = path;
    this.samples = null;
    this.built = null;
    this.error = '';
    if (this.running) void api.autoReframeCancel();
    this.running = false;
    this.available ??= await api.autoReframeAvailable().catch(() => false);
    const cached = await api.autoReframeCached(path).catch(() => null);
    if (path === this.path) { this.samples = cached; this.host.refresh(); }
  }

  get analysed(): boolean {
    return !!this.samples;
  }

  /** Analysing now, and how far (0–1): for Auto Reframe all clips. */
  get busy(): boolean { return this.running; }
  get done(): number { return this.progress; }

  /** The path for the current settings (worked out again only when a setting changes). */
  result(): AutoPath {
    if (!this.samples) return { keys: [], gaps: [] };
    const s = this.host.shape(), keepBoth = this.host.keepBoth();
    const key = JSON.stringify([s, keepBoth, this.samples.length]);
    if (this.built?.key !== key) this.built = { key, result: buildAutoPath(this.samples, { ...s, keepBoth }) };
    return this.built.result;
  }

  /** Finds the people in this file (its progress shows here); true when it was analysed. */
  async analyse(): Promise<boolean> {
    const path = this.path;
    this.running = true;
    this.progress = 0;
    this.error = '';
    this.host.refresh();
    const r = await api.autoReframeAnalyse(path).catch((e: Error) => ({ error: e.message, samples: undefined, cancelled: false }));
    if (path !== this.path) return false;
    this.running = false;
    if (r.samples) { this.samples = r.samples; this.built = null; }
    else if (!r.cancelled) this.error = r.error ?? 'The video could not be analysed.';
    this.host.refresh();
    return !!r.samples;
  }

  cancel(): void {
    void api.autoReframeCancel();
  }

  /** The controls shown under Reframe mode while Auto · follow person is chosen. */
  section(): HTMLElement {
    const both = this.host.keepBoth();
    const res = this.result();
    const status = this.available === false
      ? h('div', { class: 'vt-small vt-warn', title: 'Use Centre or Manual instead' }, 'Auto Reframe needs its detection files.')
      : this.running
        ? h('div', { class: 'vt-auto-run' },
          h('div', { class: 'vt-progress' }, h('span', { style: { width: `${Math.round(this.progress * 100)}%` } })),
          h('span', { class: 'mono muted' }, `${Math.round(this.progress * 100)}%`),
          h('button', { class: 'btn sm', onClick: () => this.cancel() }, 'Cancel'))
        : this.error ? h('div', { class: 'vt-small vt-warn' }, this.error)
          : this.samples ? h('div', { class: 'vt-small muted' }, `${res.keys.length} keyframes${res.gaps.length ? ` · ${res.gaps.length} part${res.gaps.length === 1 ? '' : 's'} with nobody found` : ''}`)
            : null;
    return h('section', { class: 'vt-sec' }, h('div', { class: 'section-label' }, 'Follow person'),
      status,
      h('div', { class: 'vt-auto-btns' },
        h('button', {
          class: this.samples ? 'btn' : 'btn accent', disabled: this.running || this.available === false,
          title: this.samples ? 'Find the people again' : 'Find the people in this video', onClick: () => void this.analyse(),
        }, icon('search', 14), this.samples ? 'Re-analyse' : 'Analyse'),
        h('button', {
          class: 'btn', disabled: !this.samples || this.running || !res.keys.length, title: 'Turn the result into keyframes you can change',
          onClick: () => this.host.convert(res.keys.map((k) => ({ ...k }))),
        }, icon('edit', 14), 'Convert to keyframes')),
      h('div', { class: 'section-label fp-label' }, 'Two people'),
      h('div', { class: 'fp-choice', role: 'group', 'aria-label': 'Two people', style: { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' } },
        h('button', { 'aria-pressed': String(both), onClick: () => this.host.setKeepBoth(true) }, 'Keep both if they fit'),
        h('button', { 'aria-pressed': String(!both), onClick: () => this.host.setKeepBoth(false) }, 'Main person only')));
  }
}
