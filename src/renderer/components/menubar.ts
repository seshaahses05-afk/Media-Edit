// The in-window menus (File, Edit, View, Tools, Help) from the design.
import { h } from '../lib/dom.js';

export interface MenuItem {
  label: string;
  run?: () => void;
  keys?: string;
  disabled?: boolean;
  title?: string;
  /** Right-click menus: a sub-menu; a mark when chosen (✓, or ● with `radio`). */
  sub?: MenuEntry[];
  checked?: boolean;
  radio?: boolean;
}
export type MenuEntry = MenuItem | 'separator';
export interface Menu { label: string; items: () => MenuEntry[] }

export function menubar(menus: Menu[]): HTMLElement {
  const nav = h('nav', { class: 'menubar', 'aria-label': 'Main menu' });
  let openPop: { pop: HTMLElement; btn: HTMLButtonElement } | null = null;

  const close = () => {
    if (!openPop) return;
    openPop.pop.remove();
    openPop.btn.setAttribute('aria-expanded', 'false');
    openPop = null;
  };

  const open = (menu: Menu, btn: HTMLButtonElement) => {
    close();
    const pop = h('div', { class: 'menu-pop', role: 'menu' },
      menu.items().map((it) => it === 'separator'
        ? h('hr')
        : h('button', {
          role: 'menuitem', disabled: it.disabled, title: it.title,
          onClick: () => { close(); it.run?.(); },
        }, h('span', null, it.label), it.keys ? h('span', { class: 'kbd' }, it.keys) : null)));
    btn.parentElement!.appendChild(pop);
    btn.setAttribute('aria-expanded', 'true');
    openPop = { pop, btn };
    (pop.querySelector('button:not(:disabled)') as HTMLElement | null)?.focus();
  };

  for (const m of menus) {
    const btn = h('button', { 'aria-haspopup': 'menu', 'aria-expanded': 'false' }, m.label);
    btn.addEventListener('click', () => (openPop?.btn === btn ? close() : open(m, btn)));
    btn.addEventListener('mouseenter', () => { if (openPop && openPop.btn !== btn) open(m, btn); });
    nav.appendChild(h('div', null, btn));
  }

  document.addEventListener('mousedown', (e) => {
    if (openPop && !nav.contains(e.target as Node)) close();
  });
  document.addEventListener('keydown', (e) => {
    if (!openPop) return;
    if (e.key === 'Escape') { close(); e.stopPropagation(); }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const items = [...openPop.pop.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
      const i = items.indexOf(document.activeElement as HTMLButtonElement);
      items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
      e.preventDefault();
    }
  }, true);
  return nav;
}
