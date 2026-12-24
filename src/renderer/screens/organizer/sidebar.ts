// The two left panels (compact layout brief §5):
//   Folders  — Find folder, then laid out like the system file browser: Home, Quick access (pins), This PC
//   Library  — Favourites, Has notes, Labels, Tags, Smart collections
import type { FolderEntry, Place } from '../../../shared/types.js';
import { api } from '../../api.js';
import { showContextMenu } from '../../components/context-menu.js';
import { toast } from '../../components/modal.js';
import { h, fill } from '../../lib/dom.js';
import { folderIcon, icon, type IconName } from '../../icons/icons.js';
import { LABELS, library } from '../../lib/library.js';
import { pathParts, samePath, type Source } from './state.js';

interface Node { children?: FolderEntry[]; expanded: boolean; loading?: boolean }

const PC = '::this-pc';
/** Our own icons and colours for the well-known folders (matched by name). */
const KNOWN: Record<string, [IconName, string]> = {
  desktop: ['monitor', '#4C9EFF'], documents: ['document', '#A3A9B1'], pictures: ['image', '#3FB6A8'],
  music: ['audio', '#F38BA8'], videos: ['video', '#A371F7'], movies: ['video', '#A371F7'], downloads: ['download', '#3FB950'],
};
const FOLDER_COLOR = '#E3B341';
const REFRESH_MS = 30000;
const IS_MAC = navigator.userAgent.includes('Mac');

export class Sidebar {
  /** Contents of the Folders and Library panels (kept so scroll positions survive). */
  readonly foldersEl = h('div', { class: 'sidebar' });
  readonly libraryEl = h('div', { class: 'sidebar' });
  private findText = '';
  private findInput = h('input', {
    type: 'search', placeholder: 'Find folder', 'aria-label': 'Find folder',
    onInput: (e: Event) => { this.findText = (e.target as HTMLInputElement).value.trim().toLowerCase(); this.renderFolders(); },
  });
  private treeBox = h('div');
  private places: Place[] = [];
  private nodes = new Map<string, Node>([[PC, { expanded: true }]]);
  private source: Source | null = null;
  private lastRefresh = 0;

  constructor(private readonly onPick: (s: Source) => void) {
    // Quick access changes when folders are pinned in the system file browser: re-read on return.
    window.addEventListener('focus', () => { if (Date.now() - this.lastRefresh > REFRESH_MS) void this.refreshPlaces(); });
  }

  async init(): Promise<Place[]> {
    await this.refreshPlaces();
    return this.places;
  }

  private async refreshPlaces(): Promise<void> {
    this.lastRefresh = Date.now();
    this.places = await api.listPlaces();
    this.render();
  }

  /** The Home folder (where to go when there is no folder to return to). */
  homePath(): string | undefined {
    return this.places.find((p) => p.kind === 'home')?.path;
  }

  /** Explorer-style name for a drive root ("BackUP 2 (E:)"), if `path` is one. */
  driveName(path: string): string | undefined {
    return this.places.find((p) => (p.kind === 'drive' || p.kind === 'network') && samePath(p.path, path))?.name;
  }

  /** Opens This PC and scrolls the drives into view. */
  showThisPc(): void {
    this.node(PC).expanded = true;
    this.render();
    this.foldersEl.querySelector('[data-pc]')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  setSource(s: Source): void {
    this.source = s;
    if (s.kind === 'folder') void this.expandTo(s.path);
    this.render();
  }

  /** Opens the drive tree down to `path`, unless it is a Home / Quick access folder (as Explorer does). */
  private async expandTo(path: string): Promise<void> {
    if (this.places.some((p) => (p.kind === 'home' || p.kind === 'quick') && samePath(p.path, path))) return;
    this.node(PC).expanded = true;
    for (const part of pathParts(path).slice(0, -1)) {
      const n = this.node(part.path);
      if (!n.children) await this.load(part.path);
      n.expanded = true;
    }
    this.render();
  }

  private node(key: string): Node {
    let n = this.nodes.get(key);
    if (!n) { n = { expanded: false }; this.nodes.set(key, n); }
    return n;
  }

  private async load(path: string): Promise<void> {
    const n = this.node(path);
    n.loading = true;
    const listing = await api.listDir(path);
    n.children = listing.folders;
    n.loading = false;
  }

  private async toggle(path: string): Promise<void> {
    const n = this.node(path);
    n.expanded = !n.expanded;
    if (n.expanded && !n.children && path !== PC) { this.render(); await this.load(path); }
    this.render();
  }

  private isCurrent(s: Source): boolean {
    const c = this.source;
    if (!c || c.kind !== s.kind) return false;
    if (c.kind === 'folder' && s.kind === 'folder') return samePath(c.path, s.path);
    if (c.kind === 'label' && s.kind === 'label') return c.id === s.id;
    if (c.kind === 'tag' && s.kind === 'tag') return c.tag === s.tag;
    return true;
  }

  private folderMenu(e: MouseEvent, path: string): void {
    showContextMenu(e, [
      { label: 'Open', run: () => this.onPick({ kind: 'folder', path }) },
      { label: 'Copy path', run: () => void api.copyText(path).then(() => toast(`Copied: ${path}`)) },
      { label: IS_MAC ? 'Show in Finder' : 'Show in File Explorer', run: () => void api.showInFolder(path) },
    ]);
  }

  private twisty(key: string, name: string): HTMLElement {
    const n = this.node(key);
    return h('span', {
      class: 'twisty', role: 'button', 'aria-label': (n.expanded ? 'Collapse ' : 'Expand ') + name,
      onClick: (e: MouseEvent) => { e.stopPropagation(); void this.toggle(key); },
    }, icon(n.expanded ? 'chevDown' : 'chevRight', 12, { stroke: 2 }));
  }

  /** Home and Quick access rows: no tree, a pin for pinned folders. */
  private placeRow(p: Place): HTMLElement {
    const [glyph, color]: [IconName, string] = p.kind === 'home' ? ['home', '#45E397'] : KNOWN[p.name.toLowerCase()] ?? ['folder', FOLDER_COLOR];
    return h('button', {
      class: 'side-item', 'aria-current': this.isCurrent({ kind: 'folder', path: p.path }) ? 'true' : undefined,
      title: p.path, onClick: () => this.onPick({ kind: 'folder', path: p.path }),
      onContextmenu: (e: MouseEvent) => this.folderMenu(e, p.path),
    },
    h('span', { class: 'twisty' }),
    glyph === 'folder' ? folderIcon(16) : icon(glyph, 15, { color }),
    h('span', { class: 'name ell' }, p.name),
    p.pinned ? h('span', { class: 'pin', title: 'Pinned to Quick access' }, icon('pin', 13)) : null);
  }

  /** A folder in the This PC tree, with its open subfolders below it. */
  private treeRow(name: string, path: string, depth: number, kind: 'folder' | 'drive' | 'network'): HTMLElement[] {
    const n = this.node(path);
    const glyph: IconName = kind === 'folder' ? 'folder' : kind === 'network' ? 'network' : 'drive';
    const color = kind === 'folder' ? FOLDER_COLOR : kind === 'network' ? '#3FB950' : '#A3A9B1';
    const row = h('button', {
      class: 'side-item', style: { '--depth': String(depth) },
      'aria-current': this.isCurrent({ kind: 'folder', path }) ? 'true' : undefined,
      title: path, onClick: () => this.onPick({ kind: 'folder', path }),
      onDblclick: () => void this.toggle(path),
      onContextmenu: (e: MouseEvent) => this.folderMenu(e, path),
    }, this.twisty(path, name), kind === 'folder' ? folderIcon(16) : icon(glyph, 15, { color }), h('span', { class: 'name ell' }, name));
    const out: HTMLElement[] = [row];
    if (n.expanded) {
      if (n.loading) out.push(h('div', { class: 'side-empty', style: { paddingLeft: `${30 + (depth + 1) * 14}px` } }, 'Loading…'));
      for (const c of n.children ?? []) out.push(...this.treeRow(c.name, c.path, depth + 1, 'folder'));
    }
    return out;
  }

  private foldersPart(): HTMLElement[] {
    const home = this.places.filter((p) => p.kind === 'home');
    const quick = this.places.filter((p) => p.kind === 'quick');
    const drives = this.places.filter((p) => p.kind === 'drive' || p.kind === 'network');
    const pc = this.node(PC);
    const out: HTMLElement[] = [
      ...home.map((p) => this.placeRow(p)),
      h('hr', { class: 'side-sep' }),
      ...quick.map((p) => this.placeRow(p)),
      h('hr', { class: 'side-sep' }),
      h('button', { class: 'side-item', 'data-pc': '', onClick: () => void this.toggle(PC) },
        this.twisty(PC, 'This PC'), icon('monitor', 15, { color: '#4C9EFF' }), h('span', { class: 'name' }, IS_MAC ? 'Computer' : 'This PC')),
    ];
    if (pc.expanded) for (const d of drives) out.push(...this.treeRow(d.name, d.path, 1, d.kind === 'network' ? 'network' : 'drive'));
    if (!this.places.length) out.unshift(h('div', { class: 'side-empty' }, 'Reading folders…'));
    return out;
  }

  private libRow(s: Source, label: string, glyph: HTMLElement | SVGElement, count?: number): HTMLElement {
    const current = this.isCurrent(s);
    return h('button', {
      class: 'side-item', 'aria-current': current ? 'true' : undefined, onClick: () => this.onPick(s),
      title: current ? 'Click again to go back to your folder' : `Show all files with ${label}`,
    }, glyph, h('span', { class: 'name ell' }, label), count !== undefined ? h('span', { class: 'count' }, count) : null);
  }

  render(): void {
    this.renderFolders();
    this.renderLibrary();
  }

  /** Folders panel. With text in Find folder: matching folders among the ones opened so far. */
  private renderFolders(): void {
    let list: HTMLElement[];
    if (this.findText) {
      const seen = new Map<string, string>();
      for (const p of this.places) if (p.name.toLowerCase().includes(this.findText)) seen.set(p.path, p.name);
      for (const n of this.nodes.values()) for (const c of n.children ?? []) if (c.name.toLowerCase().includes(this.findText)) seen.set(c.path, c.name);
      list = [...seen].slice(0, 200).map(([path, name]) => h('button', {
        class: 'side-item', 'aria-current': this.isCurrent({ kind: 'folder', path }) ? 'true' : undefined, title: path,
        onClick: () => this.onPick({ kind: 'folder', path }),
      }, h('span', { class: 'twisty' }), folderIcon(16), h('span', { class: 'name' }, h('span', { class: 'ell', style: { display: 'block' } }, name),
        h('span', { class: 'prj-status ell', style: { display: 'block' } }, path))));
      if (!list.length) list = [h('div', { class: 'side-empty' }, 'No matching folder')];
    } else {
      list = this.foldersPart();
    }
    fill(this.treeBox, list);
    if (!this.foldersEl.firstChild) {
      fill(this.foldersEl, h('label', { class: 'find-folder' }, icon('search', 13), this.findInput), this.treeBox);
    }
  }

  private renderLibrary(): void {
    const tags = library.allTags();
    fill(this.libraryEl,
      this.libRow({ kind: 'favourites' }, 'Favourites', icon('heart', 14), library.count((m) => m.fav)),
      this.libRow({ kind: 'notes' }, 'Has notes', icon('notes', 14), library.count((m) => m.notes.length > 0)),

      h('div', { class: 'section-label' }, 'Labels'),
      LABELS.map((l) => this.libRow({ kind: 'label', id: l.id }, l.name,
        h('span', { class: 'dot', style: { background: l.color } }), library.count((m) => m.label === l.id))),

      h('div', { class: 'section-label' }, 'Tags'),
      tags.length
        ? h('div', { class: 'tagcloud' }, tags.map((t) => h('button', {
          class: 'chip sm', 'aria-pressed': this.isCurrent({ kind: 'tag', tag: t }) ? 'true' : 'false',
          title: this.isCurrent({ kind: 'tag', tag: t }) ? 'Click again to go back to your folder' : `Show all files tagged #${t}`,
          onClick: () => this.onPick({ kind: 'tag', tag: t }),
        }, '#' + t)))
        : h('div', { class: 'side-empty' }, 'No tags yet'));
  }
}
