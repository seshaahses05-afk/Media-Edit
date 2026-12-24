// Right-click menu, using the same look as the top menus. An item can open a sub-menu (`sub`, ▸; on hover, click or
// →, ← back) and show a mark when chosen (`checked`: ✓, or ● for one choice of several with `radio`).
import { h } from '../lib/dom.js';
import type { MenuEntry, MenuItem } from './menubar.js';

/** The open menu and its open sub-menus, outermost first. */
let stack: HTMLElement[] = [];

function close(): void {
  for (const p of stack) p.remove();
  stack = [];
}

/** Closes the sub-menus deeper than `level`. */
function closeFrom(level: number): void {
  for (const p of stack.splice(level)) p.remove();
}

document.addEventListener('mousedown', (e) => { if (stack.length && !stack.some((p) => p.contains(e.target as Node))) close(); }, true);
document.addEventListener('keydown', (e) => { if (stack.length && e.key === 'Escape') { close(); e.stopPropagation(); } }, true);
window.addEventListener('blur', close);

/** A menu at screen point (x, y), kept inside the window; a sub-menu (`from`) opens beside its item, or on the left. */
function openPop(items: MenuEntry[], x: number, y: number, level: number, from?: DOMRect): HTMLElement {
  closeFrom(level);
  // A column for the marks only in a menu that has any (other menus look as before).
  const marks = items.some((it) => it !== 'separator' && it.checked !== undefined);
  const pop = h('div', { class: 'menu-pop', role: 'menu', style: { position: 'fixed', left: '0', top: '0' } },
    items.map((it) => (it === 'separator' ? h('hr') : row(it, level, marks))));
  document.body.appendChild(pop);
  const r = pop.getBoundingClientRect();
  let left = x, top = y;
  if (from) { left = from.right + r.width + 8 > window.innerWidth ? from.left - r.width : from.right; top = from.top - 4; }
  pop.style.left = `${Math.max(4, Math.min(left, window.innerWidth - r.width - 8))}px`;
  pop.style.top = `${Math.max(4, Math.min(top, window.innerHeight - r.height - 8))}px`;
  stack.push(pop);
  pop.addEventListener('keydown', (e) => keys(e, pop, level));
  return pop;
}

function row(it: MenuItem, level: number, marks: boolean): HTMLElement {
  const mark = it.checked ? (it.radio ? '●' : '✓') : '';
  const b = h('button', {
    role: 'menuitem', disabled: it.disabled, title: it.title, 'aria-haspopup': it.sub ? 'menu' : undefined, 'aria-checked': it.checked === undefined ? undefined : String(!!it.checked),
    onClick: () => { if (it.sub) { openSub(b, it, level); return; } close(); it.run?.(); },
    onMouseenter: () => { if (it.sub && !it.disabled) openSub(b, it, level); else closeFrom(level + 1); },
  },
  marks ? h('span', { class: 'menu-mark' }, mark) : null,
  h('span', null, it.label),
  it.keys ? h('span', { class: 'kbd' }, it.keys) : null,
  it.sub ? h('span', { class: 'menu-sub' }, '▸') : null) as HTMLButtonElement;
  return b;
}

function openSub(b: HTMLElement, it: MenuItem, level: number): void {
  if (!it.sub) return;
  // Already open for this item: keep it.
  if (stack[level + 1]?.dataset.of === it.label) return;
  const pop = openPop(it.sub, 0, 0, level + 1, b.getBoundingClientRect());
  pop.dataset.of = it.label;
}

/** ↑ / ↓ move, → opens a sub-menu, ← goes back up, Enter chooses. */
function keys(e: KeyboardEvent, pop: HTMLElement, level: number): void {
  const items = [...pop.querySelectorAll<HTMLButtonElement>(':scope > button:not(:disabled)')];
  const at = items.indexOf(document.activeElement as HTMLButtonElement);
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault(); e.stopPropagation();
    items[(at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
  } else if (e.key === 'ArrowRight' && at >= 0 && items[at].getAttribute('aria-haspopup')) {
    e.preventDefault(); e.stopPropagation();
    items[at].click();
    (stack[level + 1]?.querySelector('button:not(:disabled)') as HTMLElement | null)?.focus();
  } else if (e.key === 'ArrowLeft' && level > 0) {
    e.preventDefault(); e.stopPropagation();
    closeFrom(level);
    (stack[level - 1]?.querySelector(`button[aria-haspopup]`) as HTMLElement | null)?.focus();
  }
}

export function showContextMenu(e: MouseEvent, items: MenuEntry[]): void {
  e.preventDefault();
  close();
  const pop = openPop(items, e.clientX, e.clientY, 0);
  (pop.querySelector('button:not(:disabled)') as HTMLElement | null)?.focus();
}
