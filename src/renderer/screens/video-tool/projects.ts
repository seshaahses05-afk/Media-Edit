// Media Edit projects in Video edit, Reel edit and Reframe: the File menu — New project,
// Open project, Recent projects (and Clear recent projects), Save, Save as, Close project, Show project in folder —
// with their keys; the project's name in the header with "•" while there are unsaved changes; Save / Don't save /
// Cancel before anything would drop them; a recovery copy of unsaved changes every minute; missing media listed on
// opening with Locate…. Without a project a video's edit is kept by itself as before (V7).
import { keysOf } from '../../lib/shortcuts.js';
import { relocate, projectName, type ProjectData } from '../../../core/edit/project-file.js';
import { api } from '../../api.js';
import { choiceDialog, confirmDialog, openModal, toast } from '../../components/modal.js';
import { showContextMenu } from '../../components/context-menu.js';
import type { MenuEntry } from '../../components/menubar.js';
import { h } from '../../lib/dom.js';
import { recentProjects, refreshRecent } from '../../lib/recent-projects.js';

export interface ProjectHost {
  /** The video open now and its whole edit; null when no video is open. */
  current(): ProjectData | null;
  /** Opens the project's video with its edit (true when it opened). */
  load(d: ProjectData): Promise<boolean>;
  /** Opens a video with a new, empty edit. */
  openFresh(video: string): Promise<boolean>;
  /** Back to an empty Video edit. */
  closeToEmpty(): void;
  /** The header (name and •) drawn again. */
  redraw(): void;
}

const RECOVERY_MS = 60_000;
const fileName = (p: string) => p.split(/[\\/]/).pop() ?? p;

/** Calls `fn` once the dialog showing `body` is gone (Esc, a click outside, or a button). */
function whenClosed(body: HTMLElement, fn: () => void): void {
  const o = new MutationObserver(() => { if (!document.body.contains(body)) { o.disconnect(); fn(); } });
  o.observe(document.body, { childList: true });
}

export class Projects {
  /** The project's file (null: not saved yet, "Untitled"). */
  path: string | null = null;
  /** A project is open (saved or Untitled); otherwise edits are kept per video, as before. */
  isOpen = false;
  dirty = false;
  /** A project's video is being opened: its edit must not be kept as the video's own (V7). */
  loading = false;
  private recTimer = 0;
  private leaving = false;

  constructor(private readonly host: ProjectHost) {
    void refreshRecent();
    // Closing the window with unsaved changes: Save / Don't save / Cancel first (not in developer check runs).
    window.addEventListener('beforeunload', (e) => {
      if (this.leaving || !this.isOpen || !this.dirty || (window as unknown as { voDev?: boolean }).voDev) return;
      e.preventDefault();
      e.returnValue = '';
      setTimeout(() => void this.confirmLeave().then((ok) => { if (ok) { this.leaving = true; void api.closeWindow(); } }), 0);
    });
  }

  /** Opens through `run` with `loading` set (the edit coming in is the project's, not the video's own). */
  private async loadWith(run: () => Promise<boolean>): Promise<boolean> {
    this.loading = true;
    try { return await run(); } finally { this.loading = false; }
  }

  get name(): string { return this.path ? projectName(this.path) : 'Untitled'; }

  /** The edit changed: unsaved (•), and a recovery copy within a minute. */
  changed(): void {
    if (!this.isOpen || this.loading) return;
    if (!this.dirty) { this.dirty = true; this.host.redraw(); }
    if (!this.recTimer) this.recTimer = window.setTimeout(() => this.keepRecovery(), RECOVERY_MS);
  }

  private keepRecovery(): void {
    this.recTimer = 0;
    const d = this.host.current();
    if (this.isOpen && this.dirty && d) void api.projectRecoverySave(this.path ?? 'untitled', d).catch(() => undefined);
  }

  private settled(): void {
    clearTimeout(this.recTimer);
    this.recTimer = 0;
    this.dirty = false;
  }

  /** The File menu (the header's File button). */
  async menu(e: MouseEvent): Promise<void> {
    const recent = await refreshRecent(), has = !!this.host.current();
    const items: MenuEntry[] = [
      { label: 'New project…', keys: keysOf('common.new'), run: () => void this.newProject() },
      { label: 'Open project…', keys: keysOf('common.open'), run: () => void this.open() },
      { label: 'Recent projects', sub: [
        ...(recent.length ? recent.map((r): MenuEntry => ({ label: r.exists ? r.name : `${r.name} (not found)`, title: r.path, run: () => void this.open(r.path) }))
          : [{ label: 'No recent projects', disabled: true } as MenuEntry]),
        'separator',
        { label: 'Clear recent projects', disabled: !recent.length, title: 'Only the list is cleared; no project is deleted', run: () => void api.projectRecentClear().then(refreshRecent).then(() => toast('Recent projects cleared.', 2000)) },
      ] },
      'separator',
      { label: 'Save', keys: keysOf('common.save'), disabled: !has, run: () => void this.save(false) },
      { label: 'Save as…', keys: keysOf('common.saveAs'), disabled: !has, run: () => void this.save(true) },
      { label: 'Close project', keys: keysOf('common.close'), disabled: !this.isOpen, run: () => void this.close() },
      'separator',
      { label: 'Show project in folder', disabled: !this.path, run: () => { if (this.path) void api.showInFolder(this.path); } },
    ];
    showContextMenu(e, items);
  }

  /** Save (into the project's file) or Save as (a new file, never replacing one); true when saved. */
  async save(asNew: boolean): Promise<boolean> {
    const d = this.host.current();
    if (!d) return false;
    const name = this.path ? projectName(this.path) : fileName(d.video).replace(/\.[^.]+$/, '');
    const r = await api.projectSave({ path: this.path, asNew: asNew || !this.path, name: asNew && this.path ? `${name} copy` : name, data: d });
    if (!r.ok || !r.path) { if (!r.cancelled) toast(r.error ?? 'The project could not be saved.', 4000); return false; }
    const before = this.path;
    this.path = r.path;
    this.isOpen = true;
    if (!before) void api.projectRecoveryClear('untitled');
    this.settled();
    void refreshRecent();
    this.host.redraw();
    toast(`Saved ${fileName(r.path)}`, 1800);
    return true;
  }

  /**
   * Before unsaved changes would be dropped: Save / Don't save / Cancel. True when it may go on (saved, or not wanted).
   */
  async confirmLeave(): Promise<boolean> {
    if (!this.isOpen || !this.dirty) return true;
    const pick = await new Promise<'save' | 'drop' | null>((resolve) => {
      let answered = false;
      const done = (v: 'save' | 'drop' | null, close: () => void) => { answered = true; resolve(v); close(); };
      const m = openModal('Save changes?', h('p', null, `Save the changes to “${this.name}” first?`), (close) => [
        h('button', { class: 'btn', onClick: () => done(null, close) }, 'Cancel'),
        h('button', { class: 'btn', onClick: () => done('drop', close) }, 'Don’t save'),
        h('button', { class: 'btn accent', onClick: () => done('save', close) }, 'Save'),
      ]);
      whenClosed(m.body, () => { if (!answered) resolve(null); });
    });
    if (pick === null) return false;
    if (pick === 'save') return this.save(false);
    void api.projectRecoveryClear(this.path ?? 'untitled');
    this.settled();
    return true;
  }

  /** New project: a video chosen, opened with a new, empty edit (Untitled until saved). */
  /**
   * A new, unsaved project with a ready edit (the selected videos' In / Out clips on its timeline): Untitled •,
   * kept as a recovery copy until saved, and no video's own edit is changed. False when it did not open.
   */
  async newWithEdit(video: string, marks: ProjectData['marks']): Promise<boolean> {
    if (!(await this.confirmLeave())) return false;
    this.isOpen = false;
    if (!(await this.loadWith(() => this.host.load({ video, marks })))) return false;
    this.path = null;
    this.isOpen = true;
    this.settled();
    this.changed();
    this.host.redraw();
    return true;
  }

  /**
   * At start: an Untitled project's recovery copy (the app closed before it was saved) is offered back. Kept
   * until saved or discarded; nothing is done without asking.
   */
  async offerUntitled(show: () => void): Promise<void> {
    const rec = await api.projectRecoveryPeek('untitled').catch(() => null);
    if (!rec) return;
    const back = await choiceDialog('Unsaved project found',
      `Bring back the Untitled project from ${new Date(rec.saved).toLocaleString()}?`,
      [['Discard', false], ['Bring it back', true]]);
    if (back === null) return;
    if (!back) { void api.projectRecoveryClear('untitled'); return; }
    show();
    if (!(await this.newWithEdit(rec.data.video, rec.data.marks))) {
      toast('It could not be opened: its video was not found.', 4000);
    }
  }

  /** A new, untitled project on `video` (several clips chosen in the gallery); true when it opened. */
  async newFrom(video: string): Promise<boolean> {
    if (!(await this.confirmLeave())) return false;
    this.isOpen = false;
    if (!(await this.loadWith(() => this.host.openFresh(video)))) return false;
    this.path = null;
    this.isOpen = true;
    this.settled();
    this.host.redraw();
    return true;
  }

  async newProject(): Promise<void> {
    if (!(await this.confirmLeave())) return;
    const video = await api.pickVideoFile();
    if (!video) return;
    this.isOpen = false;
    if (!(await this.loadWith(() => this.host.openFresh(video)))) return;
    this.path = null;
    this.isOpen = true;
    this.settled();
    this.host.redraw();
  }

  /** Open project (a path, e.g. from Recent, or asks for one). */
  async open(path?: string): Promise<void> {
    if (!(await this.confirmLeave())) return;
    const r = await api.projectOpen(path);
    if (!r.ok || !r.data || !r.path) {
      if (r.cancelled) return;
      // Not there any more: offered off the recent list. Damaged or not a project: why.
      const gone = !!path && !!r.notFound && recentProjects().some((x) => x.path.toLowerCase() === path.toLowerCase());
      if (gone && path && (await confirmDialog('Project not found', `${r.error ?? 'It is not there any more.'} Take it off the recent list?`, 'Take off the list'))) {
        await api.projectRecentRemove(path);
        void refreshRecent();
      } else if (!gone) toast(r.error ?? 'The project could not be opened.', 4200);
      return;
    }
    let data = r.data, unsaved = false;
    if (r.recovery && (await confirmDialog('Unsaved changes found',
      `Bring back the unsaved changes to “${projectName(r.path)}” from ${new Date(r.recovery.saved).toLocaleString()}?`, 'Bring them back'))) {
      data = r.recovery.data;
      unsaved = true;
    }
    if (r.missing?.length) {
      const moved = await this.locate(r.missing);
      if (moved === null) return;
      if (Object.keys(moved).length) { data = relocate(data, moved); unsaved = true; }
    }
    // The project's own video still not found (not located): Video edit cannot open without it.
    if (r.missing?.some((p) => p.toLowerCase() === data.video.toLowerCase())) {
      toast(`The project's video ${fileName(data.video)} is not found.`, 4200);
      return;
    }
    this.isOpen = false;
    if (!(await this.loadWith(() => this.host.load(data)))) { void refreshRecent(); return; }
    this.path = r.path;
    this.isOpen = true;
    this.settled();
    if (unsaved) this.changed();
    void refreshRecent();
    this.host.redraw();
  }

  /** Media not found: Locate… (a folder; found by name), Open anyway, or Cancel (null). The files found, old → new. */
  private async locate(missing: string[]): Promise<Record<string, string> | null> {
    let left = missing, found: Record<string, string> = {};
    for (;;) {
      const shown = left.slice(0, 8).map((p) => h('li', { class: 'mono ell', title: p }, fileName(p)));
      const pick = await new Promise<'locate' | 'open' | null>((resolve) => {
        let answered = false;
        const done = (v: 'locate' | 'open' | null, close: () => void) => { answered = true; resolve(v); close(); };
        const m = openModal('Media not found', h('div', null,
          h('p', null, `${left.length} file${left.length === 1 ? ' is' : 's are'} not found:`),
          h('ul', { style: { margin: '8px 0 0 18px', maxHeight: '180px', overflow: 'auto' } }, shown, left.length > 8 ? h('li', { class: 'muted' }, `… and ${left.length - 8} more`) : null)), (close) => [
          h('button', { class: 'btn', onClick: () => done(null, close) }, 'Cancel'),
          h('button', { class: 'btn', onClick: () => done('open', close) }, 'Open anyway'),
          h('button', { class: 'btn accent', onClick: () => done('locate', close) }, 'Locate…'),
        ]);
        whenClosed(m.body, () => { if (!answered) resolve(null); });
      });
      if (pick === null) return null;
      if (pick === 'open') return found;
      const got = await api.projectLocate(left);
      if (got) {
        found = { ...found, ...got };
        left = left.filter((p) => !got[p]);
        toast(`${Object.keys(got).length} found${left.length ? `, ${left.length} still missing` : ''}.`, 2200);
      }
      if (!left.length) return found;
    }
  }

  /** Close project: back to an empty Video edit (asks first when there are unsaved changes). */
  async close(): Promise<boolean> {
    if (!this.isOpen) return true;
    if (!(await this.confirmLeave())) return false;
    this.isOpen = false;
    this.path = null;
    this.settled();
    this.host.closeToEmpty();
    return true;
  }

  /** A plain video opened in place of the project (asks first); false when the user cancelled. */
  async leaveForVideo(): Promise<boolean> {
    if (!this.isOpen) return true;
    if (!(await this.confirmLeave())) return false;
    this.isOpen = false;
    this.path = null;
    this.settled();
    return true;
  }
}
