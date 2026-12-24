// Tidy up…: Cut's parts that share footage, group by group — each shown as it is
// now, with what to do (join into one, keep one, or leave them), and the list after, before anything changes. Parts
// with their own edits (captions, a Reel shape…) are never joined: only one kept, or all. Tidy up is one Ctrl+Z step.
import { h } from '../../lib/dom.js';
import { openModal } from '../../components/modal.js';
import { applyTidy, defaultChoice, tidyGroups, type TidyChoice, type TidyGroup, type TidyPart } from '../../../core/edit/part-tidy.js';
import { lengthText } from './vt-state.js';

/** What a part has of its own, for the window ("captions · 9:16"), or "". */
function ownEdits(p: TidyPart): string {
  const e = p.edit as { shape?: string; reel?: { texts?: Array<{ caption?: boolean }> } } | undefined;
  if (!e) return '';
  return e.reel?.texts?.some((t) => t.caption) ? 'captions' : 'own edits';
}

const key = (c: TidyChoice): string => (c.kind === 'keep' ? `keep:${c.id}` : c.kind);

/** Opens the window; `apply` gets the choices (one per group) when Tidy up is pressed. */
export function openTidy<T extends TidyPart>(parts: readonly T[], tc: (t: number) => string, frame: number,
  apply: (choices: TidyChoice[], groups: TidyGroup[]) => void): void {
  const groups = tidyGroups(parts, frame);
  if (!groups.length) return;
  const choices: TidyChoice[] = groups.map((g) => defaultChoice(parts, g));
  const after = h('p', { class: 'tidy-after' });
  const count = (): void => {
    const n = applyTidy(parts, groups, choices).length;
    after.textContent = n === parts.length
      ? `After: all ${parts.length} parts stay`
      : `After: ${n} part${n === 1 ? '' : 's'} instead of ${parts.length}`;
  };
  const list = h('div', { class: 'tidy-list' }, groups.map((g, k) => {
    const names = g.parts.map((i) => parts[i].name);
    const others = g.parts.length > 2 ? 'the others' : 'the other';
    const keepEach = g.parts.map((i): [TidyChoice, string] =>
      [{ kind: 'keep', id: parts[i].id }, `Keep ${parts[i].name} only${ownEdits(parts[i]) ? ` (with its ${ownEdits(parts[i])})` : ''}, delete ${others}`]);
    const span = `${tc(Math.min(...g.parts.map((i) => parts[i].inS)))} → ${tc(Math.max(...g.parts.map((i) => parts[i].outS)))}`;
    const options: Array<[TidyChoice, string]> = g.edited ? keepEach
      : g.same ? [[{ kind: 'keep', id: parts[g.parts[0]].id }, 'Keep one (they are the same)']]
        : [[{ kind: 'join' }, `Join into one: ${span}`], ...keepEach];
    options.push([{ kind: 'all' }, 'Leave them as they are']);
    const pick = h('select', {
      class: 'select', 'aria-label': `What to do with ${names.join(' and ')}`,
      onChange: (e: Event) => {
        const o = options.find(([c]) => key(c) === (e.target as HTMLSelectElement).value);
        if (o) choices[k] = o[0];
        count();
      },
    }, options.map(([c, label]) => h('option', { value: key(c), selected: key(c) === key(choices[k]) }, label)));
    return h('div', { class: 'tidy-group' },
      h('h3', null, g.same ? `${names.join(' and ')}: the same footage` : `${names.join(', ')} share footage`),
      g.parts.map((i) => h('div', { class: 'tidy-part' },
        h('span', { class: 'ell' }, parts[i].name),
        h('span', { class: 'mono muted' }, `${tc(parts[i].inS)} → ${tc(parts[i].outS)}`),
        h('span', { class: 'mono muted' }, lengthText(parts[i].outS - parts[i].inS)),
        ownEdits(parts[i]) ? h('span', { class: 'vt-cl-tag' }, ownEdits(parts[i])) : h('span'))),
      pick);
  }));
  count();
  const body = h('div', null,
    list, after);
  openModal('Tidy up parts', body, (close) => [
    h('button', { class: 'btn', onClick: close }, 'Cancel'),
    h('button', { class: 'btn accent', onClick: () => { close(); apply([...choices], groups); } }, 'Tidy up'),
  ]);
}
