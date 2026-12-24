// Save to: one folder for every export, remembered by the app; none = next to the
// original. The row is shared by the Video tool's Save panel, the Export page and Caption & export all: the folder
// as a link that opens it, Change… to pick another, and Next to the original to go back.
import { api } from '../api.js';
import { toast } from '../components/modal.js';
import { fill, h } from './dom.js';

let folder: string | null = null;
let loading: Promise<void> | null = null;
const rows = new Set<() => void>();

const load = () => (loading ??= api.saveFolderGet().then((f) => { folder = f; rows.forEach((r) => r()); }).catch(() => undefined));

async function set(path: string | null): Promise<void> {
  folder = await api.saveFolderSet(path);
  if (path && !folder) toast('That folder cannot be used.', 2400);
  rows.forEach((r) => r());
}

const tail = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;

/** The Save to folder now (null: next to the original); asks the app once, `changed` runs when it is known. */
export function saveFolderNow(changed?: () => void): string | null {
  if (changed) rows.add(changed);
  void load();
  return folder;
}

/**
 * The Save to row. `near`: the original's folder, opened by the link when files go next to the original (several
 * originals: leave it out).
 */
export function saveToRow(near?: string): HTMLElement {
  const el = h('div', { class: 'save-to' });
  let shown = false;
  const draw = () => {
    if (shown && !el.isConnected) { rows.delete(draw); return; }
    shown ||= el.isConnected;
    const open = folder ?? near;
    fill(el,
      h('span', { class: 'save-to-label' }, 'Save to'),
      open
        ? h('button', { class: 'link-btn save-to-link ell', title: `Open ${open}`, onClick: () => void api.openWithSystem(open) }, folder ? tail(folder) : 'Next to the original')
        : h('span', { class: 'save-to-link muted' }, 'Next to the original'),
      h('span', { class: 'spacer' }),
      h('button', { class: 'btn sm', onClick: async () => { const p = await api.pickFolder(); if (p) await set(p); } }, 'Change…'),
      folder ? h('button', { class: 'link-btn', onClick: () => void set(null) }, 'Next to the original') : null);
  };
  rows.add(draw);
  draw();
  void load();
  requestAnimationFrame(draw);
  return el;
}
