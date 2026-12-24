// Dialog windows inside the app, a confirm dialog, and short status messages (toasts).
import { h, type Child } from '../lib/dom.js';

export interface ModalHandle { close(): void; body: HTMLElement }

/**
 * `canClose`: Esc and a click outside close the window only while it says yes (a window still working, such as
 * captions being made, keeps open until its own Cancel; audit fix, 16 Nov 2026).
 */
export function openModal(title: string, content: Child, foot: (close: () => void) => Child, canClose: () => boolean = () => true): ModalHandle {
  const prevFocus = document.activeElement as HTMLElement | null;
  const body = h('div', null, content);
  const box = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('h2', null, title), body);
  const backdrop = h('div', { class: 'modal-backdrop' }, box);
  const close = () => {
    backdrop.remove();
    document.removeEventListener('keydown', onKey, true);
    prevFocus?.focus();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); if (canClose()) close(); }
  };
  box.appendChild(h('div', { class: 'foot' }, foot(close)));
  backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop && canClose()) close(); });
  document.addEventListener('keydown', onKey, true);
  document.body.appendChild(backdrop);
  (box.querySelector('button.accent, input, button') as HTMLElement | null)?.focus();
  return { close, body };
}

/**
 * A question with several answers (Keep changes / Discard / Cancel): the value of the button pressed; null when
 * closed without one (Esc, outside). The last choice is the main (green) one.
 */
export function choiceDialog<T>(title: string, message: string | HTMLElement, choices: Array<[label: string, value: T]>): Promise<T | null> {
  return new Promise((resolve) => {
    let answered = false;
    const m = openModal(title, typeof message === 'string' ? h('p', null, message) : message, (close) => choices.map(([label, value], i) =>
      h('button', { class: 'btn' + (i === choices.length - 1 ? ' accent' : ''), onClick: () => { answered = true; resolve(value); close(); } }, label)));
    const obs = new MutationObserver(() => { if (!document.body.contains(m.body)) { obs.disconnect(); if (!answered) resolve(null); } });
    obs.observe(document.body, { childList: true });
  });
}

export function confirmDialog(title: string, message: string, okLabel: string): Promise<boolean> {
  return new Promise((resolve) => {
    let answered = false;
    const done = (v: boolean, close: () => void) => { answered = true; resolve(v); close(); };
    const m = openModal(title, h('p', null, message), (close) => [
      h('button', { class: 'btn', onClick: () => done(false, close) }, 'Cancel'),
      h('button', { class: 'btn accent', onClick: () => done(true, close) }, okLabel),
    ]);
    const observer = new MutationObserver(() => {
      if (!document.body.contains(m.body)) { observer.disconnect(); if (!answered) resolve(false); }
    });
    observer.observe(document.body, { childList: true });
  });
}

let toastTimer = 0;
export function toast(message: string, ms = 3200): void {
  document.querySelector('.toast')?.remove();
  const t = h('div', { class: 'toast', role: 'status' }, message);
  document.body.appendChild(t);
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.remove(), ms);
}

/** Long pages open at their top (the buttons take the focus, which would scroll to the bottom). */
export function showTop(el: HTMLElement): void {
  setTimeout(() => { const m = el.closest('.modal'); if (m) m.scrollTop = 0; el.scrollTop = 0; }, 0);
}
