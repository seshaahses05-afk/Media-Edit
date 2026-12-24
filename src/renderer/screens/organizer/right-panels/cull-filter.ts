// Filters › Culling: Any / Kept / Rejected / Not marked with how many videos each
// has, Hide rejected, and the problems the check found — how many videos have each (a problem counts when it lasts
// about a second or more) — to tick and see only those; how many are checked, and Check them for the rest.
import { cullCounts, ISSUES } from '../../../../core/cull/issues.js';
import type { CullIssueKind } from '../../../../shared/types.js';
import { h } from '../../../lib/dom.js';
import { cullFor, isChecking } from '../../../lib/cull-state.js';
import type { Filters } from '../state.js';
import { choice } from './filters-panel.js';

export interface CullFilterContext {
  filters: Filters;
  /** The videos where the gallery is looking (before the filters). */
  videos: string[];
  setFilters(patch: Partial<Filters>): void;
  /** Check these videos for problems (in the background, one at a time). */
  check(paths: string[]): void;
}

export function cullSection(c: CullFilterContext): HTMLElement {
  const f = c.filters, n = cullCounts(c.videos.map((p) => cullFor(p)));
  const unchecked = c.videos.filter((p) => !cullFor(p).scan && !isChecking(p));
  const toggle = (k: CullIssueKind, on: boolean) => c.setFilters({ issues: on ? [...f.issues, k] : f.issues.filter((x) => x !== k) });
  return h('div', { class: 'fp-cull' },
    choice<Filters['cull']>('Culling', [['any', 'Any'], ['keep', `Kept ${n.keep}`], ['reject', `Rejected ${n.reject}`], ['none', `Not marked ${n.none}`]],
      f.cull, (v) => c.setFilters({ cull: v }), 2),
    h('label', { class: 'fp-check' }, h('input', { type: 'checkbox', checked: f.hideRejected, onChange: (e: Event) => c.setFilters({ hideRejected: (e.target as HTMLInputElement).checked }) }), 'Hide rejected'),
    h('div', { class: 'fp-cull-head' }, h('span', { class: 'section-label fp-label' }, 'Problems found'), h('span', { class: 'muted' }, `${n.checked} of ${n.total} checked`)),
    h('div', { class: 'fp-issues' }, ISSUES.map(([k, name]) => {
      const on = f.issues.includes(k);
      return h('label', { class: 'fp-check fp-issue' + (n.issues[k] || on ? '' : ' none') },
        h('input', { type: 'checkbox', checked: on, disabled: !n.issues[k] && !on, onChange: (e: Event) => toggle(k, (e.target as HTMLInputElement).checked) }),
        h('span', null, name), h('span', { class: 'mono fp-count' }, String(n.issues[k])));
    })),
    unchecked.length ? h('div', { class: 'fp-cull-more' },
      h('span', { class: 'muted' }, `${unchecked.length} not checked yet`),
      h('button', { class: 'btn sm', onClick: () => c.check(unchecked) }, 'Check them')) : null);
}
