// Turn copies: "how the user know, which angle is rotate in which direction?" —
// no angles to work out: each chosen video shows the same picture four ways (as it is, turned right, upside down,
// turned left) and the user clicks the one that looks right. Copies are made in a "Turned copies" folder next to the
// videos; the originals are not changed. "As it is" makes no copy.
import { api } from '../../api.js';
import { openModal, toast } from '../../components/modal.js';
import { h, fill } from '../../lib/dom.js';
import { cachedInfo, requestInfo } from '../../lib/media-info.js';
import type { FileEntry } from '../../../shared/types.js';

type Turn = 0 | 90 | 180 | 270;
const CHOICES: Array<[Turn, string]> = [[0, 'As it is'], [90, 'Turned right'], [180, 'Upside down'], [270, 'Turned left']];
const FOLDER = 'Turned copies';

const gb = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`);

/** Opens the window for these videos; `done` gets the folders made (to show them). */
export function openTurnCopies(files: readonly FileEntry[], done: (folders: string[]) => void): void {
  const videos = files.filter((f) => f.kind === 'video').slice(0, 500);
  if (!videos.length) { toast('Choose one or more videos first.', 2200); return; }
  const turn = new Map<string, Turn>(videos.map((f) => [f.path, 0]));
  const tiles = new Map<string, HTMLElement[]>();
  const summary = h('p', { class: 'muted tc-summary' });
  const make = h('button', { class: 'btn accent' }, 'Make copies') as HTMLButtonElement;
  const cancel = h('button', { class: 'btn' }, 'Cancel') as HTMLButtonElement;

  const refresh = () => {
    for (const f of videos) tiles.get(f.path)?.forEach((t, i) => t.classList.toggle('on', CHOICES[i][0] === turn.get(f.path)));
    const chosen = videos.filter((f) => turn.get(f.path));
    const bytes = chosen.reduce((a, f) => a + f.size, 0);
    summary.textContent = chosen.length
      ? `${chosen.length} cop${chosen.length === 1 ? 'y' : 'ies'} · about ${gb(bytes)}`
      : '';
    make.disabled = !chosen.length;
  };
  const setAll = (t: Turn) => { for (const f of videos) turn.set(f.path, t); refresh(); };

  const row = (f: FileEntry) => {
    const pics: HTMLImageElement[] = [];
    const cells = CHOICES.map(([t, label]) => {
      const img = h('img', { alt: '', draggable: 'false', style: { transform: `rotate(${t}deg)` } }) as HTMLImageElement;
      pics.push(img);
      return h('button', { class: 'tc-tile', type: 'button', title: label, 'aria-label': `${f.name}: ${label}`,
        onClick: () => { turn.set(f.path, t); refresh(); } },
      h('span', { class: 'tc-pic' }, img), h('span', { class: 'tc-label' }, label));
    });
    tiles.set(f.path, cells);
    // The picture as the gallery shows it (the video's own turn already applied).
    const show = (url?: string) => { if (url) for (const p of pics) p.src = url; };
    const known = cachedInfo(f.path)?.thumb;
    if (known) show(known); else requestInfo(f, (i) => show(i.thumb));
    return h('div', { class: 'tc-row' },
      h('div', { class: 'tc-name', title: f.path }, f.name,
        h('button', { class: 'linkish tc-all', type: 'button', title: 'The choice of this video for every video in the list',
          onClick: () => setAll(turn.get(f.path) ?? 0) }, 'Use this for all')),
      h('div', { class: 'tc-tiles' }, cells));
  };

  const list = h('div', { class: 'tc-list' }, videos.map(row));
  const body = h('div', { class: 'tc' }, list, summary);
  let busy = false;
  const m = openModal('Turn copies', body, (close) => {
    // One handler per button, replaced as the window changes (a second listener would start the copying again).
    cancel.onclick = () => { if (busy) void api.turnCopiesCancel(); else close(); };
    make.onclick = () => void run(close);
    return [cancel, make];
  }, () => !busy);
  m.body.closest('.modal')?.classList.add('tc-modal');
  refresh();

  const run = async (close: () => void) => {
    const items = videos.filter((f) => turn.get(f.path)).map((f) => ({ path: f.path, cw: turn.get(f.path) as 90 | 180 | 270 }));
    if (!items.length) return;
    busy = true;
    make.disabled = true;
    cancel.textContent = 'Stop';
    const bar = h('i', { style: { width: '0%' } }), text = h('p', { 'aria-live': 'polite' }, 'Starting…');
    fill(body, h('span', { class: 'vt-scene-bar snap-bar' }, bar), text);
    const off = api.onTurnCopiesProgress((d, t, name) => { bar.style.width = `${t ? Math.round((d / t) * 100) : 0}%`; text.textContent = `Copying ${name}…`; });
    const r = await api.turnCopiesStart(items).catch((e: Error) => ({ made: [], failed: [], cancelled: false, folders: [], error: e.message }));
    off();
    busy = false;
    cancel.textContent = 'Close';
    cancel.onclick = close;
    if (r.error) { fill(body, h('p', null, r.error)); return; }
    fill(body,
      h('p', null, `${r.made.length} turned cop${r.made.length === 1 ? 'y' : 'ies'} made${r.cancelled ? ' (stopped)' : ''}.`),
      r.failed.length ? h('div', null, h('p', null, `${r.failed.length} could not be made:`),
        h('ul', { class: 'tc-failed' }, r.failed.slice(0, 20).map((x) => h('li', null, `${x.name}: ${x.why}`)))) : null,
      r.folders.length ? h('p', { class: 'muted' }, r.folders.length === 1 ? r.folders[0] : `${r.folders.length} folders named “${FOLDER}”`) : null);
    if (r.folders.length) {
      make.disabled = false;
      make.textContent = 'Show the copies';
      make.onclick = () => { close(); done(r.folders); };
    } else make.style.display = 'none';
  };
}
