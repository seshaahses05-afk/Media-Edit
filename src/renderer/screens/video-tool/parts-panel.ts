// Video edit's Split into parts panel: the icon under Advanced: Cut opens it
// in place of Output size and Cut's settings. Made to explain itself: opening it puts equal parts on the timeline at
// once and lists them; changing the length remakes
// them; each part can be played on its own or left out; Export saves them all. The choices are the quick window's
// (gallery right-click › Split into parts…), shared and remembered.
import { h, type Child } from '../../lib/dom.js';
import { SPLIT_LENGTHS, clockText, parseLength, type LastPart, type SplitPart } from '../../../core/media/split-parts.js';
import type { SplitPrefs } from '../split-layout.js';

export interface PartRow { from: number; to: number; on: boolean }

export interface PartsPanelHost {
  prefs: SplitPrefs;
  /**
   * In / Out when they mark a stretch worth splitting (else null: none set, or an accidental one like 0:00 – 0:00),
   * and whether only that stretch is split (the whole video unless this is ticked).
   */
  inOut: { from: number; to: number } | null; onlyInOut: boolean;
  plan: SplitPart[];
  /** The parts on the timeline (what Export saves), and whether they are the plan's equal parts. */
  rows: PartRow[]; equal: boolean;
  /** Parts not equal: made before the panel (`earlier`) or changed by hand since; `kept` once Keep my parts was chosen. */
  earlier: boolean; kept: boolean;
  /** Why no parts can be made (null: they can). */
  cannot: string | null;
  /** The part under the playhead (-1: none). */
  current: number;
  /**
   * That part's bottom text: its number among the ticked parts, what it shows, and whether it is its own;
   * null when the playhead is in no ticked part. `own`: how many parts have their own text.
   */
  bottom: { n: number; total: number; text: string; own: boolean } | null; own: number;
  /** Typing in it: that part only, the preview redrawn; `done` when the box is left (saved, one Undo step). */
  setBottom: (text: string, done: boolean) => void;
  /** Every part back to the automatic "Part N of T". */
  resetBottoms: () => void;
  /** The one shape and how the picture sits in it, in words, and whether that is the Reel look already. */
  lookText: string; isReel: boolean;
  /** The Reel look in one click: Portrait 9:16, the whole picture fitted (Reframe's own settings). */
  makeReel: () => void;
  openReframe: () => void;
  /** The Reel look was used here in an older project: offered once (null: not). */
  oldReel: string | null; useOldReel: () => void; keepFraming: () => void;
  base: string;
  section: (title: string, ...children: Child[]) => HTMLElement;
  choice: <T>(label: string, opts: Array<[T, string]>, current: T, pick: (v: T) => void) => HTMLElement;
  /** The length or the short last part changed: the parts are made again (asked first if they were changed by hand). */
  planChanged: () => void;
  /** A look choice changed: saved, panel and preview redrawn. */
  changed: () => void;
  /** Text typed: saved and only the preview redrawn (the box keeps the typing). */
  typed: () => void;
  /** The box left after typing: one Undo step. */
  textDone: () => void;
  remake: () => void;
  keep: () => void;
  setOnlyInOut: (on: boolean) => void;
  play: (i: number) => void;
  tick: (i: number, on: boolean) => void;
  tickAll: (on: boolean) => void;
  exportAll: () => void;
}

const secs = (s: number) => `${Math.round(s)} s`;

export function partsPanel(x: PartsPanelHost): HTMLElement[] {
  const p = x.prefs;
  const setPlan = (change: Partial<SplitPrefs>) => { Object.assign(p, change); x.planChanged(); };
  const set = (change: Partial<SplitPrefs>) => { Object.assign(p, change); x.changed(); };
  const custom = h('input', {
    class: 'input sm dark spl-custom', placeholder: 'Other', title: 'Type your own length, like 45 or 1:10, then press Enter',
    'aria-label': 'Your own part length (seconds, or minutes:seconds)', value: SPLIT_LENGTHS.includes(p.len as never) ? '' : clockText(p.len),
    onChange: (e: Event) => { const s = parseLength((e.target as HTMLInputElement).value); if (s) setPlan({ len: s }); },
  });
  const chips = h('div', { class: 'spl-chips' },
    SPLIT_LENGTHS.map((s) => h('button', { class: 'chip' + (p.len === s ? ' on' : ''), type: 'button', 'aria-pressed': String(p.len === s), onClick: () => setPlan({ len: s }) }, `${s} s`)), custom);
  const select = <T extends string>(label: string, value: T, options: Array<[T, string]>, pick: (v: T) => void) =>
    h('select', { class: 'select sm dark vt-pp-select', 'aria-label': label, onChange: (e: Event) => pick((e.target as HTMLSelectElement).value as T) },
      options.map(([v, l]) => h('option', { value: v, selected: v === value }, l)));
  const text = (label: string, value: string, placeholder: string, put: (v: string) => void) =>
    h('input', { class: 'input sm dark vt-pp-text', value, placeholder, 'aria-label': label, onInput: (e: Event) => { put((e.target as HTMLInputElement).value); x.typed(); }, onChange: () => x.textDone() });

  // 1 · How long each part is.
  const length = x.section('1 · Length of each part',
    chips,
    h('div', { class: 'vt-pp-label' }, 'Last part'),
    select<LastPart>('If the last part is shorter', p.last, [['keep', 'Keep it as its own part'], ['join', 'Add it to the part before'], ['drop', 'Leave it out']], (v) => setPlan({ last: v })),
    // The whole video unless asked; offered only when In / Out mark a real stretch.
    x.inOut ? h('label', { class: 'fp-check vt-pp-range' }, h('input', {
      type: 'checkbox', checked: x.onlyInOut, onChange: (e: Event) => x.setOnlyInOut((e.target as HTMLInputElement).checked),
    }), `Only between In and Out (${clockText(x.inOut.from)} – ${clockText(x.inOut.to)})`) : null,
    x.cannot ? h('div', { class: 'vt-reason', role: 'alert' }, x.cannot) : null);

  // 2 · The parts: what Export saves.
  const n = x.rows.length, ticked = x.rows.filter((r) => r.on).length;
  // Numbered as they are saved: a part left out has no number, the ones after it move up ("Part 3 of 3").
  let k = 0;
  const nums = x.rows.map((r) => (r.on ? ++k : 0)), pad = Math.max(2, String(ticked).length);
  const list = h('div', { class: 'vt-pp-list', role: 'list', 'aria-label': 'Parts' },
    x.rows.map((r, i) => h('div', { class: 'vt-pp-row' + (i === x.current ? ' on' : '') + (r.on ? '' : ' off'), role: 'listitem', 'data-i': String(i) },
      h('input', { type: 'checkbox', checked: r.on, title: r.on ? 'Untick to leave this part out of the export' : 'Tick to export this part', 'aria-label': `Export part ${i + 1}`, onChange: (e: Event) => x.tick(i, (e.target as HTMLInputElement).checked) }),
      h('button', { class: 'vt-pp-play', title: `Play part ${i + 1}`, onClick: () => x.play(i) },
        h('b', null, nums[i] ? `Part ${String(nums[i]).padStart(pad, '0')}` : 'Left out'),
        h('span', { class: 'muted' }, `${clockText(r.from)} – ${clockText(r.to)}`),
        h('span', { class: 'muted vt-pp-len' }, secs(r.to - r.from))))));
  const equalLabel = `${x.plan.length} equal part${x.plan.length === 1 ? '' : 's'} of ${secs(p.len)}`;
  const other = n > 0 && !x.equal && x.plan.length > 0;
  const box = other && !x.kept ? h('div', { class: 'vt-pp-box', role: 'alert' },
    h('b', null, `${n} part${n === 1 ? '' : 's'} of other lengths`),
    h('div', { class: 'vt-pp-box-btns' },
      h('button', { class: 'btn accent', onClick: () => x.remake() }, `Replace with ${secs(p.len)} parts`),
      h('button', { class: 'btn', onClick: () => x.keep() }, 'Keep my parts'))) : null;
  const partsSec = x.section(n ? `2 · The parts (${n})` : '2 · The parts',
    box,
    n ? list : h('div', { class: 'vt-pp-note' }, 'No parts yet.'),
    n ? h('div', { class: 'vt-pp-actions' },
      h('button', { class: 'link-btn', onClick: () => x.tickAll(true), disabled: ticked === n }, 'Tick all'),
      h('button', { class: 'link-btn', onClick: () => x.tickAll(false), disabled: !ticked }, 'Untick all')) : null,
    // Kept own parts: a quiet way back to equal parts; no parts at all: make them.
    other && x.kept ? h('div', { class: 'vt-pp-actions' }, h('button', { class: 'link-btn', onClick: () => x.remake() }, `Replace with ${equalLabel}`)) : null,
    !n && x.plan.length ? h('button', { class: 'btn vt-pp-make', onClick: () => x.remake() }, `Make ${equalLabel}`) : null);

  // 3 · How each part looks: the shape and framing are Reframe's; the parts' texts are set here.
  const look = x.section('3 · How each part looks',
    x.oldReel ? h('div', { class: 'vt-pp-box', role: 'alert' },
      h('b', { title: x.oldReel }, 'Reel look'),
      h('div', { class: 'vt-pp-box-btns' },
        h('button', { class: 'btn accent', onClick: () => x.useOldReel() }, 'Use the Reel look'),
        h('button', { class: 'btn', onClick: () => x.keepFraming() }, 'Keep Reframe’s framing'))) : null,
    h('div', { class: 'vt-shape-line' }, h('span', null, h('b', null, 'Shape: '), x.lookText), h('button', { class: 'btn sm', onClick: () => x.openReframe() }, 'Change in Reframe')),
    x.isReel ? null : h('button', { class: 'btn sm vt-pp-make', title: 'Portrait 9:16 with the whole picture fitted (nothing cut off), blurred space above and below; change it in Reframe', onClick: () => x.makeReel() }, 'Make it a Reel'),
    h('div', { class: 'vt-pp-label' }, 'Top text'),
    text('Top text', p.title, 'Title', (v) => { p.title = v; }),
    // Each part's own bottom text: the box shows the chosen part's, and changes only that part.
    x.bottom ? [
      h('div', { class: 'vt-pp-label vt-pp-bottom-label' }, h('b', null, `Bottom text · Part ${x.bottom.n}`)),
      h('input', {
        class: 'input sm dark vt-pp-text vt-pp-bottom', value: x.bottom.text, placeholder: `Part ${x.bottom.n} of ${x.bottom.total}`, 'aria-label': `Bottom text of part ${x.bottom.n}`,
        onInput: (e: Event) => x.setBottom((e.target as HTMLInputElement).value, false),
        onChange: (e: Event) => x.setBottom((e.target as HTMLInputElement).value, true),
      }),
    ] : null,
    x.own ? h('div', { class: 'vt-pp-actions' }, h('button', { class: 'link-btn', onClick: () => x.resetBottoms() },
      'Reset all bottom texts')) : null,
    h('div', { class: 'vt-pp-label', title: '{part} = the part’s number · {total} = the number of parts' }, 'Numbering'),
    text('Automatic bottom text', p.bottom, 'Part {part} of {total}', (v) => { p.bottom = v; }),
    h('div', { class: 'vt-pp-label' }, 'Text size'),
    x.choice<SplitPrefs['textSize']>('Text size', [['s', 'Small'], ['m', 'Medium'], ['l', 'Large']], p.textSize, (v) => set({ textSize: v })));

  // 4 · Export is Video edit's one Export, under the panels.
  return [length, partsSec, look];
}
