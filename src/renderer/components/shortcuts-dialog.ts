// Help › Keyboard shortcuts: every key the app answers to, by place, and changing
// them — + then press the new key, × takes a key off, Reset one action or all of them back to the starting keys.
// A key that already does something else in the same place asks first and moves over. Saved for every window.
import { AREAS, DEFAULT_SHORTCUTS, clashes, comboOf, conflicts, keysFor, shortcutDef, type Keymap, type ShortcutDef } from '../../core/keys/shortcuts.js';
import { h, fill } from '../lib/dom.js';
import { keymap, saveKeymap } from '../lib/shortcuts.js';
import { icon } from '../icons/icons.js';
import { confirmDialog, openModal, toast } from './modal.js';

let open = false;

export function openShortcuts(): void {
  if (open) return;
  open = true;
  let query = '';
  let capturing: string | null = null;
  const list = h('div', { class: 'kb-list' });
  const warn = h('div', { class: 'kb-warn hidden', role: 'status' });
  const search = h('input', {
    class: 'input kb-search', type: 'search', placeholder: 'Search actions or keys', 'aria-label': 'Search shortcuts',
    onInput: (e: Event) => { query = (e.target as HTMLInputElement).value.trim().toLowerCase(); render(); },
  }) as HTMLInputElement;

  const save = async (next: Keymap) => { await saveKeymap(next); render(); };
  const setKeys = (id: string, keys: string[]) => save({ ...keymap(), [id]: keys });

  /** A new key for `id`: when another action here has it, asks, then moves it over. */
  const assign = async (id: string, combo: string) => {
    const map = keymap(), mine = keysFor(id, map);
    if (mine.includes(combo)) return;
    const others = clashes(id, combo, map);
    if (others.length) {
      const names = others.map((o) => `“${shortcutDef(o)?.name}”`).join(', ');
      if (!(await confirmDialog(`${combo} is already used`, `${combo} is ${names} here. Use it for “${shortcutDef(id)?.name}” and take it off there?`, 'Use it here'))) return;
    }
    const next: Keymap = { ...map };
    for (const o of others) next[o] = keysFor(o, map).filter((k) => k !== combo);
    next[id] = [...mine, combo].slice(-4);
    await save(next);
    toast(`${combo}: ${shortcutDef(id)?.name}`, 1600);
  };

  // Pressing the new key: before every other key handler (and the dialog's own Esc).
  const onCapture = (e: KeyboardEvent) => {
    if (!capturing) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.key === 'Escape' && !e.ctrlKey && !e.altKey && !e.shiftKey) { capturing = null; render(); return; }
    const combo = comboOf(e);
    if (!combo) return;
    const id = capturing;
    capturing = null;
    void assign(id, combo).then(render);
  };
  window.addEventListener('keydown', onCapture, true);

  const row = (s: ShortcutDef): HTMLElement => {
    const map = keymap(), keys = keysFor(s.id, map), changed = s.id in map;
    return h('div', { class: 'kb-row' + (changed ? ' changed' : ''), 'data-id': s.id },
      h('span', { class: 'kb-name' }, s.name),
      h('span', { class: 'kb-keys' },
        keys.map((k) => h('span', { class: 'kb-key' }, h('kbd', null, k),
          h('button', { class: 'kb-x', 'aria-label': `Remove ${k}`, title: `Take ${k} off`, onClick: () => void setKeys(s.id, keys.filter((x) => x !== k)) }, '×'))),
        capturing === s.id
          ? h('span', { class: 'kb-press', title: 'Esc: cancel' }, 'Press a key…')
          : h('button', { class: 'btn sm kb-add', title: 'Add a key: click, then press it', onClick: () => { capturing = s.id; render(); } }, '+'),
        !keys.length && capturing !== s.id ? h('span', { class: 'muted kb-none' }, 'No key') : null),
      changed ? h('button', { class: 'btn sm kb-reset', title: `Back to ${s.keys.join(' / ') || 'no key'}`, onClick: () => { const { [s.id]: _x, ...rest } = keymap(); void save(rest); } }, 'Reset') : h('span'));
  };

  const render = () => {
    const map = keymap();
    const hit = (s: ShortcutDef) => !query || s.name.toLowerCase().includes(query) || keysFor(s.id, map).some((k) => k.toLowerCase().includes(query));
    fill(list, AREAS.map(([a, label]) => {
      const rows = DEFAULT_SHORTCUTS.filter((s) => s.area === a && hit(s));
      return rows.length ? h('section', { class: 'kb-area' }, h('h3', null, label), rows.map(row)) : null;
    }));
    const c = conflicts(map);
    warn.classList.toggle('hidden', !c.length);
    fill(warn, c.length ? [icon('info', 14), ` ${c.length} key${c.length === 1 ? ' does' : 's do'} two things in one place: `, c.slice(0, 3).map((x) => `${x.combo} (${x.ids.map((i) => shortcutDef(i)?.name).join(' / ')})`).join('; ')] : []);
    if (capturing) list.querySelector<HTMLElement>(`[data-id="${CSS.escape(capturing)}"]`)?.scrollIntoView({ block: 'nearest' });
  };

  const m = openModal('Keyboard shortcuts', h('div', { class: 'kb' },
    search, warn, list),
  (close) => [
    h('button', {
      class: 'btn', title: 'Every key back to the ones the app started with',
      onClick: async () => { if (await confirmDialog('Reset all shortcuts?', 'Every key goes back to its default.', 'Reset all')) void save({}); },
    }, 'Reset all…'),
    h('span', { class: 'spacer' }),
    h('button', { class: 'btn accent', onClick: () => close() }, 'Done'),
  ]);
  m.body.closest('.modal')?.classList.add('kb-modal');
  // Closing (Done, Esc, outside): stop listening.
  const obs = new MutationObserver(() => { if (!document.body.contains(m.body)) { open = false; window.removeEventListener('keydown', onCapture, true); obs.disconnect(); } });
  obs.observe(document.body, { childList: true });
  render();
  search.focus();
}
