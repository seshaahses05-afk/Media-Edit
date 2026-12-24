// Centre gallery with the 4 views: Grid lock, Thumbnail, Details, List.
// Tiles are added in chunks as the user scrolls, and thumbnails load only when visible.
import { shortDuration } from '../../../core/time/timecode.js';
import type { FileEntry } from '../../../shared/types.js';
import { api } from '../../api.js';
import { h, fill } from '../../lib/dom.js';
import { bytes, date } from '../../lib/format.js';
import { icon, kindIcon, type IconName } from '../../icons/icons.js';
import { labelOf, library } from '../../lib/library.js';
import { cullFor, cullOf } from '../../lib/cull-state.js';
import { clipIssues, issueName } from '../../../core/cull/issues.js';
import type { CullIssueKind } from '../../../shared/types.js';
import { cachedInfo, cancelPending, requestInfo, type MediaInfo } from '../../lib/media-info.js';
import { stopPreview, wireHoverPreview } from './hover-preview.js';
import { cachedQuick, requestQuick } from '../../lib/metadata-cache.js';
import type { QuickCamera } from '../../../shared/types.js';
import { showContextMenu } from '../../components/context-menu.js';
import { showWave } from '../../components/audio-wave-thumb.js';
import { cancelPendingPeaks, requestPeaks } from '../../lib/audio-peaks.js';
import { onFfmpegChange } from '../../lib/ffmpeg-state.js';
import type { ViewMode } from './state.js';

const CHUNK = 240;
/** What every list has on screen: queued work for a file is dropped
 * only when none shows it any more. */
const screens = new Set<Set<string>>();
const onAnyScreen = (path: string) => [...screens].some((s) => s.has(path));
/** Another list using the same thumbnails (Video edit's Project panel): its shown files are kept in the queue. */
export function keepOnScreen(set: Set<string>): void { screens.add(set); }

/** Details view columns. Name is always shown; the rest can be switched on/off. */
interface Column { key: string; label: string; camera?: keyof QuickCamera }
const COLUMNS: Column[] = [
  { key: 'dur', label: 'Duration' }, { key: 'res', label: 'Resolution' }, { key: 'fps', label: 'FPS' },
  { key: 'camera', label: 'Camera', camera: 'camera' }, { key: 'iso', label: 'ISO', camera: 'iso' }, { key: 'shutter', label: 'Shutter', camera: 'shutter' },
  { key: 'aperture', label: 'Aperture', camera: 'aperture' }, { key: 'kelvin', label: 'Kelvin', camera: 'kelvin' }, { key: 'lens', label: 'Lens', camera: 'lens' },
  { key: 'focal', label: 'Focal length', camera: 'focal' }, { key: 'wb', label: 'White balance', camera: 'whiteBalance' },
  { key: 'profile', label: 'Picture profile', camera: 'profile' }, { key: 'bitrate', label: 'Bitrate', camera: 'bitrate' }, { key: 'codec', label: 'Codec', camera: 'codec' },
  { key: 'size', label: 'Size' }, { key: 'date', label: 'Date modified' }, { key: 'rating', label: 'Rating' }, { key: 'label', label: 'Label' },
  { key: 'cull', label: 'Culling' }, { key: 'type', label: 'Type' },
];
/** Shown columns, kept for the session (decides whether views are remembered). */
const shownColumns = new Set(['type', 'dur', 'res', 'fps', 'size', 'date', 'rating', 'label', 'cull', 'camera', 'iso', 'shutter', 'aperture', 'kelvin', 'lens']);
/** Size slider 1–5 → Grid lock tile width and Thumbnail row height. */
const GRID_W = [120, 148, 176, 220, 280];
const THUMB_H = [110, 138, 168, 210, 260];

export interface GalleryEvents {
  onClick(path: string, e: MouseEvent): void;
  /** Files to drag out when `path` is dragged: the whole selection if it is selected, otherwise just it. */
  dragPaths(path: string): string[];
  onOpen(path: string): void;
  isSelected(path: string): boolean;
  onMenu(path: string, e: MouseEvent): void;
  /** Ctrl + mouse wheel: tiles one size bigger (+1) or smaller (−1). */
  resize?(step: 1 | -1): void;
  /** A click on empty space, not on a file, a header or a button: the selection is cleared, as in Explorer. */
  onBlank?(e: MouseEvent): void;
}

export class Gallery {
  readonly el = h('div');
  private items: FileEntry[] = [];
  private byPath = new Map<string, FileEntry>();
  private view: ViewMode = 'grid';
  private thumbH = THUMB_H[2];
  private sizeLevel = 3;
  private shown = 0;
  private rows = new Map<string, HTMLElement>();
  private onScreen = new Set<string>();
  private visObserver: IntersectionObserver;
  private moreObserver: IntersectionObserver;
  private sentinel = h('div', { class: 'more-sentinel' });
  private container: HTMLElement = h('div');

  constructor(private readonly scroller: HTMLElement, private readonly ev: GalleryEvents) {
    screens.add(this.onScreen);
    this.visObserver = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const path = (e.target as HTMLElement).dataset.path!;
        if (e.isIntersecting) {
          this.onScreen.add(path);
          const f = this.byPath.get(path);
          if (f) requestInfo(f, (info) => this.applyInfo(path, info));
          if (f?.kind === 'audio') requestPeaks(f, () => this.wave(path));
          if (f && this.view === 'details' && (f.kind === 'video' || f.kind === 'image') && COLUMNS.some((c) => c.camera && shownColumns.has(c.key))) {
            requestQuick(path, (q) => { const row = this.rows.get(path); if (q && row && this.view === 'details') this.applyCamera(row, q); });
          }
        } else {
          this.onScreen.delete(path);
        }
      }
      cancelPending(onAnyScreen);
      cancelPendingPeaks(onAnyScreen);
    }, { root: scroller, rootMargin: '300px' });
    // FFmpeg found after the tiles were drawn (or installed now): sound files on screen get their waveforms.
    onFfmpegChange(() => { for (const p of this.onScreen) { const f = this.byPath.get(p); if (f?.kind === 'audio') { this.wave(p); requestPeaks(f, () => this.wave(p)); } } });
    // Empty space clicked: nothing selected any more.
    scroller.addEventListener('click', (e) => {
      const t = e.target as Element | null;
      if (e.button !== 0 || !t || t.closest('[data-path], thead, button, input, select, textarea, a, label')) return;
      this.ev.onBlank?.(e);
    });
    // Ctrl + mouse wheel (as in Explorer): bigger or smaller tiles.
    scroller.addEventListener('wheel', (e) => {
      if (!e.ctrlKey || !e.deltaY || this.view === 'details' || this.view === 'list') return;
      e.preventDefault();
      this.ev.resize?.(e.deltaY < 0 ? 1 : -1);
    }, { passive: false });
    this.moreObserver = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) this.renderMore();
    }, { root: scroller, rootMargin: '600px' });
  }

  /** `keepShown` draws at least as many tiles as before, so the scroll position holds. */
  render(items: FileEntry[], view: ViewMode, size: number, keepShown = false): void {
    const before = keepShown ? this.shown : 0;
    this.items = items;
    this.byPath = new Map(items.map((f) => [f.path, f]));
    this.view = view;
    this.thumbH = THUMB_H[size - 1];
    this.sizeLevel = size;
    this.shown = 0;
    stopPreview();
    this.rows.clear();
    this.onScreen.clear();
    this.visObserver.disconnect();
    this.moreObserver.disconnect();
    const style = { '--tile-w': GRID_W[size - 1] + 'px', '--thumb-h': THUMB_H[size - 1] + 'px' };
    if (view === 'details') {
      const body = h('tbody');
      this.container = body;
      const cols = COLUMNS.filter((c) => shownColumns.has(c.key));
      const chooser = h('button', { class: 'cols-btn', title: 'Choose columns', 'aria-label': 'Choose columns', onClick: (e: MouseEvent) => this.columnMenu(e) }, icon('sliders', 13));
      const head = h('tr', null, h('th', { scope: 'col' }, 'Name'), cols.map((c) => h('th', { scope: 'col' }, c.label)), h('th', { scope: 'col', class: 'cols-th' }, chooser));
      head.addEventListener('contextmenu', (e) => this.columnMenu(e));
      fill(this.el, h('div', { class: 'view-details' }, h('table', null, h('thead', null, head), body)), this.sentinel);
    } else {
      this.container = h('div', {
        class: view === 'grid' ? 'view-grid' : view === 'thumb' ? 'view-thumb' : 'view-list', style, role: 'listbox',
        'aria-label': 'Files', 'aria-multiselectable': 'true',
      });
      fill(this.el, this.container, this.sentinel);
    }
    do this.renderMore(); while (this.shown < Math.min(before, items.length));
    this.moreObserver.observe(this.sentinel);
  }

  private renderMore(): void {
    if (this.shown >= this.items.length) return;
    const next = this.items.slice(this.shown, this.shown + CHUNK);
    this.shown += next.length;
    for (const f of next) {
      const el = this.view === 'details' ? this.detailRow(f) : this.view === 'list' ? this.listRow(f) : this.tile(f);
      el.dataset.path = f.path;
      this.rows.set(f.path, el);
      if (f.kind === 'audio') this.wave(f.path);
      this.container.appendChild(el);
      this.visObserver.observe(el);
    }
  }

  /** Audio tile waveforms: the waveform, its loading line, or the music note, in the tile or row picture. */
  private wave(path: string): void {
    const el = this.rows.get(path), f = this.byPath.get(path);
    const box = el?.querySelector<HTMLElement>('.tile-media .ph, .list-row .ic, .mini');
    if (f && box) showWave(box, f, this.view === 'list' || this.view === 'details');
  }

  /** Re-marks selected items without rebuilding the gallery. */
  updateSelection(): void {
    for (const [path, el] of this.rows) el.setAttribute('aria-selected', String(this.ev.isSelected(path)));
  }

  /** Brings an item into view (after keyboard moves), loading more tiles if needed. */
  reveal(path: string): void {
    const idx = this.items.findIndex((f) => f.path === path);
    while (idx >= this.shown && this.shown < this.items.length) this.renderMore();
    const el = this.rows.get(path);
    el?.scrollIntoView({ block: 'nearest' });
    (el?.matches('button') ? el : el?.querySelector('button'))?.focus({ preventScroll: true });
  }

  /** A file's tile or row, drawing more tiles first if it is further down (the keyboard's menu key). */
  elementFor(path: string): HTMLElement | undefined {
    const idx = this.items.findIndex((f) => f.path === path);
    while (idx >= this.shown && this.shown < this.items.length) this.renderMore();
    return this.rows.get(path);
  }

  /** How many files one screen holds (Page Up / Page Down): rows that fit × tiles per row. */
  pageCount(): number {
    const first = [...this.rows.values()][0];
    const rowH = Math.max(1, first?.getBoundingClientRect().height ?? 1);
    return Math.max(1, Math.floor(this.scroller.clientHeight / rowH)) * this.columns();
  }

  /** The file Ctrl+arrows moved to: a ring, apart from the selection. */
  markFocus(path: string | null): void {
    for (const [p, el] of this.rows) el.classList.toggle('kb-focus', p === path);
  }

  /** Number of tiles per row in the current view (for up/down arrow keys). */
  columns(): number {
    const els = [...this.rows.values()];
    if (this.view === 'details' || els.length < 2) return 1;
    const top = els[0].offsetTop;
    let n = 0;
    while (n < els.length && els[n].offsetTop === top) n++;
    return Math.max(1, n);
  }

  private wire(el: HTMLElement, f: FileEntry): void {
    el.addEventListener('click', (e) => this.ev.onClick(f.path, e));
    el.addEventListener('dblclick', () => this.ev.onOpen(f.path));
    el.addEventListener('contextmenu', (e) => this.ev.onMenu(f.path, e));
    // Drag a tile or row out of the app — into another program or a folder.
    el.draggable = true;
    el.addEventListener('dragstart', (e) => {
      e.preventDefault();
      const paths = this.ev.dragPaths(f.path);
      api.startDrag(paths, dragPicture(el, paths.length));
    });
    el.setAttribute('aria-selected', String(this.ev.isSelected(f.path)));
  }

  private tile(f: FileEntry): HTMLElement {
    const m = library.get(f.path);
    const label = labelOf(m.label);
    const info = cachedInfo(f.path);
    const plain = f.kind === 'folder' || f.kind === 'other';
    const media = h('span', { class: 'tile-media' + (plain ? ' plain' : '') },
      h('span', { class: 'ph' }, kindIcon(f.kind, plain ? Math.round((this.view === 'thumb' ? this.thumbH : this.thumbH * 0.62) * (f.kind === 'folder' ? 0.85 : 0.5)) : this.view === 'thumb' ? 30 : 26),
        f.kind === 'other' && f.ext ? h('span', { class: 'ext' }, f.ext.toUpperCase()) : null),
      h('span', { class: 'tl' }, f.kind === 'video' ? cullBadge(f.path) : null, f.kind === 'video' ? issueIcons(f.path) : null),
      m.fav ? h('span', { class: 'tr' }, icon('heartFill', 15)) : null,
      label ? h('span', { class: 'dot bl', style: { background: label.color } }) : null,
      h('span', { class: 'br mono hidden' }));
    const cs = f.kind === 'video' ? cullOf(f.path) : null;
    const el = h('button', {
      class: 'tile', role: 'option',
      'aria-label': `${f.name}${m.stars ? `, ${m.stars} stars` : ''}${m.fav ? ', favourite' : ''}${label ? ', ' + label.name : ''}${cs ? (cs === 'keep' ? ', kept' : ', rejected') : ''}`,
    },
    media,
    h('span', { class: 'tile-name ell' }, f.name),
    f.kind === 'folder'
      ? h('span', { class: 'tile-meta' }, h('span', { class: 'muted' }, 'Folder'))
      : h('span', { class: 'tile-meta' },
        h('span', { class: 'stars' }, '★'.repeat(m.stars))));
    if (this.view === 'thumb') el.style.width = (plain ? Math.round(this.thumbH * 0.9) + 14 : this.thumbWidth(info)) + 'px';
    this.wire(el, f);
    wireHoverPreview(el, f);
    if (info) this.applyInfo(f.path, info, el);
    return el;
  }

  private thumbWidth(info?: MediaInfo): number {
    const aspect = Math.min(2.4, Math.max(0.45, info?.aspect ?? 16 / 9));
    return Math.round(this.thumbH * aspect) + 14;
  }

  private listRow(f: FileEntry): HTMLElement {
    const el = h('button', { class: 'list-row', role: 'option', title: f.path },
      h('span', { class: 'ic' }, kindIcon(f.kind, 16)),
      h('span', { class: 'ell', style: { flex: '1' } }, f.name),
      f.kind === 'video' ? cullBadge(f.path) : null,
      f.kind === 'video' ? issueIcons(f.path) : null);
    this.wire(el, f);
    return el;
  }

  private detailRow(f: FileEntry): HTMLElement {
    const m = library.get(f.path);
    const label = labelOf(m.label);
    const cell = (c: Column): HTMLElement => {
      switch (c.key) {
        case 'type': return h('td', null, f.kind === 'folder' ? 'Folder' : f.kind === 'other' ? (f.ext ? f.ext.toUpperCase() + ' file' : 'File') : f.ext.toUpperCase() + ' ' + f.kind);
        case 'dur': case 'res': case 'fps': return h('td', { class: 'mono', 'data-col': c.key }, '—');
        case 'size': return h('td', null, f.kind === 'folder' ? '' : bytes(f.size));
        case 'date': return h('td', null, date(f.modified));
        case 'rating': return h('td', { class: 'stars' }, '★'.repeat(m.stars));
        case 'label': return h('td', null, label ? h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
          h('span', { class: 'dot', style: { background: label.color, width: '9px', height: '9px' } }), label.name) : '');
        case 'cull': return h('td', null, f.kind === 'video' ? cullBadge(f.path, true) : '');
        default: return h('td', { class: c.key === 'lens' || c.key === 'camera' ? 'ell cam-cell' : 'mono', 'data-cam': c.key }, '');
      }
    };
    const el = h('tr', null,
      h('td', null, h('button', { class: 'namecell', style: { background: 'none', border: '0', padding: '2px 0' } },
        h('span', { class: 'mini' }, f.kind === 'folder' || f.kind === 'other' ? kindIcon(f.kind, 18) : null), h('span', null, f.name))),
      COLUMNS.filter((c) => shownColumns.has(c.key)).map(cell),
      h('td'));
    this.wire(el, f);
    const info = cachedInfo(f.path);
    if (info) this.applyInfo(f.path, info, el);
    const q = cachedQuick(f.path);
    if (q) this.applyCamera(el, q);
    return el;
  }

  /** Fills the camera columns of a Details row. */
  private applyCamera(el: HTMLElement, q: QuickCamera): void {
    for (const c of COLUMNS) {
      if (!c.camera) continue;
      const td = el.querySelector(`[data-cam="${c.key}"]`);
      if (td) { td.textContent = q[c.camera] ?? ''; (td as HTMLElement).title = q[c.camera] ?? ''; }
    }
  }

  private columnMenu(e: MouseEvent): void {
    e.preventDefault();
    e.stopPropagation();
    showContextMenu(e, COLUMNS.map((c) => ({
      label: `${shownColumns.has(c.key) ? '✓ ' : '    '}${c.label}`,
      run: () => {
        if (shownColumns.has(c.key)) shownColumns.delete(c.key); else shownColumns.add(c.key);
        this.render(this.items, this.view, this.sizeLevel, true);
      },
    })));
  }

  private applyInfo(path: string, info: MediaInfo, el = this.rows.get(path)): void {
    if (!el) return;
    if (this.view === 'details') {
      const set = (col: string, v: string) => { const c = el.querySelector(`[data-col="${col}"]`); if (c) c.textContent = v; };
      if (info.durationSec) set('dur', shortDuration(info.durationSec));
      if (info.width && info.height) set('res', `${info.width}×${info.height}`);
      if (info.fps) set('fps', String(info.fps));
      const mini = el.querySelector('.mini');
      if (mini && info.thumb && !mini.firstChild) mini.appendChild(h('img', { src: info.thumb, alt: '' }));
      return;
    }
    if (this.view === 'list') return;
    const media = el.querySelector('.tile-media');
    if (!media) return;
    if (info.thumb && !media.querySelector('img')) {
      media.querySelector('.ph')?.replaceWith(h('img', { src: info.thumb, alt: '', draggable: 'false' }));
    }
    const dur = media.querySelector('.br') as HTMLElement | null;
    if (dur && info.durationSec) {
      dur.textContent = shortDuration(info.durationSec);
      dur.classList.remove('hidden');
    }
    if (this.view === 'thumb') el.style.width = this.thumbWidth(info) + 'px';
  }
}

/** A small picture shown under the mouse while dragging: the tile's thumbnail, with the number of files. */
function dragPicture(el: HTMLElement, count: number): string {
  const c = document.createElement('canvas');
  c.width = 112;
  c.height = 72;
  const ctx = c.getContext('2d');
  if (!ctx) return '';
  ctx.fillStyle = '#22262B';
  ctx.fillRect(0, 0, c.width, c.height);
  const img = el.querySelector('img');
  if (img && img.complete && img.naturalWidth) {
    const k = Math.max(c.width / img.naturalWidth, c.height / img.naturalHeight);
    const w = img.naturalWidth * k, hh = img.naturalHeight * k;
    try { ctx.drawImage(img, (c.width - w) / 2, (c.height - hh) / 2, w, hh); } catch { /* picture not drawable: keep the plain box */ }
  }
  if (count > 1) {
    ctx.fillStyle = '#45E397';
    ctx.beginPath();
    ctx.arc(c.width - 16, 16, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0A1F15';
    ctx.font = 'bold 13px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(count > 99 ? '99+' : String(count), c.width - 16, 16.5);
  }
  return c.toDataURL('image/png');
}

/** Culling: a green tick for kept, a red cross for rejected; nothing when unchecked. */
/** The problems the check found that count: one small icon each; pointing at it says where. */
const ISSUE_GLYPH: Record<CullIssueKind, IconName> = { blur: 'issueBlur', shaky: 'issueShaky', dark: 'issueDark', bright: 'issueBright', black: 'issueBlack', frozen: 'issueFrozen' };
function issueIcons(path: string): HTMLElement | null {
  const list = clipIssues(cullFor(path));
  if (!list.length) return null;
  const at = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  return h('span', { class: 'cull-issues' }, list.map((i) => h('span', {
    class: `cull-issue ${i.kind}`,
    title: `${issueName(i.kind)}: ${i.spans.slice(0, 4).map((x) => `${at(x.from)}–${at(x.to)}`).join(', ')}${i.spans.length > 4 ? ` and ${i.spans.length - 4} more` : ''}`,
  }, icon(ISSUE_GLYPH[i.kind], 11, { stroke: 2.2 }))));
}

function cullBadge(path: string, withText = false): HTMLElement | null {
  const st = cullOf(path);
  if (!st) return null;
  return h('span', { class: `cull-badge ${st}`, title: st === 'keep' ? 'Kept' : 'Rejected' },
    icon(st === 'keep' ? 'check' : 'x', 12, { stroke: 3 }), withText ? (st === 'keep' ? 'Kept' : 'Rejected') : null);
}
