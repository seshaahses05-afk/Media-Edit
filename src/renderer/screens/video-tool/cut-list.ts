// The Cut tab's parts list: what were Trim's In / Out parts and the Clips list —
// tick to save, name, play, edit (back into In / Out), delete; Export list as CSV. Numbered and coloured like the
// parts on the timeline. Edit part opens a part in Reel edit; Caption & export all does every ticked part.
import { h, fill } from '../../lib/dom.js';
import { icon } from '../../icons/icons.js';
import { CLIP_COLORS, lengthText, type Clip } from './vt-state.js';
import { SHAPES } from '../../../core/reel/part-edit.js';
import { overlapsOf } from '../../../core/edit/part-tidy.js';

export interface CutListActions {
  /** A tick or a name changed (the part itself was changed in place). */
  changed(): void;
  play(c: Clip): void;
  edit(c: Clip): void;
  remove(c: Clip): void;
  clear(): void;
  csv(): void;
  /** Reel edit for this part only. */
  editPart(c: Clip): void;
  /** Caption & export all ticked parts. */
  batch(): void;
  /** Tidy up…: the parts that share footage, joined or one kept. */
  tidy(): void;
}

/**
 * Fills `el` with the list; `saves(c, i)` is the file a part saves as ("" when it goes into the joined video). A part
 * that shares footage with another shows "Overlaps 2"; Tidy up… is there while any do.
 */
export function cutList(el: HTMLElement, parts: Clip[], tc: (t: number) => string, saves: (c: Clip, i: number) => string, a: CutListActions, frame = 1 / 30): void {
  const ticked = parts.filter((c) => c.on);
  const total = ticked.reduce((n, c) => n + c.outS - c.inS, 0);
  const over = overlapsOf(parts, frame / 2), overlapping = over.filter((o) => o.length).length;
  fill(el,
    h('div', { class: 'vt-cl-head' },
      h('h2', null, 'Parts'),
      h('span', { class: 'muted' }, `${parts.length} part${parts.length === 1 ? '' : 's'} · ${ticked.length} ticked · ${lengthText(total)}`),
      overlapping ? h('span', { class: 'vt-cl-over', title: 'These parts share footage: the same picture is saved more than once' }, `${overlapping} overlapping`) : null,
      h('span', { class: 'spacer' }),
      h('button', {
        class: 'btn sm', disabled: !overlapping, onClick: () => a.tidy(),
        title: overlapping ? 'Parts that share footage: join them into one, or keep one (you choose; Ctrl+Z undoes it)' : 'Nothing to tidy: no parts share footage (names follow time order by themselves)',
      }, icon('heal', 14), 'Tidy up…'),
      h('button', { class: 'btn sm accent', disabled: !ticked.length, onClick: () => a.batch() }, icon('captions', 14), 'Caption & export all'),
      h('button', { class: 'link-btn', onClick: () => a.csv() }, 'Export list as CSV'),
      h('button', { class: 'link-btn', onClick: () => a.clear() }, 'Clear list')),
    h('div', { class: 'vt-cl-scroll' }, h('table', { class: 'vt-cl' },
      h('thead', null, h('tr', null,
        h('th', null, h('span', { class: 'sr-only' }, 'Save')), h('th', null, '#'), h('th', null, 'Name'), h('th', null, 'In'), h('th', null, 'Out'),
        h('th', null, 'Length'), h('th', null, 'Saves as'), h('th', null, h('span', { class: 'sr-only' }, 'Actions')))),
      h('tbody', null, parts.map((c, i) => h('tr', { class: c.on ? '' : 'off' },
        h('td', null, h('input', {
          type: 'checkbox', checked: c.on, 'aria-label': `Save part ${i + 1}`,
          onChange: (e: Event) => { c.on = (e.target as HTMLInputElement).checked; a.changed(); },
        })),
        h('td', null, h('span', { class: 'vt-num', style: { background: CLIP_COLORS[i % CLIP_COLORS.length] } }, String(i + 1))),
        h('td', null, h('div', { class: 'vt-cl-namecell' }, h('input', {
          class: 'input sm dark vt-cl-name', value: c.name, 'aria-label': `Name of part ${i + 1}`, maxLength: 80,
          onChange: (e: Event) => { c.name = (e.target as HTMLInputElement).value; a.changed(); },
          onKeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); },
        }), c.edit ? h('span', { class: 'vt-cl-tag', title: 'Has its own edits' }, `${c.edit.reel.texts.some((t) => t.caption) ? 'CC · ' : ''}${SHAPES.find(([s]) => s === c.edit!.shape)?.[1] ?? ''}`) : null,
        over[i].length ? h('span', { class: 'vt-cl-over', title: `Shares footage with ${over[i].map((j) => parts[j].name).join(', ')}` }, `Overlaps ${over[i].map((j) => j + 1).join(', ')}`) : null)),
        h('td', { class: 'mono' }, tc(c.inS)), h('td', { class: 'mono' }, tc(c.outS)), h('td', { class: 'mono' }, lengthText(c.outS - c.inS)),
        h('td', { class: 'mono muted ell vt-cl-file' }, c.on ? saves(c, i) || 'joined' : '—'),
        h('td', null, h('div', { class: 'vt-cl-actions' },
          h('button', { class: 'icon-btn sm', 'aria-label': `Edit part ${i + 1}`, title: 'Edit part (Reel edit, this part only)', onClick: () => a.editPart(c) }, icon('reel', 13)),
          h('button', { class: 'icon-btn sm', 'aria-label': `Play part ${i + 1}`, title: 'Play this part', onClick: () => a.play(c) }, icon('play', 12)),
          h('button', { class: 'icon-btn sm', 'aria-label': `Back into In / Out: part ${i + 1}`, title: 'Back into In / Out (leaves the list)', onClick: () => a.edit(c) }, icon('edit', 13)),
          h('button', { class: 'icon-btn sm', 'aria-label': `Delete part ${i + 1}`, title: 'Delete this part', onClick: () => a.remove(c) }, icon('trash', 13))))))))));
}
