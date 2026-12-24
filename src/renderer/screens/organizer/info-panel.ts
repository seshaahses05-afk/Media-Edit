// The file panels on the right: one class, two modes —
//   meta     → favourite, stars, label, tags, every detail
//   notes    → notes for the file
// With several files selected, edits apply to all (bulk editing).
import { clock } from '../../../core/time/timecode.js';
import type { FileEntry } from '../../../shared/types.js';
import { codecName } from '../../../core/media/codec.js';
import { confirmDialog, toast } from '../../components/modal.js';
import { h, fill } from '../../lib/dom.js';
import { bytes, dateTime } from '../../lib/format.js';
import { icon, kindIcon } from '../../icons/icons.js';
import { LABELS, labelOf, library, type Note } from '../../lib/library.js';
import { cachedInfo, requestInfo } from '../../lib/media-info.js';
import { cachedFull, loadFull } from '../../lib/metadata-cache.js';
import { openFfmpegSetup } from '../settings/ffmpeg-setup.js';
import { api } from '../../api.js';

export interface InfoEvents {
  onOpen(path: string): void;
  onShowInFolder(path: string): void;
  onCopyPath(path: string): void;
}

export type InfoMode = 'meta' | 'notes';

export class InfoPanel {
  readonly el = h('div', { class: 'info' });
  private mode: InfoMode = 'meta';
  private files: FileEntry[] = [];
  private draft = '';
  private editing: string | null = null;
  private tagDraft = '';

  constructor(private readonly ev: InfoEvents) {}

  /** Which part to show. */
  setMode(mode: InfoMode): void {
    if (this.mode === mode) return;
    this.mode = mode;
    this.render();
  }

  show(selected: FileEntry[]): void {
    const folders = selected.filter((f) => f.kind === 'folder');
    const files = selected.filter((f) => f.kind !== 'folder');
    if (files.length === 0 && folders.length) { this.files = []; this.showFolders(folders); return; }
    const changed = files.length !== this.files.length || files.some((f, i) => f.path !== this.files[i]?.path);
    this.files = files;
    if (changed) { this.draft = ''; this.editing = null; this.tagDraft = ''; }
    if (files.length === 1 && !cachedInfo(files[0].path)) requestInfo(files[0], () => this.render());
    this.render();
  }

  /** Folders have no rating, tags or notes: show where they are and what to do with them. */
  private showFolders(folders: FileEntry[]): void {
    const one = folders.length === 1 ? folders[0] : null;
    fill(this.el,
      h('div', { class: 'info-preview' }, kindIcon('folder', 64)),
      h('div', { class: 'info-title' }, h('div', { style: { flex: '1', minWidth: '0' } },
        h('h2', { class: 'ell', title: one?.path }, one ? one.name : `${folders.length} folders selected`),
        h('div', { class: 'sub' }, 'Folder'))),
      one ? h('section', { class: 'block' }, h('span', { class: 'section-label' }, 'Details'),
        h('div', { class: 'kv' },
          h('div', null, 'Location'), h('div', { class: 'ell', title: one.path }, one.path),
          one.modified ? [h('div', null, 'Modified'), h('div', null, dateTime(one.modified))] : null)) : null,
      one ? h('div', { class: 'actions' },
        h('button', { class: 'btn accent', onClick: () => this.ev.onOpen(one.path) }, 'Open folder'),
        h('button', { class: 'btn strong', onClick: () => this.ev.onShowInFolder(one.path) }, 'Show in Explorer'),
        h('button', { class: 'btn strong', onClick: () => this.ev.onCopyPath(one.path) }, 'Copy path')) : null);
  }

  render(): void {
    const files = this.files;
    if (files.length === 0) {
      fill(this.el, h('div', { class: 'info-empty' }, 'No file selected'));
      return;
    }
    const paths = files.map((f) => f.path);
    const one = files.length === 1 ? files[0] : null;
    const metas = paths.map((p) => library.get(p));
    const m = metas[0];
    const allFav = metas.every((x) => x.fav);
    const sameStars = metas.every((x) => x.stars === m.stars) ? m.stars : -1;
    const sameLabel = metas.every((x) => x.label === m.label) ? m.label : undefined;
    const info = one ? cachedInfo(one.path) : undefined;

    const kindLine = one
      ? [one.kind[0].toUpperCase() + one.kind.slice(1), codecName(info?.videoCodec ?? info?.audioCodec), info?.durationSec ? clock(info.durationSec) : null]
        .filter(Boolean).join(' · ')
      : 'Changes apply to all selected files';

    const title = h('div', { class: 'info-title' },
      h('div', { style: { flex: '1', minWidth: '0' } },
        h('h2', { class: 'ell', title: one?.name }, one ? one.name : `${files.length} files selected`),
        h('div', { class: 'sub' }, kindLine)),
      h('button', {
        class: 'icon-btn fav-btn', 'aria-pressed': String(allFav), 'aria-label': 'Favourite (F)', title: 'Favourite (F)',
        onClick: () => library.update(paths, (x) => { x.fav = !allFav; }),
      }, allFav ? icon('heartFill', 17) : icon('heart', 17)));

    const stars = h('div', { class: 'star-row' },
      [1, 2, 3, 4, 5].map((n) => h('button', {
        'aria-label': `${n} star${n > 1 ? 's' : ''}`, title: `${n} (key ${n})`,
        onClick: () => library.update(paths, (x) => { x.stars = sameStars === n ? 0 : n; }),
      }, icon('star', 18, { stroke: 1.6, fill: n <= sameStars ? '#F5C04A' : 'none', color: n <= sameStars ? '#F5C04A' : '#6B7280' }))));

    const label = h('div', { class: 'label-row' },
      h('div', { class: 'swatches', role: 'group', 'aria-label': 'Label' },
        LABELS.map((l) => h('button', {
          class: 'swatch', style: { background: l.color }, 'aria-label': `${l.name} label`, title: l.name,
          'aria-pressed': String(sameLabel === l.id),
          onClick: () => library.update(paths, (x) => { x.label = sameLabel === l.id ? null : l.id; }),
        }))),
      h('span', { style: { color: 'var(--text-2)', fontSize: '12.5px' } },
        sameLabel === undefined ? 'Mixed' : labelOf(sameLabel)?.name ?? 'No label'));

    const actions = one ? h('div', { class: 'actions' },
      h('button', { class: 'btn accent', onClick: () => this.ev.onOpen(one.path) }, 'Open'),
      h('button', { class: 'btn strong', onClick: () => this.ev.onShowInFolder(one.path) }, 'Show in folder'),
      h('button', { class: 'btn strong', onClick: () => this.ev.onCopyPath(one.path) }, 'Copy path')) : null;

    if (this.mode === 'notes') {
      fill(this.el, h('div', { class: 'info-title', style: { marginTop: '0' } }, h('div', { style: { flex: '1', minWidth: '0' } },
        h('h2', { class: 'ell', title: one?.name }, one ? one.name : `${files.length} files selected`),
        h('div', { class: 'sub' }, one ? kindLine : 'Select one file to add notes'))),
        one ? this.notesBlock(one, m.notes) : null);
      return;
    }
    // Metadata: small picture beside the name, then rating, label, tags, details.
    const thumb = one && info?.thumb ? h('img', { class: 'meta-thumb', src: info.thumb, alt: '' }) : one ? h('span', { class: 'meta-thumb' }, kindIcon(one.kind, 18)) : null;
    title.prepend(...(thumb ? [thumb] : []));
    title.style.marginTop = '0';
    fill(this.el, title, stars, label,
      this.tagsBlock(paths),
      one ? this.metadataBlock(one) : null,
      actions);
  }

  private tagsBlock(paths: string[]): HTMLElement {
    const metas = paths.map((p) => library.get(p));
    // In bulk mode show tags that every selected file has.
    const shared = metas[0].tags.filter((t) => metas.every((m) => m.tags.includes(t)));
    const input = h('input', {
      class: 'input sm dark', value: this.tagDraft, placeholder: 'Add tag, press Enter', list: 'tag-suggestions',
      onInput: (e: Event) => { this.tagDraft = (e.target as HTMLInputElement).value; },
      onKeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); add(); } },
    });
    const add = () => {
      const tag = this.tagDraft.trim().replace(/^#/, '');
      if (!tag) return;
      this.tagDraft = '';
      library.update(paths, (m) => { if (!m.tags.includes(tag)) m.tags.push(tag); });
      (this.el.querySelector('[list="tag-suggestions"]') as HTMLInputElement | null)?.focus();
    };
    return h('section', { class: 'block', 'aria-label': 'Tags' },
      h('span', { class: 'section-label' }, 'Tags'),
      h('div', { class: 'tag-list' }, shared.map((t) => h('span', { class: 'chip removable' }, '#' + t,
        h('button', {
          'aria-label': `Remove tag ${t}`,
          onClick: () => library.update(paths, (m) => { m.tags = m.tags.filter((x) => x !== t); }),
        }, icon('x', 11, { stroke: 2.4 }))))),
      h('div', { class: 'tag-add' },
        h('label', null, h('span', { class: 'sr-only' }, 'Add a tag'), input),
        h('button', { class: 'btn sm strong', onClick: add }, 'Add')),
      h('datalist', { id: 'tag-suggestions' }, library.allTags().map((t) => h('option', { value: t }))));
  }

  private notesBlock(f: FileEntry, notes: Note[]): HTMLElement {
    const textarea = h('textarea', {
      class: 'dark', rows: '3', placeholder: 'Write a note…', value: this.draft,
      onInput: (e: Event) => { this.draft = (e.target as HTMLTextAreaElement).value; },
    });
    const save = () => {
      const text = this.draft.trim();
      if (!text) return;
      if (this.editing) {
        const id = this.editing;
        library.update([f.path], (m) => {
          const n = m.notes.find((x) => x.id === id);
          if (n) { n.text = text; n.edited = Date.now(); }
        });
      } else {
        library.addNote(f.path, text);
      }
      this.draft = '';
      this.editing = null;
      this.render();
    };
    return h('section', { class: 'block', 'aria-label': 'Notes' },
      h('div', { class: 'row-between' }, h('span', { class: 'section-label' }, 'Notes')),
      notes.length === 0 ? h('div', { class: 'muted', style: { fontSize: '12.5px', padding: '6px 0 4px' } }, 'No notes') : null,
      h('div', { class: 'notes' }, notes.map((n) => h('div', { class: 'note' + (this.editing === n.id ? ' editing' : '') },
        h('div', { class: 'note-head' },
          h('span', { class: 'spacer' }),
          h('button', {
            class: 'icon-btn flat', 'aria-label': 'Edit note', title: 'Edit',
            onClick: () => { this.editing = n.id; this.draft = n.text; this.render(); (this.el.querySelector('textarea') as HTMLTextAreaElement)?.focus(); },
          }, icon('edit', 14)),
          h('button', {
            class: 'icon-btn flat', 'aria-label': 'Delete note', title: 'Delete',
            onClick: async () => {
              if (await confirmDialog('Delete note?', 'This note will be deleted.', 'Delete')) {
                if (this.editing === n.id) { this.editing = null; this.draft = ''; }
                library.update([f.path], (m) => { m.notes = m.notes.filter((x) => x.id !== n.id); });
              }
            },
          }, icon('trash', 14))),
        h('div', { class: 'note-text' }, n.text),
        h('div', { class: 'note-stamp' }, dateTime(n.created) + (n.edited ? ' · edited' : ''))))),
      h('label', { class: 'note-form' }, h('span', null, this.editing ? 'Edit note' : 'Add a note'), textarea),
      h('div', { class: 'note-actions' },
        this.editing ? h('button', { class: 'btn sm strong', onClick: () => { this.editing = null; this.draft = ''; this.render(); } }, 'Cancel') : null,
        h('button', { class: 'btn sm accent', onClick: save }, this.editing ? 'Save changes' : 'Add note')));
  }

  /** Every detail, grouped (Camera, Exposure, Lens, Colour, Video, Audio, Time & place, File…). */
  private metadataBlock(f: FileEntry): HTMLElement {
    if (f.kind === 'other') return this.detailsBlock(f);
    const meta = cachedFull(f.path);
    if (meta === undefined) {
      loadFull(f.path, () => { if (this.files.length === 1 && this.files[0].path === f.path) this.render(); });
      return h('div', null, this.detailsBlock(f), h('div', { class: 'muted', style: { fontSize: '12px', marginTop: '8px' } }, 'Reading all details…'));
    }
    if (!meta) return this.detailsBlock(f);
    const copyText = meta.groups.map((g) => `${g.title}\n${g.rows.map(([k, v]) => `  ${k}: ${v}`).join('\n')}`).join('\n\n');
    return h('section', { class: 'block meta', 'aria-label': 'File details' },
      h('div', { class: 'row-between' },
        h('span', { class: 'section-label' }, 'Details'),
        h('button', { class: 'link-btn', style: { fontSize: '12px' }, onClick: () => void api.copyText(copyText).then(() => toast('Copied all details.')) }, 'Copy all')),
      meta.groups.map((g) => {
        const open = !InfoPanel.closed.has(g.title);
        return h('div', { class: 'meta-group' },
          h('button', {
            class: 'meta-head', 'aria-expanded': String(open),
            onClick: () => { if (open) InfoPanel.closed.add(g.title); else InfoPanel.closed.delete(g.title); this.render(); },
          }, icon(open ? 'chevDown' : 'chevRight', 12, { stroke: 2 }), g.title, h('span', { class: 'muted', style: { marginLeft: 'auto', fontWeight: '400' } }, String(g.rows.length))),
          open ? h('div', { class: 'kv' }, g.rows.map(([k, v]) => [h('div', null, k), h('div', { class: 'ell', title: v }, v)])) : null);
      }),
      !meta.ffprobe && f.kind !== 'image'
        ? h('div', { class: 'notice info', style: { marginTop: '10px' } }, 'FFmpeg not found — fewer details. ',
          h('button', { class: 'link-btn', onClick: () => openFfmpegSetup() }, 'FFmpeg setup'))
        : null,
      h('div', { class: 'muted', style: { fontSize: '11px', marginTop: '8px' } }, `Read from: ${meta.sources.join(', ') || 'file header'}`));
  }

  /** Detail groups the user folded away (kept for the session). "Other tags" starts folded. */
  private static closed = new Set<string>(['Other tags']);

  private detailsBlock(f: FileEntry): HTMLElement {
    const i = cachedInfo(f.path);
    const rotated = i?.rotation === 90 || i?.rotation === 270;
    const w = rotated ? i?.height : i?.width, hh = rotated ? i?.width : i?.height;
    const orientation = w && hh ? (Math.abs(w - hh) / Math.max(w, hh) < 0.05 ? 'Square' : w > hh ? 'Landscape' : 'Portrait') : undefined;
    const rows: Array<[string, string | undefined]> = [
      ['Duration', i?.durationSec ? clock(i.durationSec) : undefined],
      ['Resolution', i?.width && i.height ? `${i.width} × ${i.height}` : undefined],
      ['Frame rate', i?.fps ? `${i.fps} fps${i.variableFrameRate ? ' (variable)' : ''}` : undefined],
      ['Codec', [codecName(i?.videoCodec), codecName(i?.audioCodec)].filter(Boolean).join(' / ') || undefined],
      ['Rotation flag', i?.rotation ? `${i.rotation}°` : undefined],
      ['Orientation', orientation],
      ['Size', bytes(f.size)],
      ['Recorded', i?.creationTime ? dateTime(i.creationTime) : undefined],
      ['Created', dateTime(f.created)],
      ['Modified', dateTime(f.modified)],
      ['Folder', f.folder],
    ];
    return h('section', { class: 'block', 'aria-label': 'File details' },
      h('span', { class: 'section-label' }, 'Details'),
      h('div', { class: 'kv' }, rows.filter(([, v]) => v).map(([k, v]) => [h('div', null, k), h('div', { class: 'ell', title: v }, v!)])));
  }
}
