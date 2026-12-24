// Snapshot all: a picture of every In / Out clip and marker of the opened video, in
// order, named with the frame number, in a new folder. The window says how many and about how big before anything is
// saved; the video itself is only read.
import { snapshotNames, snapshotPoints, seekTimeOf, type SnapChoice, type SnapPiece, type SnapWhich } from '../../../core/edit/snapshot-plan.js';
import { api } from '../../api.js';
import { openModal, toast } from '../../components/modal.js';
import { h, fill } from '../../lib/dom.js';
import { plural } from '../../lib/format.js';
import { ffmpeg } from '../../lib/ffmpeg-state.js';
import { openFfmpegSetup } from '../settings/ffmpeg-setup.js';

export interface SnapshotHost {
  path: string; fps: number; width: number; height: number;
  /** The clips: the ticked In / Out parts, else the opened video's pieces on the timeline; which of the two. */
  spans: Array<{ from: number; to: number }>;
  fromParts: boolean;
  /** Marker places, in seconds of the file. */
  markers: number[];
  pieces: SnapPiece[];
}

const KEY = 'vo.snapshotAll';
/** About how big one JPEG is, per pixel (bytes; measured on 4K camera files, with room to spare). */
const BYTES_PER_PIXEL = 0.25;

function prefs(): SnapChoice {
  const d: SnapChoice = { clips: true, markers: true, which: 'in' };
  try { return { ...d, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<SnapChoice>) }; } catch { return d; }
}
const sizeText = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`);

export function openSnapshotAll(host: SnapshotHost): void {
  if (!ffmpeg().found) { openFfmpegSetup(); return; }
  if (!host.spans.length && !host.markers.length) { toast('Nothing to save: no In / Out clips or markers.', 3200); return; }
  const c = prefs(), cut = Math.max(host.path.lastIndexOf('\\'), host.path.lastIndexOf('/'));
  const sep = host.path[cut] ?? '\\', base = host.path.slice(cut + 1).replace(/\.[^.]+$/, ''), folderName = `${base} snapshots`;
  let parent = host.path.slice(0, cut);
  const plan = () => snapshotPoints(host.spans, host.markers, host.pieces, host.fps, c);
  const bytes = (n: number) => n * host.width * host.height * BYTES_PER_PIXEL;
  const body = h('div', { class: 'ste' });
  const save = h('button', { class: 'btn accent' }) as HTMLButtonElement;
  const close0 = h('button', { class: 'btn' }, 'Cancel') as HTMLButtonElement;
  const tick = (label: string, on: boolean, disabled: boolean, set: (v: boolean) => void) => h('label', { class: 'fp-check' },
    h('input', { type: 'checkbox', checked: on, disabled, onChange: (e: Event) => { set((e.target as HTMLInputElement).checked); render(); } }), label);
  const render = () => {
    const p = plan(), n = p.points.length, names = snapshotNames(base, p.points);
    save.textContent = n ? `Save ${plural(n, 'picture')}` : 'Save';
    save.disabled = !n;
    fill(body,
      tick(`${host.fromParts ? 'In / Out clips' : 'Shots on the timeline'} (${host.spans.length})`, c.clips && !!host.spans.length, !host.spans.length, (v) => { c.clips = v; }),
      c.clips && host.spans.length ? h('label', { class: 'ai-row' }, h('span', null, 'Which frame'), h('select', { class: 'select sm', onChange: (e: Event) => { c.which = (e.target as HTMLSelectElement).value as SnapWhich; render(); } },
        ([['in', 'First frame (In)'], ['both', 'First and last (In and Out)'], ['middle', 'Middle of the clip']] as Array<[SnapWhich, string]>).map(([v, t]) => h('option', { value: v, selected: v === c.which }, t)))) : null,
      tick(`Markers (${host.markers.length})`, c.markers && !!host.markers.length, !host.markers.length, (v) => { c.markers = v; }),
      h('div', { class: 'row-between' }, h('span', { class: 'muted snap-where', title: parent + sep + folderName }, `Folder: ${parent}${sep}${folderName}`),
        h('button', { class: 'btn sm', onClick: () => void api.pickFolder().then((f) => { if (f) { parent = f; render(); } }) }, 'Change…')),
      n ? h('p', { title: `Named like ${names[0]}` }, `${plural(n, 'picture')}, about ${sizeText(bytes(n))}`) : null,
      p.left ? h('p', { class: 'muted' }, `${p.left} left out: not on the opened video.`) : null);
  };
  render();
  let busy = false;
  const m = openModal('Snapshot all', body, (close) => {
    close0.addEventListener('click', () => { if (busy) void api.snapshotsCancel(); else close(); });
    save.addEventListener('click', () => void run(close));
    return [close0, save];
  });
  m.body.closest('.modal')?.classList.add('ai-modal');
  // Closing the window while saving stops the saving.
  const watch = new MutationObserver(() => { if (!document.body.contains(body)) { watch.disconnect(); if (busy) void api.snapshotsCancel(); } });
  watch.observe(document.body, { childList: true });

  const run = async (close: () => void) => {
    const p = plan().points, names = snapshotNames(base, p);
    if (!p.length) return;
    try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* kept for next time only when it can be */ }
    busy = true;
    save.disabled = true;
    close0.textContent = 'Stop';
    const bar = h('i', { style: { width: '0%' } }), text = h('p', { 'aria-live': 'polite' }, `Saving 0 of ${p.length}…`);
    fill(body, h('span', { class: 'vt-scene-bar snap-bar' }, bar), text);
    api.onSnapshotsProgress((d, t) => { if (!busy) return; bar.style.width = `${Math.round((d / t) * 100)}%`; text.textContent = `Saving ${d} of ${t}…`; });
    const r = await api.snapshotsSave(host.path, parent, folderName, p.map((x, i) => ({ t: seekTimeOf(x.frame, host.fps), name: names[i] })), bytes(p.length))
      .catch((e: Error) => ({ saved: 0, failed: [] as string[], cancelled: false, error: e.message, folder: undefined as string | undefined }));
    busy = false;
    close0.textContent = 'Close';
    close0.onclick = close;
    if (r.error) { fill(body, h('p', null, r.error)); return; }
    const folder = r.folder;
    fill(body, h('p', null, r.cancelled ? `Stopped. ${plural(r.saved, 'picture')} saved.` : `${plural(r.saved, 'picture')} saved.`),
      r.failed.length ? h('p', null, `${plural(r.failed.length, 'picture')} could not be saved: ${r.failed.slice(0, 3).join(', ')}${r.failed.length > 3 ? '…' : ''}`) : null,
      folder ? h('p', { class: 'muted snap-where', title: folder }, folder) : null);
    if (folder) { save.disabled = false; save.textContent = 'Show folder'; save.onclick = (e) => { e.stopImmediatePropagation(); void api.showInFolder(folder); }; } else save.style.display = 'none';
  };
}
