// Shared shell for the left and right panels (compact layout brief §5, §7, §8):
// header with title · 📌 pin · ✕ close. Unpinned panels slide over the gallery;
// pinned panels sit in the layout and push the gallery narrower.
import { h, fill } from '../../../lib/dom.js';
import { icon } from '../../../icons/icons.js';

export class SidePanel {
  readonly el: HTMLElement;
  private title = h('span', { class: 'sp-title' });
  private pinBtn: HTMLButtonElement;
  private body = h('div', { class: 'sp-body' });
  private shownContent: Node | null = null;

  constructor(readonly side: 'left' | 'right', onPin: () => void, onClose: () => void) {
    this.pinBtn = h('button', { class: 'sp-btn', 'aria-label': 'Pin panel', title: 'Pin panel open (it then sits beside the gallery)', onClick: onPin }, icon('pin', 14));
    this.el = h('aside', { class: `side-panel ${side} hidden` },
      h('div', { class: 'sp-head' }, this.title, this.pinBtn,
        h('button', { class: 'sp-btn', 'aria-label': 'Close panel', title: 'Close (Esc)', onClick: onClose }, icon('x', 13, { stroke: 2.2 }))),
      this.body);
  }

  /** Shows `content` under `title`, or hides the panel when `content` is null. */
  update(title: string | null, content: Node | null, pinned: boolean): void {
    const wasHidden = this.el.classList.contains('hidden');
    if (!content || !title) { this.el.classList.add('hidden'); return; }
    this.title.textContent = title;
    this.el.setAttribute('aria-label', title);
    if (this.shownContent !== content) { fill(this.body, content); this.shownContent = content; this.body.scrollTop = 0; }
    this.el.classList.remove('hidden');
    this.el.classList.toggle('pinned', pinned);
    this.el.classList.toggle('overlay', !pinned);
    this.pinBtn.setAttribute('aria-pressed', String(pinned));
    this.pinBtn.title = pinned ? 'Unpin (the panel then floats over the gallery)' : 'Pin panel open (it then sits beside the gallery)';
    if (wasHidden) {
      this.el.classList.remove('opening');
      void this.el.offsetWidth; // restart the slide-in
      this.el.classList.add('opening');
    }
  }

  get open(): boolean {
    return !this.el.classList.contains('hidden');
  }
}
