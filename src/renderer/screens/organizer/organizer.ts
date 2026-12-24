// Organizer — the main screen, compact icon-rails layout (COMPACT_LAYOUT_SPEC.md):
// top bar · left rail · left panel · centre (toolbar, chips row, gallery, status bar) · right panel · right rail.
import { plainError } from '../../../core/media/plain-error.js';
import { hoverSound, onHoverSound, setHoverSound } from '../../lib/hover-sound.js';
import type { CullState } from '../../../shared/types.js';
import { markClips, undoCull } from '../../lib/cull-undo.js';
import { cullSection } from './right-panels/cull-filter.js';
import type { DirListing, FileEntry } from '../../../shared/types.js';
import { api } from '../../api.js';
import { menubar, type MenuEntry } from '../../components/menubar.js';
import { showContextMenu } from '../../components/context-menu.js';
import { confirmDialog, toast } from '../../components/modal.js';
import { recentProjects, refreshRecent } from '../../lib/recent-projects.js';
import { h, fill, isTyping } from '../../lib/dom.js';
import { activeExports, onExportsChange, queueSummary } from '../../lib/export-queue.js';
import { ffmpeg, onFfmpegChange } from '../../lib/ffmpeg-state.js';
import { plural } from '../../lib/format.js';
import { icon } from '../../icons/icons.js';
import { labelOf, library } from '../../lib/library.js';
import { cachedInfo, forgetInfo, onInfoChange } from '../../lib/media-info.js';
import { openAbout } from '../settings/about.js';
import { APP_NAME, COPYRIGHT, PRODUCT_BY } from '../../../shared/brand.js';
import { openFfmpegSetup } from '../settings/ffmpeg-setup.js';
import { openPlaybackSetup } from '../settings/playback-setup.js';
import { openTurnCopies } from './turn-copies.js';
import { quickExport } from './quick-export.js';
import { openSplitParts } from '../split-parts.js';
import { openSettings } from '../settings/settings.js';
import { openEnvTest } from '../settings/env-test.js';
import { openVersion } from '../settings/version.js';
import { openShortcuts } from '../../components/shortcuts-dialog.js';
import { keysOf, shortcut, withKey } from '../../lib/shortcuts.js';
import { Gallery } from './gallery.js';
import { InfoPanel } from './info-panel.js';
import { Sidebar } from './sidebar.js';
import { DEFAULT_LAYOUT, loadLayout, saveLayout, type LayoutState, type LeftPanel, type RightPanel, type ToolScreen } from './layout/panel-state.js';
import { leftRail, rightRail, type LeftRailItem } from './layout/rails.js';
import { SidePanel } from './layout/side-panel.js';
import { Dashboard } from './right-panels/dashboard.js';
import { queueKey, queueView } from './queue-view.js';
import { filtersPanel } from './right-panels/filters-panel.js';
import { sortPanel } from './right-panels/sort-panel.js';
import { filterChips, type ChipContext } from './right-panels/filter-chips.js';
import { cullFor, cullScan, onCullChange } from '../../lib/cull-state.js';
import { keptRanges } from '../../../core/cull/parts.js';
import {
  isMediaOnlyKind, NO_FILTERS, parentPath, pathParts, sameSource, samePath, sortLabel, VIEWS, visibleFiles,
  type Filters, type Source, type TypeTab, type ViewMode,
} from './state.js';

const DEEP_LIMIT = 5000;
/** The keys of the views, in the order of VIEWS (Ctrl+1 … Ctrl+4). */
const VIEW_KEYS = ['organizer.viewGrid', 'organizer.viewThumb', 'organizer.viewDetails', 'organizer.viewList'];
/** The panel keys (compact layout §9, C8). */
const LEFT_KEYS: Record<string, LeftPanel> = { 'organizer.folders': 'folders', 'organizer.library': 'library' };
const RIGHT_KEYS: Record<string, RightPanel> = {
  'organizer.metadata': 'meta', 'organizer.dashboard': 'dash', 'organizer.filters': 'filters',
  'organizer.sort': 'sort', 'organizer.notes': 'notes',
};

export interface OrganizerHost {
  /** Opens Multicam View, adding these files as cameras (if any). */
  openMulticam(paths: string[]): void;
  /** Opens the Video tool (Cut, Reframe) for a file; `reel` goes straight into Reel edit. */
  /** `screen`: the Reframe screen instead of the Reel editor. */
  openVideoTool(path: string, size: number, screen?: 'reel' | 'advanced', project?: string[]): void;
  /** Opens the Audio tool (frequency view) for a file. */
  openAudioTool(path: string, size: number): void;
  /** Media Edit projects: New project, or Open project (a path, or asks for one), in Video edit. */
  project(action: 'new' | 'open', path?: string): void;
  /** Culling: opens the Video tool with these kept parts as Cut parts. */
  sendToTrim(path: string, size: number, ranges: Array<{ from: number; to: number }>): void;
}

export class Organizer {
  readonly el = h('div', { class: 'screen' });
  active = true;

  private source: Source | null = null;
  private history: Source[] = [];
  private histIdx = -1;
  private listing: DirListing | null = null;
  private loading = false;
  private includeSub = false;
  /** Open panels, pins, view, tile size and sort — remembered between launches. */
  private layout: LayoutState = { ...DEFAULT_LAYOUT };
  private toolScreen: ToolScreen | null = null;
  /** Export page: the videos and sounds it was opened with, and its form (kept while the queue redraws). */
  private exportFiles: FileEntry[] = [];
  private tab: TypeTab = 'all';
  private filters: Filters = { ...NO_FILTERS };
  private search = '';
  private visible: FileEntry[] = [];
  private selection = new Set<string>();
  private anchor: string | null = null;
  private focusPath: string | null = null;

  private sidebar = new Sidebar((s) => this.go(s));
  private content = h('div', { class: 'content' });
  private chips = h('div', { class: 'chips-row' });
  private leftRailBox = h('div', { class: 'rail-box' });
  private rightRailBox = h('div', { class: 'rail-box' });
  private leftPanel = new SidePanel('left', () => this.setLayout({ leftPin: !this.layout.leftPin }), () => this.setLayout({ left: null }));
  private rightPanel = new SidePanel('right', () => this.setLayout({ rightPin: !this.layout.rightPin }),
    () => this.setLayout({ right: null }));
  private dashboard = new Dashboard();
  private centre = h('main', { class: 'centre' });
  private toolBox = h('div', { class: 'tool-screen hidden' });
  private gallery = new Gallery(this.content, {
    // Empty space clicked: the selection cleared; Ctrl or Shift keeps it, as in Explorer.
    onBlank: (e) => { if (e.ctrlKey || e.metaKey || e.shiftKey || !this.selection.size) return; this.selection.clear(); this.anchor = null; this.selectionChanged(); },
    onClick: (p, e) => this.clickItem(p, e),
    dragPaths: (p) => (this.selection.has(p) ? this.visible.filter((f) => this.selection.has(f.path)).map((f) => f.path) : [p]),
    onOpen: (p) => this.openItem(p),
    isSelected: (p) => this.selection.has(p),
    onMenu: (p, e) => void this.fileMenu(p, e),
    resize: (step) => {
      const size = Math.max(1, Math.min(5, this.layout.size + step));
      if (size === this.layout.size) return;
      this.setLayout({ size });
      this.renderToolbar();
      this.gallery.render(this.visible, this.layout.view, size, true);
    },
  });
  private emptyBox = h('div');
  private info = new InfoPanel({
    onOpen: (p) => this.openItem(p),
    onShowInFolder: (p) => void api.showInFolder(p),
    onCopyPath: (p) => this.copyPath(p),
  });
  private toolbar = h('div', { class: 'toolbar' });
  /** Culling: checks the selected videos; enabled while any video is selected. */
  private checkBtn = h('button', {
    class: 'btn sm check-clips', title: 'Check selected clips for problems', disabled: true, onClick: () => void this.checkClips(),
  }, icon('cullCheck', 14), h('span', { class: 'lbl' }, 'Check clips'));
  /** Culling: Hide rejected — rejected videos are only hidden from view, never deleted. */
  private hideRejBtn = h('button', {
    class: 'btn sm hide-rejected', 'aria-pressed': 'false', title: 'Hide rejected videos (only hidden; one click shows them again)',
    onClick: () => { this.filters = { ...this.filters, hideRejected: !this.filters.hideRejected }; this.refreshItems(true); this.refreshRightPanel(); },
  }, icon('hideRejected', 14), h('span', { class: 'lbl' }, 'Hide rejected'));
  private status = h('footer', { class: 'statusbar' });
  private searchInput!: HTMLInputElement;
  private address = h('div', { class: 'address' });
  /** Keeps the end of the path in view when panels open or close and the address box changes width. */
  private addressResize = new ResizeObserver(() => this.scrollAddressToEnd());
  private addressEditing = false;
  /** File to select once its folder has loaded (after pasting a file's location). */
  private pendingSelect: string | null = null;
  /** The folder to return to after viewing a Label / Tag / Library list. */
  private lastFolder: string | null = null;

  constructor(private readonly host: OrganizerHost) {
    fill(this.content, this.gallery.el, this.emptyBox);
    fill(this.centre, this.toolbar, this.chips, this.content, this.toolBox, this.status);
    this.el.append(this.topbar(), h('div', { class: 'compact-body' },
      this.leftRailBox, this.leftPanel.el, this.centre, this.rightPanel.el, this.rightRailBox));
    this.renderToolbar();
    this.applyLayout();
    this.wirePanelDismiss();

    library.onChange(() => { this.sidebar.render(); this.refreshItems(false); });
    onInfoChange(() => this.renderStatus());
    // A file the app changed (Rotate and apply): its thumbnail and details are made again.
    api.onFileChanged((path) => { forgetInfo(path); this.refreshItems(false); this.refreshRightPanel(); });
    onFfmpegChange(() => this.renderStatus());
    let lastActive = 0;
    onExportsChange(() => {
      this.renderStatus();
      if (this.toolScreen === 'export') this.renderToolScreen();
      const n = activeExports().length;
      if (n !== lastActive) { lastActive = n; this.applyLayout(); }
    });
    // Culling: a changed mark redraws the tiles; the check's progress only the status bar and toolbar.
    let cullTimer = 0;
    onCullChange((p) => {
      if (p === null) { this.renderStatus(); return; }
      clearTimeout(cullTimer);
      // Filters › Culling's counts follow the marks and the checks.
      cullTimer = window.setTimeout(() => { this.refreshItems(false); if (this.layout.right === 'filters') this.refreshRightPanel(); }, 60);
    });
    document.addEventListener('keydown', (e) => { if (this.active) this.onKey(e); });
  }


  async init(): Promise<void> {
    // Hover sound: the speaker button follows the saved choice and every change.
    onHoverSound(() => this.renderToolbar());
    this.layout = await loadLayout();
    this.applyLayout();
    this.renderToolbar();
    const places = await this.sidebar.init();
    const start = places.find((p) => p.name === 'Videos') ?? places.find((p) => p.kind === 'home') ?? places[0];
    if (start) this.go({ kind: 'folder', path: start.path });
    else this.renderAll();
  }

  // ---------- Navigation ----------

  go(s: Source, fromHistory = false): void {
    // Clicking the Label / Tag / Favourites / Has notes you are already viewing goes back to your folder.
    if (!fromHistory && s.kind !== 'folder' && this.source && sameSource(s, this.source)) {
      this.backToFolder();
      return;
    }
    if (s.kind === 'folder') this.lastFolder = s.path;
    if (!fromHistory) {
      this.history = this.history.slice(0, this.histIdx + 1);
      this.history.push(s);
      this.histIdx = this.history.length - 1;
    }
    this.source = s;
    this.selection.clear();
    this.anchor = null;
    this.sidebar.setSource(s);
    void this.load();
  }

  /** Leaves a Label / Tag / Library view and returns to the folder you were browsing. */
  private backToFolder(): void {
    const path = this.lastFolder ?? this.sidebar.homePath();
    if (path) this.go({ kind: 'folder', path });
  }

  private goHistory(d: number): void {
    const i = this.histIdx + d;
    if (i < 0 || i >= this.history.length) return;
    this.histIdx = i;
    this.go(this.history[i], true);
  }

  private goUp(): void {
    if (this.source?.kind !== 'folder') return;
    const up = parentPath(this.source.path);
    if (up) this.go({ kind: 'folder', path: up });
  }

  private async load(): Promise<void> {
    const s = this.source;
    if (!s) return;
    if (s.kind === 'folder') {
      this.loading = true;
      this.renderAll();
      const listing = this.includeSub ? await api.listDirDeep(s.path, DEEP_LIMIT) : await api.listDir(s.path);
      if (this.source !== s) return;
      this.listing = listing;
      library.remember(listing.files);
      this.loading = false;
    } else {
      this.listing = null;
    }
    this.content.scrollTop = 0;
    this.refreshItems(true);
    this.renderAll();
    const want = this.pendingSelect;
    this.pendingSelect = null;
    const hit = want ? this.visible.find((f) => samePath(f.path, want)) : undefined;
    if (hit) {
      this.selection.add(hit.path);
      this.anchor = this.focusPath = hit.path;
      this.selectionChanged();
      this.gallery.reveal(hit.path);
    }
  }

  // ---------- Address bar (copy / paste a location) ----------

  /** Goes to a typed or pasted location. A file's location opens its folder with the file selected. */
  private async goToTyped(text: string): Promise<boolean> {
    if (!text.trim()) return false;
    const info = await api.pathInfo(text);
    if (!info.exists) {
      toast(`Can't find “${info.path}”.`);
      return false;
    }
    this.pendingSelect = info.isDir ? null : info.path;
    this.go({ kind: 'folder', path: info.folder });
    return true;
  }

  private copyPath(path: string): void {
    void api.copyText(path).then(() => toast(`Copied: ${path}`));
  }

  private editAddress(): void {
    this.addressEditing = true;
    this.renderAddress();
  }

  private scrollAddressToEnd(): void {
    const nav = this.address.querySelector('nav');
    if (!nav) return;
    nav.scrollLeft = nav.scrollWidth;
    // A long path is cut at the left: it fades there instead of showing half a word ("/ideos").
    nav.classList.toggle('clipped', nav.scrollLeft > 12);
  }

  private renderAddress(): void {
    const s = this.source;
    const current = s?.kind === 'folder' ? s.path : '';
    if (this.addressEditing) {
      let done = false;
      const finish = () => { if (done) return; done = true; this.addressEditing = false; this.renderAddress(); };
      const input = h('input', {
        class: 'address-input mono', value: current, spellcheck: 'false', 'aria-label': 'Folder location',
        placeholder: 'Paste or type a folder location, then press Enter',
        onKeydown: async (e: KeyboardEvent) => {
          if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(); }
          if (e.key === 'Enter') {
            e.preventDefault();
            if (await this.goToTyped(input.value)) finish();
          }
        },
        onBlur: () => finish(),
      });
      fill(this.address, h('div', { class: 'breadcrumb editing' }, input));
      input.focus();
      input.select();
      return;
    }
    const crumbs = s?.kind === 'folder' ? pathParts(s.path) : [];
    const isWin = crumbs.length > 0 && /^[A-Za-z]:\\$/.test(crumbs[0].path);
    fill(this.address, h('nav', { class: 'breadcrumb', 'aria-label': 'Folder path' },
      isWin ? [
        h('button', { class: 'pc', title: 'This PC', onClick: () => { this.openLeft('folders'); this.sidebar.showThisPc(); } }, icon('monitor', 15), 'This PC'),
        icon('chevRight', 12, { stroke: 2, color: '#6B7280' }),
      ] : null,
      crumbs.length
        ? crumbs.map((c, i) => [
          i > 0 ? icon('chevRight', 12, { stroke: 2, color: '#6B7280' }) : null,
          h('button', { class: i === crumbs.length - 1 ? 'current' : '', title: c.path, onClick: () => this.go({ kind: 'folder', path: c.path }) },
            i === 0 ? this.sidebar.driveName(c.path) ?? c.name : c.name),
        ])
        : h('span', { class: 'current-label' }, this.sourceTitle()),
      h('span', {
        class: 'fill', title: 'Click to type or paste a location (Ctrl+L)',
        onClick: () => this.editAddress(),
      }),
      h('span', { class: 'addr-tools' },
        current ? h('button', {
          class: 'copy', 'aria-label': 'Copy folder location', title: 'Copy folder location',
          onClick: () => this.copyPath(current),
        }, icon('copy', 14)) : null,
        h('button', {
          class: 'copy addr-folders', 'aria-label': 'Folders', 'aria-pressed': String(this.layout.left === 'folders'),
          title: withKey('Folders', 'organizer.folders'), onClick: () => this.pickLeft('folders'),
        }, icon('folder', 14)))));
    // Keep the current folder (the end of the path) in view, as Explorer does.
    requestAnimationFrame(() => this.scrollAddressToEnd());
    this.addressResize.disconnect();
    this.addressResize.observe(this.address);
    // Right-click on the location: Copy and Paste as in Explorer.
    // Paste and go opens a pasted folder (or a file's folder, with the file selected).
    this.address.querySelector('nav')?.addEventListener('contextmenu', (e) => showContextMenu(e as MouseEvent, [
      { label: 'Copy address', disabled: !current, run: () => this.copyPath(current) },
      { label: 'Paste and go', run: () => void this.pasteAndGo() },
      { label: 'Paste into the address', run: () => void this.pasteIntoAddress() },
      'separator',
      { label: 'Edit address', keys: keysOf('organizer.address'), run: () => this.editAddress() },
    ]));
  }

  /** The clipboard's text (first line, without quotes Explorer's Copy as path adds); '' when there is none. */
  private async clipboardPath(): Promise<string> {
    const text = await navigator.clipboard.readText().catch(() => '');
    return (text.split(/\r?\n/).find((l) => l.trim()) ?? '').trim().replace(/^"(.*)"$/, '$1');
  }

  /** Paste and go: opens the pasted location. */
  private async pasteAndGo(): Promise<void> {
    const path = await this.clipboardPath();
    if (!path) { toast('Copy a folder location first.', 2000); return; }
    await this.goToTyped(path);
  }

  /** Paste into the address: the address opens for typing with the pasted text, to change before Enter. */
  private async pasteIntoAddress(): Promise<void> {
    const path = await this.clipboardPath();
    this.editAddress();
    const input = this.address.querySelector('.address-input') as HTMLInputElement | null;
    if (input && path) { input.value = path; input.setSelectionRange(path.length, path.length); }
  }

  private allFiles(): FileEntry[] {
    const s = this.source;
    if (!s) return [];
    switch (s.kind) {
      case 'folder': return [
        ...(this.listing?.folders ?? []).map((f): FileEntry => ({
          name: f.name, path: f.path, folder: s.path, kind: 'folder', ext: '', size: 0, modified: f.modified, created: f.modified,
        })),
        ...(this.listing?.files ?? []),
      ];
      case 'favourites': return library.find((m) => m.fav);
      case 'notes': return library.find((m) => m.notes.length > 0);
      case 'label': return library.find((m) => m.label === s.id);
      case 'tag': return library.find((m) => m.tags.includes(s.tag));
    }
  }

  /**
   * Re-applies search, type tab, filters and sort, and redraws the gallery.
   * `fresh` = false keeps as many tiles drawn as before (used after tag/star edits).
   */
  private refreshItems(fresh: boolean): void {
    this.hideRejBtn.setAttribute('aria-pressed', String(this.filters.hideRejected));
    const next = visibleFiles(this.allFiles(), this.search, this.tab, this.filters, this.layout.sort, this.layout.sortDir, this.layout.mediaOnly);
    this.visible = next;
    const keep = new Set(next.map((f) => f.path));
    for (const p of [...this.selection]) if (!keep.has(p)) this.selection.delete(p);
    this.gallery.render(next, this.layout.view, this.layout.size, !fresh);
    this.checkBtn.disabled = !this.selectedVideos().length;
    this.renderChips();
    this.renderEmpty();
    this.renderStatus();
    this.renderInfo();
    this.refreshRightPanel();
  }

  private renderAll(): void {
    this.renderToolbar();
    this.renderChips();
    this.renderEmpty();
    this.renderStatus();
    this.renderInfo();
    this.refreshRightPanel();
  }

  // ---------- Rails and panels (compact layout §4–§8) ----------

  private setLayout(patch: Partial<LayoutState>): void {
    this.layout = { ...this.layout, ...patch };
    saveLayout(this.layout);
    this.applyLayout();
  }

  /** Left rail click: panels open/close (one at a time); screens switch the main area. */
  private pickLeft(id: LeftRailItem['id']): void {
    if (id === 'folders' || id === 'library') {
      this.toolScreen = null;
      this.setLayout({ left: this.layout.left === id ? null : id });
      return;
    }
    // Screens: an unpinned left panel closes; a pinned one stays for when you return.
    const closeLeft = this.layout.leftPin ? {} : { left: null };
    if (id === 'multicam') { this.toolScreen = null; this.setLayout(closeLeft); this.openMulticam(); return; }
    if (id === 'video') { this.toolScreen = null; this.setLayout(closeLeft); void this.openVideoTool(); return; }
    if (id === 'edit') { this.toolScreen = null; this.setLayout(closeLeft); void this.openVideoTool(undefined, 'advanced'); return; }
    if (id === 'audio') { this.toolScreen = null; this.setLayout(closeLeft); void this.openAudioTool(); return; }
    if (id === 'export' && this.toolScreen !== 'export') { this.openExport(); return; }
    this.toolScreen = this.toolScreen === id ? null : id;
    this.setLayout(this.toolScreen ? closeLeft : {});
  }

  private pickRight(id: RightPanel): void {
    this.setLayout({ right: this.layout.right === id ? null : id });
  }

  private openLeft(id: LeftPanel): void {
    if (this.layout.left !== id) this.setLayout({ left: id });
  }

  private openRight(id: RightPanel): void {
    if (this.layout.right !== id) this.setLayout({ right: id });
  }

  private applyLayout(): void {
    const L = this.layout;
    fill(this.leftRailBox, leftRail(
      (id) => (id === 'folders' || id === 'library' ? L.left === id : id === this.toolScreen),
      (id) => this.pickLeft(id),
      () => openSettings(() => { this.sidebar.render(); this.refreshItems(true); }),
      (id) => (id === 'export' ? activeExports().length : 0)));
    fill(this.rightRailBox, rightRail(L.right, (id) => this.pickRight(id)));
    const leftTitles: Record<LeftPanel, string> = { folders: 'Folders', library: 'Library' };
    const leftContent: Record<LeftPanel, HTMLElement> = { folders: this.sidebar.foldersEl, library: this.sidebar.libraryEl };
    this.leftPanel.update(L.left ? leftTitles[L.left] : null, L.left ? leftContent[L.left] : null, L.leftPin);
    this.address.querySelector('.addr-folders')?.setAttribute('aria-pressed', String(L.left === 'folders'));
    this.refreshRightPanel();
    this.renderToolScreen();
  }

  /** Redraws the open right panel (Filters and Sort follow every change; Dashboard follows the folder). */
  private refreshRightPanel(): void {
    const R = this.layout.right;
    const titles: Record<RightPanel, string> = {
      meta: 'Metadata', dash: 'Metadata dashboard', filters: 'Filters', sort: 'Sort', notes: 'Notes',
    };
    let content: HTMLElement | null = null;
    if (R === 'meta' || R === 'notes') { this.info.setMode(R); content = this.info.el; }
    else if (R === 'dash') {
      const s = this.source;
      this.dashboard.show(this.allFiles(), this.sourceTitle(), s?.kind === 'folder' ? (this.includeSub ? 'incl. subfolders' : 'this folder only') : 'files seen this session');
      content = this.dashboard.el;
    } else if (R === 'filters') {
      content = filtersPanel({
        filters: this.filters, tab: this.tab, includeSub: this.includeSub, inFolder: this.source?.kind === 'folder',
        setFilters: (patch) => { this.filters = { ...this.filters, ...patch }; this.refreshItems(true); },
        setTab: (t) => { this.tab = t; this.refreshItems(true); },
        setIncludeSub: (on) => this.setIncludeSub(on),
        clearAll: () => this.clearFilters(),
        cull: cullSection({
          filters: this.filters, videos: this.allFiles().filter((x) => x.kind === 'video').map((x) => x.path),
          setFilters: (patch) => { this.filters = { ...this.filters, ...patch }; this.refreshItems(true); },
          check: (paths) => void this.checkPaths(paths),
        }),
      });
    } else if (R === 'sort') {
      content = sortPanel({
        sort: this.layout.sort, dir: this.layout.sortDir,
        setSort: (k, d) => { this.setLayout({ sort: k, sortDir: d }); this.refreshItems(true); },
        setDir: (d) => { this.setLayout({ sortDir: d }); this.refreshItems(true); },
      });
    }
    this.rightPanel.update(R ? titles[R] : null, content, this.layout.rightPin);
  }

  /** Video / Audio / Export are not built yet (C10): a placeholder with a way back. */
  private renderToolScreen(): void {
    const t = this.toolScreen;
    for (const el of [this.toolbar, this.chips, this.content, this.status]) el.classList.toggle('hidden', !!t);
    this.toolBox.classList.toggle('hidden', !t);
    this.renderInfo();
    if (!t) return;
    const back = () => { this.toolScreen = null; this.applyLayout(); };
    if (t === 'export') {
      fill(this.toolBox, queueView({
        files: () => this.exportFiles,
        add: (list) => { this.exportFiles = [...this.exportFiles, ...list.filter((f) => !this.exportFiles.some((x) => x.path === f.path))]; this.renderToolScreen(); },
        remove: (p) => { this.exportFiles = this.exportFiles.filter((f) => f.path !== p); this.renderToolScreen(); },
        clear: () => { this.exportFiles = []; this.renderToolScreen(); },
        back,
      }));
      return;
    }
    const text: Record<Exclude<ToolScreen, 'export'>, [string, string]> = {
      video: ['Tools › Video', 'Opens as its own screen.'],
      audio: ['Tools › Audio', 'The audio tool comes in a later version.'],
    };
    fill(this.toolBox, h('div', { class: 'tool-card' },
      h('div', { class: 'tool-title' }, text[t][0]), h('div', { class: 'muted' }, text[t][1]),
      h('button', { class: 'btn accent', style: { marginTop: '16px' }, onClick: back }, 'Back')));
  }

  /** Esc and clicking outside close unpinned panels (C9: left closes on outside click, right stays). */
  private wirePanelDismiss(): void {
    document.addEventListener('mousedown', (e) => {
      if (!this.active || this.layout.leftPin || !this.layout.left) return;
      const t = e.target as Node;
      if (this.leftPanel.el.contains(t) || this.leftRailBox.contains(t) || (t as Element).closest?.('.addr-folders')) return;
      if ((t as Element).closest?.('.menu-pop, .modal-backdrop, .toast')) return;
      this.setLayout({ left: null });
    }, true);
  }

  // ---------- Selection ----------

  private clickItem(path: string, e: MouseEvent): void {
    if (e.shiftKey && this.anchor) {
      const a = this.visible.findIndex((f) => f.path === this.anchor);
      const b = this.visible.findIndex((f) => f.path === path);
      if (!e.ctrlKey && !e.metaKey) this.selection.clear();
      for (let i = Math.min(a, b); i <= Math.max(a, b); i++) this.selection.add(this.visible[i].path);
    } else if (e.ctrlKey || e.metaKey) {
      if (this.selection.has(path)) this.selection.delete(path); else this.selection.add(path);
      this.anchor = path;
    } else {
      this.selection.clear();
      this.selection.add(path);
      this.anchor = path;
    }
    this.focusPath = path;
    this.selectionChanged();
  }

  private selectionChanged(): void {
    this.gallery.updateSelection();
    this.checkBtn.disabled = !this.selectedVideos().length;
    this.renderInfo();
    this.renderStatus();
  }

  private selectedFiles(): FileEntry[] {
    return this.visible.filter((f) => this.selection.has(f.path));
  }

  /**
   * Arrows, Home / End, Page Up / Down: select the file there (`extend`: from the anchor to it); 'focus' (Ctrl+arrows,
   * Explorer's): only moves there, the selection stays — Ctrl+Space then adds or removes it.
   */
  private moveFocus(delta: number, extend: boolean | 'focus', to?: 'first' | 'last'): void {
    if (!this.visible.length) return;
    const cur = this.visible.findIndex((f) => f.path === (this.focusPath ?? this.anchor));
    const next = to === 'first' ? 0 : to === 'last' ? this.visible.length - 1 : Math.max(0, Math.min(this.visible.length - 1, cur < 0 ? 0 : cur + delta));
    const path = this.visible[next].path;
    if (extend === 'focus') {
      this.focusPath = path;
      this.gallery.reveal(path);
      this.gallery.markFocus(path);
      return;
    }
    if (extend && this.anchor) {
      const a = this.visible.findIndex((f) => f.path === this.anchor);
      this.selection.clear();
      for (let i = Math.min(a, next); i <= Math.max(a, next); i++) this.selection.add(this.visible[i].path);
    } else {
      this.selection.clear();
      this.selection.add(path);
      this.anchor = path;
    }
    this.focusPath = path;
    this.gallery.markFocus(null);
    this.selectionChanged();
    this.gallery.reveal(path);
  }

  // ---------- Actions ----------

  /** F5: the folder read again; the files that are still there stay selected. */
  private async refreshFolder(): Promise<void> {
    const keep = [...this.selection], focus = this.focusPath;
    await this.load();
    for (const p of keep) if (this.visible.some((f) => f.path === p)) this.selection.add(p);
    if (focus && this.visible.some((f) => f.path === focus)) this.focusPath = focus;
    this.selectionChanged();
    toast('Refreshed', 900);
  }

  /** Ctrl+C: the selected files on the Windows clipboard, to paste in Explorer or another program (folders too). */
  private async copyFiles(): Promise<void> {
    const paths = this.selectedFiles().map((f) => f.path);
    if (!paths.length) { toast('Select files to copy.', 1500); return; }
    const r = await api.copyFiles(paths);
    const asText = keysOf('organizer.copyAsPath');
    toast(r.ok ? `${plural(r.count, 'file')} copied — paste them in Explorer or another program${asText ? ` (${asText} copies the location as text)` : ''}` : r.error ?? 'Could not copy.', r.ok ? 3200 : 3500);
  }

  /**
   * Copy as path, like Explorer's: the full location of each selected file or folder as text, one per line;
   * with nothing selected, this folder's. Ctrl+C copies the files themselves, which a text box pastes as a name only.
   */
  private copyAsPath(): void {
    const picked = this.selectedFiles().map((f) => f.path);
    const paths = picked.length ? picked : this.source?.kind === 'folder' ? [this.source.path] : [];
    if (!paths.length) { toast('Select files or open a folder first.', 1800); return; }
    void api.copyText(paths.join('\r\n')).then(() => toast(paths.length === 1 ? `Copied: ${paths[0]}` : `Copied the locations of ${paths.length} files.`));
  }

  /** Split into parts: the selected videos; the export queue is shown when they are added. */
  private splitParts(): void {
    const vids = this.visible.filter((f) => f.kind === 'video' && this.selection.has(f.path));
    if (!vids.length) { toast('Select one or more videos first.', 2200); return; }
    openSplitParts(vids.map((f) => ({ path: f.path, name: f.name, size: f.size })), async () => cachedInfo(vids[0].path)?.thumb ?? null, () => this.pickLeft('export'));
  }

  /** Double-click / Enter: go into a folder, or open the file in its usual Windows program. */
  private openItem(path: string): void {
    const f = this.visible.find((x) => x.path === path);
    if (f?.kind === 'folder') this.go({ kind: 'folder', path });
    else if (f?.kind === 'other' && /\.visai$/i.test(path)) this.host.project('open', path);
    else void api.openWithSystem(path);
  }

  /** The apps Windows offers per file type, asked once per type. */
  private openWithApps = new Map<string, Array<{ i: number; name: string }>>();

  private async fileMenu(path: string, e: MouseEvent): Promise<void> {
    if (!this.selection.has(path)) { this.selection.clear(); this.selection.add(path); this.anchor = path; this.selectionChanged(); }
    const item = this.visible.find((x) => x.path === path);
    // File Explorer's options: Windows' own Open with list, Copy (the files), Properties and
    // Show more options — File Explorer's menu without the commands that change, move or remove files. Shift +
    // right-click opens that menu at once, as in File Explorer.
    const win = navigator.userAgent.includes('Windows'), paths = this.selection.has(path) ? [...this.selection] : [path];
    if (win && e.shiftKey && e.type === 'contextmenu') { void api.shellMenu(paths, true); return; }
    const type = (/\.[^.\\/]+$/.exec(path)?.[0] ?? '').toLowerCase();
    if (win && item && item.kind !== 'folder' && type && !this.openWithApps.has(type)) {
      const apps = await Promise.race([api.shellOpenWithList(path).catch(() => []), new Promise<null>((r) => setTimeout(() => r(null), 900))]);
      if (apps) this.openWithApps.set(type, apps);
    }
    const apps = this.openWithApps.get(type) ?? [];
    const explorer: MenuEntry[] = win ? [
      'separator',
      ...(item?.kind !== 'folder' ? [{ label: 'Open with', sub: [
        ...apps.map((a): MenuEntry => ({ label: a.name, run: () => void api.shellOpenWith(a.i, paths) })),
        ...(apps.length ? ['separator' as const] : []),
        { label: 'Choose another app…', disabled: paths.length !== 1, run: () => void api.shellChooseApp(path) },
      ] }] : []),
      { label: 'Copy', title: 'The files themselves, to paste in File Explorer or another app (a copy)', run: () => void api.shellCopyFiles(paths).then((ok) => toast(ok ? `${plural(paths.length, 'file')} copied` : 'They could not be copied.', 1600)) },
      { label: 'Properties', run: () => void api.shellProperties(paths) },
      'separator',
      { label: 'Show more options', keys: 'Shift+Right-click', title: 'File Explorer’s own menu (commands that change, move or remove files are left out)', run: () => void api.shellMenu(paths, false) },
    ] : [];
    showContextMenu(e, [
      { label: 'Open', keys: keysOf('organizer.open'), run: () => this.openItem(path) },
      // Export (one menu): quick exports next to the originals (videos), then the Export page's settings.
      ...(item?.kind === 'video' || item?.kind === 'audio' ? [{ label: 'Export', sub: ((sel: FileEntry[]) => [
        ...(sel.length ? [
          { label: 'Audio only (MP3)', title: 'The sound as an MP3 (320 kbps) next to each video', run: () => void quickExport(sel, 'audio') },
          { label: 'Video only (no sound)', title: 'The picture alone, in the same format, copied without re-encoding, next to each video', run: () => void quickExport(sel, 'video') },
          { label: 'Audio and video separately', title: 'Both: an MP3 of the sound and the picture alone, next to each video', run: () => void quickExport(sel, 'both') },
          'separator' as const,
        ] : []),
        { label: 'Export settings…', title: 'The Export page: every format, size and quality, where to save', run: () => this.openExport() },
      ] as MenuEntry[])(this.visible.filter((f) => f.kind === 'video' && this.selection.has(f.path))) }] : []),
      // Split into parts: equal parts for Reels, in order, in a "- parts" folder.
      ...(this.selectedVideos().length ? [{ label: this.selectedVideos().length > 1 ? `Split into parts… (${this.selectedVideos().length})` : 'Split into parts…',
        title: 'Equal parts (40 s, 55 s…) in order, optionally in Reel 9:16 with a title and “Part 1”, “Part 2”…', run: () => this.splitParts() }] : []),
      // Turn copies: turned copies in a "Turned copies" folder; the originals are not changed.
      ...(this.selectedVideos().length ? [{
        label: this.selectedVideos().length > 1 ? `Turn copies… (${this.selectedVideos().length})` : 'Turn copy…',
        title: 'Pick the picture that looks right; turned copies are made in a “Turned copies” folder next to the videos. Originals are not changed, quality stays the same.',
        run: () => openTurnCopies(this.visible.filter((f) => f.kind === 'video' && this.selection.has(f.path)),
          (folders) => { if (folders.length === 1) void this.go({ kind: 'folder', path: folders[0] }); else void this.refreshFolder(); }),
      }] : []),
      // It opens the video in Reel edit, so it says so.
      ...(item?.kind === 'video' ? [{ label: 'Reel edit', run: () => void this.openVideoTool(path) }] : []),
      ...(item?.kind === 'video' ? [
        'separator' as const,
        { label: 'Keep', keys: keysOf('organizer.keep'), run: () => void this.markSelected('keep') },
        { label: 'Reject', keys: keysOf('organizer.reject'), run: () => void this.markSelected('reject') },
        { label: 'Clear mark', keys: keysOf('organizer.clearMark'), run: () => void this.markSelected(null) },
        { label: 'Check for problems', run: () => void this.checkClips() },
        { label: 'Send kept parts to Cut', disabled: this.selection.size !== 1 || !this.keptOf(path).length, run: () => this.sendKeptToTrim(path) },
        'separator' as const,
      ] : []),
      'separator',
      { label: 'Show in folder', run: () => void api.showInFolder(path) },
      { label: 'Copy as path', keys: keysOf('organizer.copyAsPath'), title: 'The full location as text', run: () => (this.selection.has(path) ? this.copyAsPath() : this.copyPath(path)) },
      ...explorer,
    ]);
  }

  /** Export: the selected videos and sound files join the queue (files already waiting stay). */
  private openExport(): void {
    const add = this.selectedFiles().filter((f) => (f.kind === 'video' || f.kind === 'audio') && !this.exportFiles.some((x) => x.path === f.path));
    this.exportFiles = [...this.exportFiles, ...add];
    this.toolScreen = 'export';
    this.setLayout(this.layout.leftPin ? {} : { left: null });
    this.renderToolScreen();
  }

  /** Selected videos/audio go to Multicam as cameras; with nothing selected it just opens. */
  /** Tools › Video: uses the selected video, or asks for one (VIDEO_TAB_SPEC §2); `reel` opens Reel edit on it. */
  private async openVideoTool(path?: string, screen: 'reel' | 'advanced' = 'reel'): Promise<void> {
    const sel = path ? this.allFiles().find((f) => f.path === path) : this.selectedFiles().find((f) => f.kind === 'video');
    // Several clips chosen: the first on the timeline, all of them in the Project panel.
    const chosen = path ? [] : this.selectedFiles().filter((f) => f.kind === 'video' || f.kind === 'image').map((f) => f.path);
    if (sel) { this.host.openVideoTool(sel.path, sel.size, screen, chosen.length > 1 ? chosen : undefined); return; }
    const picked = await api.pickVideoFile();
    if (picked) this.host.openVideoTool(picked, 0, screen);
  }

  private selectedVideos(): string[] {
    return this.selectedFiles().filter((f) => f.kind === 'video').map((f) => f.path);
  }

  /** Culling: checks the selected videos for problems, one at a time in the background. */
  private async checkClips(): Promise<void> {
    const paths = this.selectedVideos();
    if (!paths.length) { toast('Select one or more videos.', 1800); return; }
    await this.checkPaths(paths);
  }

  /**
   * Culling marks on the selected videos: Keep, Reject or Clear, one Undo step; more than 5 at once asks first.
   * Marks only — files are never moved, renamed or deleted.
   */
  private async markSelected(state: CullState | null): Promise<void> {
    const paths = this.selectedVideos();
    if (!paths.length) return;
    const what = state === 'keep' ? 'Kept' : state === 'reject' ? 'Rejected' : 'not marked';
    if (paths.length > 5 && !(await confirmDialog(`Mark ${paths.length} videos as ${what}?`, 'Only the marks change.', 'Mark'))) return;
    markClips(paths, state);
  }

  /** Checks these videos for problems in the background (also Filters › Culling's Check them). */
  private async checkPaths(paths: string[]): Promise<void> {
    if (!(await api.cullCheck(paths))) { toast('Install FFmpeg to use this feature.'); openFfmpegSetup(); return; }
    toast(`Checking ${plural(paths.length, 'video')}…`, 1600);
  }

  private keptOf(path: string): Array<{ from: number; to: number }> {
    return keptRanges(cullFor(path), cachedInfo(path)?.durationSec ?? cullFor(path).scan?.duration ?? 0);
  }

  private sendKeptToTrim(path: string): void {
    const ranges = this.keptOf(path);
    const f = this.allFiles().find((x) => x.path === path);
    if (ranges.length) this.host.sendToTrim(path, f?.size ?? 0, ranges);
  }

  private async stopChecking(): Promise<void> {
    if (await confirmDialog('Stop checking?', 'Clips already checked keep their results.', 'Stop')) void api.cullCancel();
  }

  /** Video and audio files selected now (for Multicam). */
  mediaSelection(): string[] {
    return this.selectedFiles().filter((f) => f.kind === 'video' || f.kind === 'audio').map((f) => f.path);
  }

  /** Tools › Audio: uses the selected audio or video file, or asks for one. */
  private async openAudioTool(): Promise<void> {
    const sel = this.selectedFiles().find((f) => f.kind === 'audio' || f.kind === 'video');
    if (sel) { this.host.openAudioTool(sel.path, sel.size); return; }
    const picked = await api.pickAudioFile();
    if (picked) this.host.openAudioTool(picked, 0);
  }

  private openMulticam(): void {
    this.host.openMulticam(this.mediaSelection());
  }

  private setView(v: ViewMode): void {
    this.setLayout({ view: v });
    this.renderToolbar();
    this.gallery.render(this.visible, v, this.layout.size);
  }

  private async openFolderDialog(): Promise<void> {
    const p = await api.pickFolder();
    if (p) this.go({ kind: 'folder', path: p });
  }

  private clearFilters(): void {
    this.filters = { ...NO_FILTERS };
    this.tab = 'all';
    this.search = '';
    if (this.searchInput) this.searchInput.value = '';
    this.refreshItems(true);
  }

  /** Keys (Help › Keyboard shortcuts says which key does what). */
  private onKey(e: KeyboardEvent): void {
    if (document.querySelector('.modal-backdrop')) return;
    // The Export queue: Delete, Ctrl+Z / Ctrl+Y for its removals.
    if (this.toolScreen === 'export' && !isTyping(e.target) && queueKey(e)) { e.preventDefault(); return; }
    const id = shortcut('organizer', e);
    const left = id ? LEFT_KEYS[id] : undefined, right = id ? RIGHT_KEYS[id] : undefined;
    // Panel shortcuts (compact layout §9, C8).
    if (left) { this.pickLeft(left); e.preventDefault(); return; }
    if (right) { this.pickRight(right); e.preventDefault(); return; }
    if (this.toolScreen === 'export' && shortcut('export', e) === 'export.back' && !isTyping(e.target)) { this.toolScreen = null; this.applyLayout(); e.preventDefault(); return; }
    if (e.key === 'Escape' && !isTyping(e.target)) {
      if (this.toolScreen) { this.toolScreen = null; this.applyLayout(); e.preventDefault(); return; }
      if (this.layout.left && !this.layout.leftPin) { this.setLayout({ left: null }); e.preventDefault(); return; }
      if (this.layout.right && !this.layout.rightPin) { this.setLayout({ right: null }); e.preventDefault(); return; }
    }
    if (!id) return;
    // These work while typing too.
    const anywhere: Record<string, () => void> = {
      'organizer.openFolder': () => void this.openFolderDialog(),
      'organizer.address': () => this.editAddress(),
      'organizer.search': () => { this.searchInput.focus(); this.searchInput.select(); },
    };
    VIEW_KEYS.forEach((k, i) => { anywhere[k] = () => this.setView(VIEWS[i][0]); });
    if (anywhere[id]) { anywhere[id](); e.preventDefault(); return; }
    if (isTyping(e.target)) return;
    // Culling marks made here: Ctrl+Z / Ctrl+Y undo and redo them.
    if (id === 'organizer.undo' || id === 'organizer.redo') { if (undoCull(id === 'organizer.undo' ? 'undo' : 'redo')) e.preventDefault(); return; }
    const sel = [...this.selection];
    // Folders have no stars or favourite.
    const rateable = this.selectedFiles().filter((f) => f.kind !== 'folder').map((f) => f.path);
    const stars = /^organizer\.stars([0-5])$/.exec(id);
    if (stars) {
      if (!rateable.length) return;
      library.update(rateable, (m) => { m.stars = Number(stars[1]); });
      e.preventDefault();
      return;
    }
    const keys: Record<string, () => void> = {
      'organizer.selectAll': () => { for (const f of this.visible) this.selection.add(f.path); this.selectionChanged(); },
      'organizer.back': () => this.goHistory(-1),
      'organizer.forward': () => this.goHistory(1),
      // Esc clears the selection; with nothing selected it leaves a Label / Tag / Library view.
      'organizer.deselect': () => {
        if (!this.selection.size && this.source && this.source.kind !== 'folder') this.backToFolder();
        else { this.selection.clear(); this.selectionChanged(); }
      },
      'organizer.parent': () => this.goUp(),
      'organizer.left': () => this.moveFocus(-1, false),
      'organizer.right': () => this.moveFocus(1, false),
      'organizer.up': () => this.moveFocus(-this.gallery.columns(), false),
      'organizer.down': () => this.moveFocus(this.gallery.columns(), false),
      'organizer.extendLeft': () => this.moveFocus(-1, true),
      'organizer.extendRight': () => this.moveFocus(1, true),
      'organizer.extendUp': () => this.moveFocus(-this.gallery.columns(), true),
      'organizer.extendDown': () => this.moveFocus(this.gallery.columns(), true),
      'organizer.open': () => { if (sel.length) this.openItem(sel[0]); },
      // Culling: P keep, X reject, U clear on the selected videos.
      'organizer.keep': () => void this.markSelected('keep'),
      'organizer.reject': () => void this.markSelected('reject'),
      'organizer.clearMark': () => void this.markSelected(null),
      // Windows Explorer's keys.
      'organizer.first': () => this.moveFocus(0, false, 'first'),
      'organizer.last': () => this.moveFocus(0, false, 'last'),
      'organizer.extendFirst': () => this.moveFocus(0, true, 'first'),
      'organizer.extendLast': () => this.moveFocus(0, true, 'last'),
      'organizer.pageUp': () => this.moveFocus(-this.gallery.pageCount(), false),
      'organizer.pageDown': () => this.moveFocus(this.gallery.pageCount(), false),
      'organizer.focusLeft': () => this.moveFocus(-1, 'focus'),
      'organizer.focusRight': () => this.moveFocus(1, 'focus'),
      'organizer.focusUp': () => this.moveFocus(-this.gallery.columns(), 'focus'),
      'organizer.focusDown': () => this.moveFocus(this.gallery.columns(), 'focus'),
      'organizer.toggleFocused': () => {
        const p = this.focusPath;
        if (!p) return;
        if (this.selection.has(p)) this.selection.delete(p); else { this.selection.add(p); this.anchor = p; }
        this.selectionChanged();
      },
      'organizer.refresh': () => void this.refreshFolder(),
      'organizer.menu': () => {
        const p = this.focusPath && this.selection.has(this.focusPath) ? this.focusPath : sel[0];
        const el = p ? this.gallery.elementFor(p) : undefined;
        if (!p || !el) return;
        const r = el.getBoundingClientRect();
        void this.fileMenu(p, new MouseEvent('keyboard-menu', { clientX: r.left + r.width / 2, clientY: r.top + Math.min(r.height / 2, 60) }));
      },
      'organizer.fullscreen': () => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen(); },
      'organizer.copyFiles': () => void this.copyFiles(),
      'organizer.copyAsPath': () => this.copyAsPath(),
      'organizer.favourite': () => {
        if (rateable.length) { const all = rateable.every((p) => library.get(p).fav); library.update(rateable, (m) => { m.fav = !all; }); }
      },
    };
    if (!keys[id]) return;
    keys[id]();
    e.preventDefault();
  }

  // ---------- Rendering ----------

  private topbar(): HTMLElement {
    return h('header', { class: 'topbar compact-top' },
      h('img', { class: 'app-mark', src: './brand/logo.svg', alt: '', draggable: false }),
      menubar([
        { label: 'File', items: () => [
          { label: 'Open folder…', keys: keysOf('organizer.openFolder'), run: () => void this.openFolderDialog() },
          { label: 'Show in folder', disabled: this.selection.size !== 1, run: () => void api.showInFolder([...this.selection][0]) },
          { label: 'Copy path', disabled: this.selection.size !== 1 && this.source?.kind !== 'folder',
            run: () => this.copyPath(this.selection.size === 1 ? [...this.selection][0] : (this.source as { path: string }).path) },
          { label: 'Go to location…', keys: keysOf('organizer.address'), run: () => this.editAddress() },
          'separator',
          { label: 'New project…', title: 'Video edit with a new, empty edit of a video you choose', run: () => this.host.project('new') },
          { label: 'Open project…', run: () => this.host.project('open') },
          { label: 'Recent projects', sub: [
            ...(recentProjects().length
              ? recentProjects().map((r) => ({ label: r.exists ? r.name : `${r.name} (not found)`, title: r.path, run: () => this.host.project('open', r.path) }))
              : [{ label: 'No recent projects', disabled: true }]),
            'separator',
            { label: 'Clear recent projects', disabled: !recentProjects().length, title: 'Only the list is cleared; no project is deleted',
              run: () => void api.projectRecentClear().then(refreshRecent).then(() => toast('Recent projects cleared.', 1800)) },
          ] },
          'separator',
          'separator',
          { label: 'Multicam View', run: () => this.openMulticam() },
          'separator',
          { label: 'Close window', run: () => window.close() },
        ] },
        { label: 'Edit', items: () => [
          { label: 'Select all', keys: keysOf('organizer.selectAll'), run: () => { for (const f of this.visible) this.selection.add(f.path); this.selectionChanged(); } },
          { label: 'Clear selection', keys: keysOf('organizer.deselect'), run: () => { this.selection.clear(); this.selectionChanged(); } },
        ] },
        { label: 'View', items: () => [
          ...VIEWS.map(([v, label], i) => ({ label: (this.layout.view === v ? '✓ ' : '') + label, keys: keysOf(VIEW_KEYS[i]), run: () => this.setView(v) })),
          'separator',
          { label: 'Folders panel', keys: keysOf('organizer.folders'), run: () => this.pickLeft('folders') },
          { label: 'Library panel', keys: keysOf('organizer.library'), run: () => this.pickLeft('library') },
          'separator',
          { label: 'Metadata', keys: keysOf('organizer.metadata'), run: () => this.pickRight('meta') },
          { label: 'Metadata dashboard', keys: keysOf('organizer.dashboard'), run: () => this.pickRight('dash') },
          { label: 'Filters', keys: keysOf('organizer.filters'), run: () => this.pickRight('filters') },
          { label: 'Sort', keys: keysOf('organizer.sort'), run: () => this.pickRight('sort') },
          { label: 'Notes', keys: keysOf('organizer.notes'), run: () => this.pickRight('notes') },
        ] },
        { label: 'Tools', items: () => [
          { label: 'Multicam View', run: () => this.openMulticam() },
          { label: 'Reel edit…', run: () => void this.openVideoTool() },
          { label: 'Audio tool…', run: () => void this.openAudioTool() },
          { label: 'Export queue', run: () => this.pickLeft('export') },
          { label: 'Split into parts…', title: 'The selected videos in equal parts for Reels', run: () => this.splitParts() },
          'separator',
          { label: 'Check selected clips', disabled: !this.selectedVideos().length, run: () => void this.checkClips() },
          { label: 'Stop checking', disabled: !cullScan().current, run: () => void this.stopChecking() },
        ] },
        { label: 'Help', items: () => [
          { label: 'Keyboard shortcuts…', title: 'Every key, by place — change them for your own use', run: () => openShortcuts() },
          'separator',
          { label: 'FFmpeg Setup…', run: () => openFfmpegSetup() },
          { label: 'Playback Setup…', title: 'The Playback pack: plays MP4, MOV and phone videos with sound', run: () => openPlaybackSetup() },
          { label: 'Environment test…', title: 'What this PC has for Media Edit: FFmpeg, the PC, app parts', run: () => openEnvTest() },
          { label: 'Version…', run: () => void openVersion() },
          'separator',
          'separator',
          { label: 'About', run: () => void openAbout() },
        ] },
      ]),
      h('div', { class: 'spacer' }),
      h('span', { class: 'app-name' }, APP_NAME),
      h('div', { class: 'spacer' }));
  }

  private renderToolbar(): void {
    const s = this.source;
    if (!this.addressEditing) this.renderAddress();
    this.searchInput = this.searchInput ?? h('input', {
      type: 'search', placeholder: 'Search', title: 'Search names, notes and tags', 'aria-label': 'Search names, notes and tags',
      onInput: (e: Event) => { this.search = (e.target as HTMLInputElement).value; this.refreshItems(true); },
    });
    fill(this.toolbar,
      h('div', { class: 'navbtns' },
        h('button', { class: 'icon-btn', 'aria-label': 'Back', title: withKey('Back', 'organizer.back'), disabled: this.histIdx <= 0, onClick: () => this.goHistory(-1) }, icon('back', 16)),
        h('button', { class: 'icon-btn', 'aria-label': 'Forward', title: withKey('Forward', 'organizer.forward'), disabled: this.histIdx >= this.history.length - 1, onClick: () => this.goHistory(1) }, icon('forward', 16)),
        h('button', { class: 'icon-btn', 'aria-label': 'Up one folder', title: withKey('Up one folder', 'organizer.parent'), disabled: !(s?.kind === 'folder' && parentPath(s.path)), onClick: () => this.goUp() }, icon('up', 16))),
      this.address,
      h('label', { class: 'search' }, icon('search', 15), h('span', { class: 'sr-only' }, 'Search files, notes and tags'), this.searchInput),
      this.checkBtn,
      this.hoverSoundBtn(),
      h('div', { class: 'seg', role: 'group', 'aria-label': 'View mode' },
        VIEWS.map(([v, label, ic], i) => h('button', {
          class: 'icon', 'aria-label': `${label} view`, title: `${label} (Ctrl+${i + 1})`, 'aria-pressed': String(this.layout.view === v),
          onClick: () => this.setView(v),
        }, icon(ic, 16)))),
      h('label', { class: 'field' }, 'Size', h('input', {
        type: 'range', min: '1', max: '5', value: String(this.layout.size), style: { width: '80px' }, 'aria-label': 'Tile size',
        onInput: (e: Event) => {
          this.setLayout({ size: Number((e.target as HTMLInputElement).value) });
          this.gallery.render(this.visible, this.layout.view, this.layout.size);
        },
      })));
  }

  /** Hover sound: the gallery's videos and sound files play with sound on hover; muted here, the picture still plays. */
  private hoverSoundBtn(): HTMLElement {
    const on = hoverSound();
    return h('button', {
      class: 'icon-btn hover-sound', 'aria-pressed': String(!on), 'aria-label': on ? 'Mute hover sound' : 'Unmute hover sound',
      title: on ? 'Hover sound on — click to mute (pictures still play)' : 'Hover sound muted — click to hear clips on hover',
      onClick: () => setHoverSound(!on),
    }, icon(on ? 'speaker' : 'muted', 17));
  }

  private sourceTitle(): string {
    const s = this.source;
    if (!s) return 'No folder';
    switch (s.kind) {
      case 'folder': {
        const parts = pathParts(s.path);
        return this.sidebar.driveName(s.path) ?? parts[parts.length - 1]?.name ?? s.path;
      }
      case 'favourites': return 'Favourites';
      case 'notes': return 'Has notes';
      case 'label': return `Label: ${labelOf(s.id)?.name ?? s.id}`;
      case 'tag': return `#${s.tag}`;
    }
  }

  /**
   * Chips row (compact layout §6.2): what is filtered (each chip removable), "+ Filter",
   * then "N of M" and the current sort. Always visible, so you always know why files are hidden.
   */
  private renderChips(): void {
    const chips: Array<[string, () => void]> = [];
    const s = this.source;
    if (this.search) chips.push([`Search: “${this.search}”`, () => { this.search = ''; this.searchInput.value = ''; this.refreshItems(true); }]);
    chips.push(...filterChips(this.chipContext(s?.kind === 'folder')));
    // With Media only on, only videos and sounds count (on the All tab).
    const mediaOnly = this.layout.mediaOnly && this.tab === 'all';
    const total = this.allFiles().filter((x) => x.kind !== 'folder' && (!mediaOnly || isMediaOnlyKind(x.kind))).length;
    const shown = this.visible.filter((x) => x.kind !== 'folder').length;
    fill(this.chips,
      this.mediaOnlySwitch(),
      // Hide rejected sits next to Media only.
      this.hideRejBtn,
      s && s.kind !== 'folder' ? [this.backChip(), h('span', { class: 'showing' }, this.sourceTitle())] : null,
      chips.length
        ? chips.map(([label, remove]) => h('span', { class: 'chip removable active-chip' }, label,
          h('button', { 'aria-label': `Remove: ${label}`, title: 'Remove', onClick: remove }, icon('x', 10, { stroke: 2.6 }))))
        : h('span', { class: 'muted no-filters' }, 'No filters'),
      h('button', { class: 'chip add-filter', title: 'Filters (Ctrl+Shift+T)', onClick: () => this.openRight('filters') }, '+ Filter'),
      chips.length > 1 ? h('button', { class: 'link-btn', style: { fontSize: '12px' }, onClick: () => this.clearFilters() }, 'Clear all') : null,
      h('span', { class: 'spacer' }),
      h('span', { class: 'muted count-text' }, this.loading ? 'Reading…' : `${shown} of ${total}`),
      h('button', { class: 'sort-btn', title: 'Sort (Ctrl+Shift+S)', 'aria-label': `Sort: ${sortLabel(this.layout.sort, this.layout.sortDir)}`, onClick: () => this.openRight('sort') },
        icon('sortArrows', 13), sortLabel(this.layout.sort, this.layout.sortDir)));
  }

  /** What the chips read and change. */
  private chipContext(subApplies: boolean): ChipContext {
    return {
      filters: this.filters, tab: this.tab, includeSub: this.includeSub && subApplies,
      setFilters: (patch) => { this.filters = { ...this.filters, ...patch }; this.refreshItems(true); },
      setTab: (t) => { this.tab = t; this.refreshItems(true); },
      setIncludeSub: (on) => this.setIncludeSub(on),
    };
  }

  /** Include subfolders: the folder view reads again. */
  private setIncludeSub(on: boolean): void {
    this.includeSub = on;
    void this.load();
  }

  /** The Media only switch, first in the filter row so it is always in view. */
  private mediaOnlySwitch(): HTMLElement {
    const on = this.layout.mediaOnly;
    return h('button', {
      class: 'media-only', role: 'switch', 'aria-checked': String(on),
      title: on ? 'Videos and sounds only. Click to show every file and folder' : 'Every file and folder. Click for videos and sounds only',
      onClick: () => { this.setLayout({ mediaOnly: !on }); this.refreshItems(true); },
    }, h('span', { class: 'mo-track', 'aria-hidden': 'true' }, h('span', { class: 'mo-knob' })), 'Media only');
  }

  /** "✕ Back to <folder>" shown while viewing a Label / Tag / Library list. */
  private backChip(): HTMLElement {
    const name = this.lastFolder ? pathParts(this.lastFolder).pop()?.name ?? this.lastFolder : 'folders';
    return h('button', {
      class: 'chip back-chip', title: 'Show the folder again (Esc, or click the same item on the left)',
      onClick: () => this.backToFolder(),
    }, icon('x', 12, { stroke: 2.2 }), `Back to ${this.sidebar.driveName(this.lastFolder ?? '') ?? name}`);
  }

  private emptyLibraryText(): string {
    const s = this.source;
    switch (s?.kind) {
      case 'label': return `No files have the “${labelOf(s.id)?.name ?? s.id}” label yet`;
      case 'tag': return `No files are tagged #${s.tag} yet`;
      case 'favourites': return 'No favourites yet';
      case 'notes': return 'No files have notes yet';
      default: return 'Nothing here yet';
    }
  }

  private renderEmpty(): void {
    let box: HTMLElement | null = null;
    const total = this.allFiles().length;
    if (!this.source) box = h('div', { class: 'empty' }, h('div', { class: 'big' }, 'Choose a folder'));
    else if (this.loading) box = h('div', { class: 'empty' }, 'Reading folder…');
    else if (this.listing?.error) box = h('div', { class: 'empty' }, h('div', { class: 'big' }, 'This folder could not be opened'), plainError(this.listing.error));
    else if (total === 0 && this.source.kind === 'folder') box = h('div', { class: 'empty' }, h('div', { class: 'big' }, 'This folder is empty'));
    else if (total === 0) box = h('div', { class: 'empty' },
      h('div', { class: 'big' }, this.emptyLibraryText()),
      h('button', { class: 'btn', style: { marginTop: '12px' }, onClick: () => this.backToFolder() }, icon('back', 14), 'Back to folder'));
    else if (this.visible.length === 0) box = h('div', { class: 'empty' }, 'No matching files · ',
      h('button', { class: 'link-btn', onClick: () => this.clearFilters() }, 'Clear filters'));
    fill(this.emptyBox, box);
    this.gallery.el.classList.toggle('hidden', !!box);
  }

  /** Metadata and Notes follow the selection. */
  private renderInfo(): void {
    this.info.show(this.selectedFiles());
  }

  /** "Checking 2 of 5 · 40%" while clips are checked; click to stop. */
  private checkStatus(): HTMLElement | null {
    const s = cullScan();
    if (s.failed && !s.current) {
      return h('span', { class: 'status-warn', title: s.failed.error }, `Could not check ${s.failed.path.split(/[\\/]/).pop()}`);
    }
    if (!s.current) return null;
    const total = s.waiting.length + 1;
    return h('button', { class: 'link-btn status-link', title: 'Stop checking', onClick: () => void this.stopChecking() },
      `Checking ${total > 1 ? `1 of ${total}` : 'clip'} · ${Math.round(s.fraction * 100)}%`);
  }

  private renderStatus(): void {
    const total = this.allFiles().length;
    const ff = ffmpeg();
    fill(this.status,
      h('span', null, `${this.visible.length} of ${plural(total, 'item')}`),
      h('span', null, `${this.selection.size} selected`),
      h('span', { class: 'spacer' }),
      this.checkStatus(),
      h('button', { class: 'link-btn status-link', title: 'Open the export queue', onClick: () => { if (this.toolScreen !== 'export') this.pickLeft('export'); } }, queueSummary()),
      h('button', { class: 'link-btn status-link', title: `${ff.found ? `FFmpeg ${ff.version ?? ''}` : 'FFmpeg is optional'} — click for FFmpeg setup`, onClick: () => openFfmpegSetup() },
        ff.found ? 'FFmpeg: found' : 'FFmpeg: not found (optional)'),
      h('span', { class: 'copyright', title: `${PRODUCT_BY} · ${COPYRIGHT}` }, `${PRODUCT_BY} · ${COPYRIGHT}`));
  }
}
