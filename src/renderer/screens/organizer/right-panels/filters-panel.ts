// Filters panel (compact layout brief §7.5). Changes apply at once and show in the chips row.
// Keeps the existing filters too (label, notes).
import { h } from '../../../lib/dom.js';
import { LABELS } from '../../../lib/library.js';
import type { Filters, TypeTab } from '../state.js';

export interface FiltersContext {
  filters: Filters;
  tab: TypeTab;
  includeSub: boolean;
  inFolder: boolean;
  setFilters(patch: Partial<Filters>): void;
  setTab(t: TypeTab): void;
  setIncludeSub(on: boolean): void;
  clearAll(): void;
  /** Culling with its counts and problems, in place of the plain Culling row. */
  cull?: HTMLElement | null;
}

/** A row of toggle buttons where exactly one is pressed. */
export function choice<T extends string | number>(label: string, options: Array<[T, string]>, current: T, pick: (v: T) => void, cols = options.length): HTMLElement {
  return h('div', null,
    h('div', { class: 'section-label fp-label' }, label),
    h('div', { class: 'fp-choice', role: 'group', 'aria-label': label, style: { gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` } },
      options.map(([v, text]) => h('button', { 'aria-pressed': String(current === v), onClick: () => pick(v) }, text))));
}

export function filtersPanel(c: FiltersContext): HTMLElement {
  const f = c.filters;
  const check = (text: string, on: boolean, set: (v: boolean) => void, disabled = false, title?: string) =>
    h('label', { class: 'fp-check', title }, h('input', { type: 'checkbox', checked: on, disabled, onChange: (e: Event) => set((e.target as HTMLInputElement).checked) }), text);
  const select = (text: string, value: string, options: Array<[string, string]>, set: (v: string) => void) =>
    h('label', { class: 'fp-select' }, h('span', null, text), h('select', { class: 'select sm dark', onChange: (e: Event) => set((e.target as HTMLSelectElement).value) },
      options.map(([v, t]) => h('option', { value: v, selected: v === value }, t))));
  return h('div', { class: 'fp' },
    choice<TypeTab>('Type', [['all', 'All'], ['video', 'Video'], ['image', 'Image'], ['audio', 'Audio'], ['other', 'Other']], c.tab, (t) => c.setTab(t), 5),
    c.cull ?? choice<Filters['cull']>('Culling', [['any', 'Any'], ['keep', 'Kept'], ['reject', 'Rejected'], ['none', 'Not marked']],
      f.cull, (v) => c.setFilters({ cull: v }), 2),
    choice<number>('Minimum rating', [[0, 'Any'], [1, '1★'], [2, '2★'], [3, '3★'], [4, '4★'], [5, '5★']], f.minStars, (n) => c.setFilters({ minStars: n }), 6),
    h('div', { class: 'section-label fp-label' }, 'More'),
    check('Favourites only', f.fav, (v) => c.setFilters({ fav: v })),
    check('Portrait only', f.orientation === 'portrait', (v) => c.setFilters({ orientation: v ? 'portrait' : 'any' })),
    check('Has notes', f.notes === 'has', (v) => c.setFilters({ notes: v ? 'has' : 'any' })),
    check('Include subfolders', c.includeSub, (v) => c.setIncludeSub(v), !c.inFolder, c.inFolder ? undefined : 'Only for folders'),
    select('Label', f.label ?? '', [['', 'Any'], ...LABELS.map((l): [string, string] => [l.id, l.name])], (v) => c.setFilters({ label: (v || null) as Filters['label'] })),
    h('div', { class: 'fp-actions' },
      h('button', { class: 'btn strong', onClick: () => c.clearAll() }, 'Clear all')));
}
