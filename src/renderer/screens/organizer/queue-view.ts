// The Export screen as one queue, like a media encoder's
// queue: a toolbar (add source, add output, remove, duplicate; items processed, stop, start), and one table —
// Format, Preset, Output File, Status — grouped by source file. An output waits as Ready until Start; then the same
// row shows Waiting, its progress, and Done. Jobs sent from the Video tool, Multicam and the Audio tool show too. A
// choice of format, preset or settings goes to every selected output row.
import { backButton } from '../../components/back-button.js';
import { keysOf } from '../../lib/shortcuts.js';
import { FORMATS, formatDef, type FormatId } from '../../../core/encode/formats.js';
import { firstPreset } from '../../../core/encode/presets.js';
import type { ExportItem, ExportRequest, FileEntry } from '../../../shared/types.js';
import { kindOf } from '../../../shared/media-types.js';
import { exportNeeds, unsupportedReason } from '../../../services/ffmpeg/needs.js';
import { api } from '../../api.js';
import { showContextMenu } from '../../components/context-menu.js';
import { toast } from '../../components/modal.js';
import { icon, type IconName } from '../../icons/icons.js';
import { fill, h } from '../../lib/dom.js';
import { exportItems } from '../../lib/export-queue.js';
import { ffmpeg } from '../../lib/ffmpeg-state.js';
import { saveFolderNow } from '../../lib/save-folder.js';
import { openFfmpegSetup } from '../settings/ffmpeg-setup.js';
import { addOutput, factsOf, outputsOf, presetMenu, requestsFor, setOutput, type Output } from './encode-state.js';
import { openEncodeSettings } from './encode-window.js';
import { redoRemove, removeRows, undoRemove, type RemoveCtx } from './queue-remove.js';

export interface QueueHost { files(): FileEntry[]; add(files: FileEntry[]): void; remove(path: string): void; clear(): void; back(): void }

const STATUS: Record<ExportItem['status'], string> = { waiting: 'Waiting', running: 'Encoding', done: 'Done', failed: 'Failed', cancelled: 'Stopped' };
const nameOf = (p: string) => p.split(/[\\/]/).pop() ?? p;
const folderOf = (p: string) => p.slice(0, Math.max(0, p.length - nameOf(p).length - 1));
const sep = (p: string) => (p.includes('\\') ? '\\' : '/');

/**
 * Selected rows ("f:<path>" a file's header, "o:<id>" an output not started, "j:<id>" a job): click one, Ctrl+click
 * to add or take away, Shift+click for a run. Kept, with the folded files, while the screen redraws.
 */
const selected = new Set<string>();
let anchor = '';
/** The rows in the order shown (for Shift+click). */
let order: string[] = [];
const folded = new Set<string>();
let redraw: () => void = () => undefined;
let removeCtx: (() => RemoveCtx) | null = null;

function pick(key: string, e: MouseEvent): void {
  if (e.shiftKey && anchor && order.includes(anchor)) {
    const [a, b] = [order.indexOf(anchor), order.indexOf(key)].sort((x, y) => x - y);
    if (!(e.ctrlKey || e.metaKey)) selected.clear();
    for (const k of order.slice(a, b + 1)) selected.add(k);
  } else if (e.ctrlKey || e.metaKey) {
    if (selected.has(key)) selected.delete(key); else selected.add(key);
    anchor = key;
  } else {
    selected.clear();
    selected.add(key);
    anchor = key;
  }
  redraw();
}

/** Removes these rows (asks when it matters), then clears the selection. */
function removeKeys(keys: string[]): void {
  if (!removeCtx || !keys.length) return;
  void removeRows(keys, removeCtx()).then((done) => { if (done) { selected.clear(); anchor = ''; redraw(); } });
}

/** The Export queue's keys while it is shown: Delete removes the selected rows, Ctrl+Z / Ctrl+Y undo and redo that. */
export function queueKey(e: KeyboardEvent): boolean {
  if (!removeCtx) return false;
  const ctrl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (ctrl && !e.shiftKey && k === 'z') { void undoRemove(removeCtx()).then((ok) => { if (!ok) toast('Nothing to undo.', 1400); }); return true; }
  if (ctrl && (k === 'y' || (e.shiftKey && k === 'z'))) { void redoRemove(removeCtx()).then((ok) => { if (!ok) toast('Nothing to redo.', 1400); }); return true; }
  if (!ctrl && e.key === 'Delete' && selected.size) { removeKeys([...selected]); return true; }
  return false;
}

/** The × at the end of a row (or the file's header). */
function removeCell(key: string, label: string): HTMLElement {
  return h('td', { class: 'q-x' }, h('button', {
    class: 'icon-btn sm', 'aria-label': label, title: label,
    onClick: (e: MouseEvent) => { e.stopPropagation(); removeKeys([key]); },
  }, icon('x', 13)));
}
const saveFolderChanged = () => redraw();

function cannot(f: FileEntry, o: Output): string | null {
  const ff = ffmpeg();
  if (!ff.found) return null;
  const r: Pick<ExportRequest, 'kind' | 'segments' | 'format' | 'fadeIn' | 'fadeOut' | 'volume' | 'mute' | 'rotate' | 'encode'> =
    { kind: 'encode', segments: [], format: 'same', fadeIn: 0, fadeOut: 0, volume: 1, mute: false, rotate: 0, encode: o.settings };
  return unsupportedReason(exportNeeds(r, true, false, true, '', f.kind === 'video'), ff.caps);
}

/** A path picked in the dialog as a file entry (videos and sound files only). */
export function entryFor(path: string): FileEntry | null {
  const name = nameOf(path), kind = kindOf(name);
  if (kind !== 'video' && kind !== 'audio') return null;
  return { name, path, folder: folderOf(path), kind, ext: /\.[^.]+$/.exec(name)?.[0] ?? '', size: 0, modified: 0, created: 0 };
}

export function queueView(host: QueueHost): HTMLElement {
  const el = h('div', { class: 'export-screen q-screen' });
  const asked = new Set<string>();
  redraw = () => { if (el.isConnected || !el.childElementCount) draw(); };
  removeCtx = () => ({ files: host.files(), jobs: exportItems(), add: host.add, remove: host.remove, redraw });
  /** Right-click a row: Remove (the selected rows) or every row of its file. */
  const rowMenu = (e: MouseEvent, key: string, src: string) => {
    e.preventDefault();
    if (!selected.has(key)) { selected.clear(); selected.add(key); anchor = key; draw(); }
    const n = selected.size, name = nameOf(src);
    showContextMenu(e, [
      { label: n > 1 ? `Remove ${n} rows…` : 'Remove', keys: 'Delete', run: () => removeKeys([...selected]) },
      { label: `Remove all of ${name}…`, run: () => removeKeys([`f:${src}`]) },
    ]);
  };

  const draw = () => {
    const files = host.files(), jobs = exportItems(), ff = ffmpeg();
    for (const f of files) if (!asked.has(f.path)) { asked.add(f.path); void factsOf(f).then(redraw); }
    const pending = files.flatMap((f) => outputsOf(f).map((o) => ({ f, o })));
    const processed = jobs.filter((j) => j.status === 'done' || j.status === 'failed' || j.status === 'cancelled').length;
    const total = jobs.length + pending.length;
    const active = jobs.some((j) => j.status === 'running' || j.status === 'waiting');
    const blocked = pending.some(({ f, o }) => cannot(f, o));
    // Rows that are gone (finished elsewhere, removed) leave the selection.
    const shown = new Set([...files.flatMap((f) => [`f:${f.path}`, ...outputsOf(f).map((o) => `o:${o.id}`)]), ...jobs.flatMap((j) => [`j:${j.id}`, `f:${j.source}`])]);
    for (const k of [...selected]) if (!shown.has(k)) selected.delete(k);
    const sel = selection(files, jobs);
    // Sources in order: files waiting to start first, then the files of jobs, newest first.
    const sources = [...files.map((f) => f.path), ...[...jobs].sort((a, b) => b.added - a.added).map((j) => j.source)].filter((p, i, a) => a.indexOf(p) === i);
    const tool = (glyph: IconName, label: string, run: () => void, disabled = false) =>
      h('button', { class: 'icon-btn q-tool', 'aria-label': label, title: label, disabled, onClick: run }, icon(glyph, 16));
    fill(el,
      h('div', { class: 'q-tabs' },
        backButton('the gallery', 'export.back', host.back, 'sm'),
        h('div', { class: 'q-tab', 'aria-current': 'page' }, 'Queue',
          h('button', { class: 'icon-btn sm', 'aria-label': 'Queue menu', title: 'Queue menu', onClick: (e: MouseEvent) => showContextMenu(e, [
            { label: 'Clear finished', disabled: !processed, run: () => void api.exportClearFinished() },
            { label: 'Back to the gallery', keys: keysOf('export.back'), run: host.back }]) }, icon('list', 13))),
        h('span', { class: 'spacer' })),
      h('div', { class: 'q-bar' },
        tool('plus', 'Add source', () => void addSources(host)),
        tool('addOutput', 'Add output', () => { if (sel.file) { addOutput(sel.file); draw(); } }, !sel.file),
        tool('minus', selected.size > 1 ? `Remove ${selected.size} rows (Delete)` : 'Remove (Delete)', () => removeKeys([...selected]), !selected.size),
        tool('copy', 'Duplicate', () => { if (sel.output) { addOutput(sel.output.f, sel.output.o); draw(); } }, !sel.output),
        h('span', { class: 'spacer' }),
        h('span', { class: 'q-count' }, `${processed} of ${total} item${total === 1 ? '' : 's'} processed`),
        tool('stop', 'Stop the queue', () => { for (const j of jobs) if (j.status === 'running' || j.status === 'waiting') void api.exportCancel(j.id); }, !active),
        ff.found
          ? h('button', { class: 'icon-btn q-tool q-start', 'aria-label': 'Start queue', title: blocked ? 'An output cannot be made by your FFmpeg' : 'Start queue', disabled: !pending.length || blocked, onClick: () => void start(host) }, icon('play', 18))
          : h('button', { class: 'btn sm accent', onClick: () => openFfmpegSetup() }, 'Install FFmpeg to export')),
      h('div', { class: 'q-scroll' }, h('table', { class: 'q-table' },
        h('thead', null, h('tr', null, h('th', null, 'Format'), h('th', null, 'Preset'), h('th', null, 'Output File'), h('th', null, 'Status'), h('th', { class: 'q-x' }))),
        h('tbody', null, rows(sources, files, jobs)))),
      sources.length ? null : h('div', { class: 'q-empty muted' }, 'No sources yet.'));
  };

  const rows = (sources: string[], files: FileEntry[], jobs: ExportItem[]): HTMLElement[] => {
    order = [];
    return sources.flatMap((src) => groupRows(src, files.find((f) => f.path === src), jobs.filter((j) => j.source === src)));
  };

  const groupRows = (src: string, f: FileEntry | undefined, jobs: ExportItem[]): HTMLElement[] => {
    const open = !folded.has(src), key = `f:${src}`;
    order.push(key);
    const head = h('tr', { class: 'q-group' + (selected.has(key) ? ' sel' : ''), onClick: (e: MouseEvent) => pick(key, e), onContextmenu: (e: MouseEvent) => rowMenu(e, key, src) },
      h('td', { colSpan: 4 },
        h('button', { class: 'q-fold', 'aria-label': open ? 'Fold' : 'Unfold', onClick: (e: MouseEvent) => { e.stopPropagation(); if (open) folded.add(src); else folded.delete(src); draw(); } }, icon(open ? 'chevDown' : 'chevRight', 14)),
        icon(kindOf(nameOf(src)) === 'audio' ? 'audio' : 'video', 15), h('span', { class: 'q-src', title: src }, nameOf(src))),
      removeCell(key, `Remove all rows of ${nameOf(src)}…`));
    if (!open) return [head];
    return [head, ...[...jobs].sort((a, b) => a.id - b.id).map(jobRow), ...(f ? outputsOf(f).map((o) => outputRow(f, o)) : [])];
  };

  /**
   * New settings for an output: with several output rows selected and this one among them, every selected row
   * gets them (a sound file only takes a sound format); otherwise this row alone.
   */
  const applySettings = (f: FileEntry, o: Output, settings: Output['settings']) => {
    const keys = selected.has(`o:${o.id}`) ? [...selected].filter((k) => k.startsWith('o:')) : [];
    const targets = keys.length > 1
      ? host.files().flatMap((x) => outputsOf(x).filter((y) => keys.includes(`o:${y.id}`)).map((y) => ({ f: x, o: y })))
      : [{ f, o }];
    let skipped = 0;
    for (const t of targets) {
      if (t.f.kind === 'audio' && formatDef(settings.format).kind !== 'audio') { skipped++; continue; }
      setOutput(t.f, t.o.id, { settings: structuredClone(settings) });
    }
    if (targets.length > 1) toast(`${targets.length - skipped} outputs set to ${formatDef(settings.format).label} · ${settings.preset}.${skipped ? ` ${skipped} sound file${skipped === 1 ? '' : 's'} kept theirs.` : ''}`, 2600);
    draw();
  };

  const outputRow = (f: FileEntry, o: Output) => {
    const def = formatDef(o.settings.format), why = cannot(f, o), key = `o:${o.id}`;
    const edit = () => openEncodeSettings(f, o, (next) => { setOutput(f, o.id, { name: next.name }); applySettings(f, o, next.settings); });
    const dir = o.dir || saveFolderNow(saveFolderChanged) || f.folder, folder = def.kind === 'sequence' && o.settings.video.sequence;
    const out = `${dir}${sep(dir)}${o.name}${folder ? sep(dir) : def.ext}`;
    // Save As: where this output goes, and its name.
    const saveAs = async () => {
      const p = await api.pickSavePath(`${dir}${sep(dir)}${o.name}${folder ? '' : def.ext}`, folder ? '' : def.ext);
      if (!p) return;
      const name = folder ? nameOf(p) : nameOf(p).replace(new RegExp(`\\${def.ext}$`, 'i'), '');
      setOutput(f, o.id, { dir: folderOf(p), name: name || o.name });
      draw();
    };
    const menu = (e: MouseEvent, items: Array<{ label: string; run: () => void }>) => { e.stopPropagation(); showContextMenu(e, items); };
    order.push(key);
    return h('tr', { class: 'q-row' + (selected.has(key) ? ' sel' : ''), onClick: (e: MouseEvent) => pick(key, e), onDblclick: edit, onContextmenu: (e: MouseEvent) => rowMenu(e, key, f.path) },
      h('td', null, h('span', { class: 'q-cell' },
        h('button', { class: 'q-dd', 'aria-label': 'Choose format', onClick: (e: MouseEvent) => menu(e, FORMATS.filter((x) => f.kind === 'video' || x.kind === 'audio')
          .map((x) => ({ label: x.label, run: () => applySettings(f, o, firstPreset(x.id as FormatId)) }))) }, icon('chevDown', 13)),
        h('button', { class: 'q-link', onClick: (e: MouseEvent) => { e.stopPropagation(); edit(); } }, def.label))),
      h('td', null, h('span', { class: 'q-cell' },
        h('button', { class: 'q-dd', 'aria-label': 'Choose preset', onClick: (e: MouseEvent) => menu(e, presetMenu(o.settings.format)
          .map((p) => ({ label: p.preset, run: () => applySettings(f, o, p) }))) }, icon('chevDown', 13)),
        h('button', { class: 'q-link', onClick: (e: MouseEvent) => { e.stopPropagation(); edit(); } }, o.settings.preset))),
      h('td', { class: 'q-out' },
        h('button', { class: 'q-link', title: `${out} (Save as…)`, onClick: (e: MouseEvent) => { e.stopPropagation(); void saveAs(); } }, out)),
      h('td', null, why ? h('span', { class: 'q-bad', title: why }, 'Cannot export') : 'Ready'),
      removeCell(key, 'Remove this output'));
  };

  const jobRow = (j: ExportItem) => {
    const key = `j:${j.id}`, pct = Math.round(j.progress * 100);
    order.push(key);
    return h('tr', { class: `q-row q-job ${j.status}` + (selected.has(key) ? ' sel' : ''), onClick: (e: MouseEvent) => pick(key, e), onContextmenu: (e: MouseEvent) => rowMenu(e, key, j.source) },
      h('td', null, h('span', { class: 'q-cell q-plain' }, j.formatName ?? j.format.split(' · ').slice(0, 2).join(' · '))),
      h('td', null, h('span', { class: 'q-cell q-plain' }, j.preset ?? j.label.split(' · ')[0])),
      h('td', { class: 'q-out' }, j.status === 'done'
        ? h('button', { class: 'q-link', title: 'Show in folder', onClick: (e: MouseEvent) => { e.stopPropagation(); void api.showInFolder(j.outPath); } }, j.outPath)
        : h('span', { class: 'q-plain', title: j.outPath }, j.outPath)),
      h('td', null, j.status === 'running'
        ? h('div', { class: 'eq-progress', role: 'progressbar', 'aria-valuenow': String(pct), 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-label': `Encoding ${pct}%` },
          h('span', { style: { width: `${pct}%` } }), h('b', null, `${pct}%`))
        : h('span', { class: j.status === 'failed' ? 'q-bad' : '', title: j.error ?? '' }, STATUS[j.status])),
      removeCell(key, j.status === 'running' ? 'Stop and remove…' : j.status === 'waiting' ? 'Remove (not made)…' : 'Remove from the list (the file stays)'));
  };

  draw();
  return el;
}

/** The one selected row (Add output and Duplicate work on one). */
function selection(files: FileEntry[], jobs: ExportItem[]): { file?: FileEntry; output?: { f: FileEntry; o: Output }; job?: ExportItem } {
  if (selected.size !== 1) return {};
  const one = [...selected][0];
  if (one.startsWith('f:')) return { file: files.find((f) => f.path === one.slice(2)) };
  if (one.startsWith('j:')) return { job: jobs.find((j) => j.id === Number(one.slice(2))) };
  for (const f of files) for (const o of outputsOf(f)) if (one === `o:${o.id}`) return { file: f, output: { f, o } };
  return {};
}

async function addSources(host: QueueHost): Promise<void> {
  const picked = (await api.pickMediaFiles('Add source (videos and sound files)')).map(entryFor).filter((x): x is FileEntry => !!x);
  if (picked.length) host.add(picked);
}

/** Every waiting output goes to the export queue; they then show there as jobs. */
async function start(host: QueueHost): Promise<void> {
  const r = await api.exportAdd(await requestsFor(host.files()));
  if (r.error) toast(r.error, 4000);
  if (r.items.length) { host.clear(); selected.clear(); anchor = ''; }
}
