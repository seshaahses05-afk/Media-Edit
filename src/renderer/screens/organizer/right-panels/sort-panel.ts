// Sort panel (compact layout brief §7.6).
import { h } from '../../../lib/dom.js';
import { SORTS, type SortDir, type SortKey } from '../state.js';

export interface SortContext {
  sort: SortKey;
  dir: SortDir;
  setSort(k: SortKey, defaultDir: SortDir): void;
  setDir(d: SortDir): void;
}

export function sortPanel(c: SortContext): HTMLElement {
  return h('div', { class: 'fp' },
    h('div', { class: 'section-label fp-label' }, 'Sort by'),
    h('div', { class: 'sort-list', role: 'radiogroup', 'aria-label': 'Sort by' },
      SORTS.map(([k, label, dir]) => h('label', { class: 'sort-opt' + (c.sort === k ? ' on' : '') },
        h('input', { type: 'radio', name: 'organizer-sort', checked: c.sort === k, onChange: () => c.setSort(k, dir) }), label))),
    h('div', { class: 'section-label fp-label' }, 'Order'),
    h('div', { class: 'fp-choice', role: 'group', 'aria-label': 'Order', style: { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' } },
      h('button', { 'aria-pressed': String(c.dir === 'asc'), onClick: () => c.setDir('asc') }, 'Ascending ↑'),
      h('button', { 'aria-pressed': String(c.dir === 'desc'), onClick: () => c.setDir('desc') }, 'Descending ↓')));
}
