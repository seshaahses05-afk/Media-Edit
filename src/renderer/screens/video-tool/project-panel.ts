// The Video tool's Project panel: the videos, sounds and photos brought in for
// this video — Import…, or dropped in from Windows or the Organizer — each with a small picture, its name and length.
// Fast with hundreds of files: only the paths are kept (each file
// stays in its own folder); the details of many files are read in one go; pictures come from the gallery's saved
// thumbnails, made once and only for the rows in view, a few at a time; a file that is gone shows Not found with
// Locate… to point to where it is now.
// Drag one onto the timeline (a video or photo goes on a V2 … track, a sound on an A … track), or double-click it
// to put it at the playhead. Only the list is saved with the video; the files are never copied or changed.
import { shortcut } from '../../lib/shortcuts.js';
import { kindOf } from '../../../shared/media-types.js';
import { api } from '../../api.js';
import { fill, h } from '../../lib/dom.js';
import { icon } from '../../icons/icons.js';
import { requestInfo } from '../../lib/media-info.js';
import { keepOnScreen } from '../organizer/gallery.js';
import type { FileEntry } from '../../../shared/types.js';

/** What a Project item carries when it is dragged onto the timeline. */
export const PROJECT_DRAG = 'application/x-media-edit';

/** The files a Project drag carries: several as a list, one as its path. */
export function projectDragPaths(data: string): string[] {
  if (!data.startsWith('[')) return [data];
  try { const v = JSON.parse(data) as unknown; return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []; } catch { return []; }
}

export interface ProjectHost {
  items(): string[];
  setItems(paths: string[]): void;
  /** Put a file at the playhead (double-click). */
  place(path: string): void;
  /** Several files at the playhead, one after another. */
  placeMany(paths: string[]): void;
}

type Meta = { kind: 'video' | 'audio' | 'image'; dur: number; thumb: string; missing: boolean; entry?: FileEntry; asked?: boolean };

const name = (p: string) => p.split(/[\\/]/).pop() ?? p;
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Files from a drop (Windows, or the Organizer's drag) that the timeline can use. */
export function droppedMedia(e: DragEvent): string[] {
  const out: string[] = [];
  for (const f of e.dataTransfer?.files ?? []) {
    const p = api.pathForFile(f);
    const k = p ? kindOf(name(p)) : null;
    if (p && k && ['video', 'audio', 'image'].includes(k)) out.push(p);
  }
  return out;
}

export class ProjectPanel {
  readonly el = h('aside', { class: 'vt-project', 'aria-label': 'Project' });
  private meta = new Map<string, Meta>();
  private folded = false;
  /** The chosen files and where a Shift range starts. */
  private sel = new Set<string>();
  private anchor: string | null = null;
  /** Files whose details are being read; the rows in view (kept in the thumbnail queue); what watches them. */
  private checking = new Set<string>();
  private onScreen = new Set<string>();
  private seen: IntersectionObserver | null = null;

  constructor(private readonly host: ProjectHost) {
    keepOnScreen(this.onScreen);
    // Its own keys while it has the focus: choose all, remove, put on the timeline, import, up / down.
    this.el.tabIndex = 0;
    this.el.addEventListener('keydown', (e) => {
      if ((e.target as Element).closest('input, textarea, select')) return;
      const id = shortcut('project', e);
      if (!id || !this.key(id)) return;
      e.preventDefault();
      e.stopPropagation();
    });
    this.el.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); this.el.classList.add('drop-target'); } });
    this.el.addEventListener('dragleave', () => this.el.classList.remove('drop-target'));
    this.el.addEventListener('drop', (e) => { e.preventDefault(); this.el.classList.remove('drop-target'); this.add(droppedMedia(e)); });
  }

  /** New files at the end of the list (ones already there are skipped). */
  /** Shown again when it was folded away. */
  unfold(): void {
    if (!this.folded) return;
    this.folded = false;
    this.el.classList.remove('folded');
    this.render();
  }

  add(paths: string[]): void {
    const have = this.host.items(), low = new Set(have.map((p) => p.toLowerCase()));
    const fresh = paths.filter((p) => !low.has(p.toLowerCase()));
    if (fresh.length) this.host.setItems([...have, ...fresh]);
  }

  /** The details of files not read yet, many in one go; then the list is drawn again. */
  private readDetails(paths: string[]): void {
    const fresh = paths.filter((p) => !this.meta.has(p) && !this.checking.has(p));
    if (!fresh.length) return;
    for (const p of fresh) this.checking.add(p);
    void (async () => {
      for (let i = 0; i < fresh.length; i += 300) {
        const part = fresh.slice(i, i + 300);
        const r = await api.filesInfo(part).catch(() => ({ files: [] as FileEntry[], missing: part }));
        const found = new Map(r.files.map((f) => [f.path.toLowerCase(), f]));
        for (const p of part) {
          const f = found.get(p.toLowerCase()), kind = (kindOf(name(p)) as Meta['kind']) ?? 'video';
          this.meta.set(p, f ? { kind, dur: 0, thumb: '', missing: false, entry: f } : { kind, dur: 0, thumb: '', missing: true });
          this.checking.delete(p);
        }
      }
      this.render();
    })();
  }

  /** A row came into view: its picture and length, from the saved thumbnails (made once if there is none). */
  private loadRow(path: string): void {
    const m = this.meta.get(path);
    if (!m?.entry || m.asked) return;
    m.asked = true;
    this.onScreen.add(path);
    requestInfo(m.entry, (info) => {
      if (info.thumb) m.thumb = info.thumb;
      if (info.durationSec) m.dur = info.durationSec;
      this.updateRow(path);
    });
  }

  /** One row's picture and length, changed in place. */
  private updateRow(path: string): void {
    const li = [...this.el.querySelectorAll<HTMLElement>('li[data-path]')].find((x) => x.dataset.path === path);
    if (li) li.replaceWith(this.row(path));
  }

  /** Locate…: the file chosen where it is now takes the place of the one not found. */
  private async locate(path: string): Promise<void> {
    const [to] = await api.pickMediaFiles(`Locate ${name(path)}`);
    if (!to) return;
    this.meta.delete(path);
    this.meta.delete(to);
    const items = this.host.items();
    this.host.setItems(items.includes(to) ? items.filter((p) => p !== path) : items.map((p) => (p === path ? to : p)));
  }

  render(): void {
    if (this.folded) {
      fill(this.el, h('button', { class: 'icon-btn sm vt-proj-unfold', title: 'Project', 'aria-label': 'Show the Project panel', onClick: () => { this.folded = false; this.el.classList.remove('folded'); this.render(); } }, icon('folderOpen', 15)));
      return;
    }
    const items = this.host.items();
    this.readDetails(items);
    fill(this.el,
      h('div', { class: 'vt-proj-head' },
        h('b', null, 'Project'),
        h('span', { class: 'spacer' }),
        h('button', { class: 'btn sm', onClick: async () => this.add(await api.pickMediaFiles('Import to the project')) }, icon('plus', 13), 'Import…'),
        h('button', { class: 'icon-btn sm flat', title: 'Hide the Project panel', 'aria-label': 'Hide the Project panel', onClick: () => { this.folded = true; this.el.classList.add('folded'); this.render(); } }, icon('chevLeft', 14))),
      this.list(items));
  }

  /** The list: a click on empty space clears the choice; a drag there draws a box that chooses what it touches. */
  private list(items: string[]): HTMLElement {
    for (const p of [...this.sel]) if (!items.includes(p)) this.sel.delete(p);
    const ul = h('ul', { class: 'vt-proj-list' }, items.map((p) => this.row(p)));
    // Pictures and lengths only for the rows in view (and just below), a few at a time.
    this.seen?.disconnect();
    this.seen = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const p = (e.target as HTMLElement).dataset.path!;
        if (e.isIntersecting) this.loadRow(p);
      }
    }, { root: ul, rootMargin: '200px' });
    queueMicrotask(() => { for (const li of ul.querySelectorAll<HTMLElement>('li[data-path]')) this.seen?.observe(li); });
    ul.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || (e.target as Element).closest('li')) return;
      e.preventDefault();
      const keep = e.ctrlKey || e.shiftKey ? new Set(this.sel) : new Set<string>();
      const box = h('div', { class: 'vt-proj-box' }), r0 = ul.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY;
      ul.append(box);
      const move = (m: MouseEvent) => {
        const a = { l: Math.min(x0, m.clientX), r: Math.max(x0, m.clientX), t: Math.min(y0, m.clientY), b: Math.max(y0, m.clientY) };
        Object.assign(box.style, { left: `${a.l - r0.left}px`, top: `${a.t - r0.top + ul.scrollTop}px`, width: `${a.r - a.l}px`, height: `${a.b - a.t}px` });
        this.sel = new Set(keep);
        for (const li of ul.querySelectorAll<HTMLElement>('li[data-path]')) {
          const b = li.getBoundingClientRect();
          const hit = b.left < a.r && b.right > a.l && b.top < a.b && b.bottom > a.t;
          if (hit) this.sel.add(li.dataset.path!);
          li.classList.toggle('on', this.sel.has(li.dataset.path!));
        }
      };
      const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); box.remove(); this.render(); };
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
    });
    return ul;
  }

  /** A Project panel key; false when it does nothing here (it goes on to the timeline). */
  private key(id: string): boolean {
    const items = this.host.items(), chosen = items.filter((p) => this.sel.has(p));
    switch (id) {
      case 'project.selectAll': this.sel = new Set(items); this.render(); return true;
      case 'project.remove': if (!chosen.length) return false; this.host.setItems(items.filter((p) => !this.sel.has(p))); this.sel.clear(); return true;
      case 'project.insert': if (!chosen.length) return false; this.host.placeMany(chosen.filter((p) => !this.meta.get(p)?.missing)); return true;
      case 'project.import': void api.pickMediaFiles('Import to the project').then((ps) => this.add(ps)); return true;
      case 'project.up': case 'project.down': {
        if (!items.length) return false;
        const at = this.anchor ? items.indexOf(this.anchor) : -1, next = items[Math.max(0, Math.min(items.length - 1, at + (id === 'project.up' ? -1 : 1)))];
        this.sel = new Set([next]); this.anchor = next; this.render(); return true;
      }
    }
    return false;
  }

  /** A row clicked: it alone; Ctrl adds or takes it away; Shift chooses the rows between. */
  private choose(path: string, e: MouseEvent): void {
    const items = this.host.items();
    if (e.shiftKey && this.anchor && items.includes(this.anchor)) {
      const a = items.indexOf(this.anchor), b = items.indexOf(path);
      if (!e.ctrlKey) this.sel.clear();
      for (let i = Math.min(a, b); i <= Math.max(a, b); i++) this.sel.add(items[i]);
    } else if (e.ctrlKey || e.metaKey) {
      if (this.sel.has(path)) this.sel.delete(path); else this.sel.add(path);
      this.anchor = path;
    } else {
      this.sel = new Set([path]);
      this.anchor = path;
    }
    this.render();
  }

  private row(path: string): HTMLElement {
    const m = this.meta.get(path);
    const glyph = m?.kind === 'audio' ? 'audio' : m?.kind === 'image' ? 'image' : 'video';
    const li = h('li', {
      class: 'vt-proj-item' + (m?.missing ? ' missing' : '') + (this.sel.has(path) ? ' on' : ''), title: m?.missing ? `${path} — not found` : path, draggable: m?.missing ? 'false' : 'true',
      'data-path': path,
      onClick: (e: MouseEvent) => { if (!(e.target as Element).closest('button')) this.choose(path, e); },
      onDblclick: () => { if (!m?.missing) this.host.place(path); },
    },
    h('span', { class: 'vt-proj-pic', style: { backgroundImage: m?.thumb ? `url("${m.thumb}")` : '' } }, m?.thumb ? null : icon(glyph, 16)),
    h('span', { class: 'vt-proj-text' }, h('span', { class: 'ell' }, name(path)),
      m?.missing
        ? h('span', { class: 'vt-proj-missing' }, 'Not found ', h('button', { class: 'link-btn', title: 'Choose where this file is now', onClick: () => void this.locate(path) }, 'Locate…'))
        : h('span', { class: 'muted mono' }, m?.kind === 'image' ? 'Photo' : m?.dur ? clock(m.dur) : '')),
    h('button', { class: 'icon-btn sm flat vt-proj-x', title: 'Remove from the project (the file stays)', 'aria-label': `Remove ${name(path)} from the project`,
      onClick: () => this.host.setItems(this.host.items().filter((x) => x !== path)) }, icon('x', 12)));
    // Dragged: the chosen files together, in the panel's order, when this one is among them.
    li.addEventListener('dragstart', (e) => {
      const items = this.host.items(), many = this.sel.has(path) && this.sel.size > 1 ? items.filter((p) => this.sel.has(p) && !this.meta.get(p)?.missing) : [];
      e.dataTransfer?.setData(PROJECT_DRAG, many.length > 1 ? JSON.stringify(many) : path);
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy';
    });
    return li;
  }
}
