// Help › Playback Setup…. Like FFmpeg Setup: the patented playback part is not
// included; the user downloads Electron's own package from Electron's page and Media Edit takes only the playback
// file out of it, after checking it is Electron's original. Undo puts the patent-free file back.
import { api } from '../../api.js';
import { confirmDialog, openModal, toast } from '../../components/modal.js';
import { h } from '../../lib/dom.js';
import { pack, refreshPack, setPack } from '../../lib/pack-state.js';
import type { PackStatus } from '../../../shared/playback-pack.js';

const OFFERED = 'visai.playbackSetupOffered';

function statusLine(s: PackStatus | null): HTMLElement {
  if (!s) return h('div', { class: 'notice warn' }, 'Could not read what this copy of Media Edit plays.');
  if (s.dev) return h('div', { class: 'notice info' }, 'Everything plays (run from the project folder).');
  if (s.restartNeeded) return h('div', { class: 'notice info' }, 'Done · restart needed.');
  if (s.state === 'full') return h('div', { class: 'notice info' }, 'Playback pack installed.');
  if (s.windowsSound) return h('div', { class: 'notice info' }, 'MP4, MOV and phone videos play with sound through Windows. The Playback pack is optional.');
  return h('div', { class: 'notice warn' }, 'Playback pack not installed: MP4, MOV, phone videos and AAC do not play properly.');
}

export function openPlaybackSetup(): void {
  const status = h('div', null, statusLine(pack()));
  const buttons = h('div', { class: 'row', style: { gap: '8px', flexWrap: 'wrap', marginTop: '10px' } });
  const redraw = () => {
    const s = pack();
    status.replaceChildren(statusLine(s));
    buttons.replaceChildren(...(!s || s.dev ? [] : [
      s.state !== 'full' && !s.restartNeeded ? h('button', { class: 'btn', title: `${s.pageUrl} · under Assets, download ${s.zipName} (about 150 MB)`, onClick: () => void api.packOpenPage() }, 'Open Electron\'s page') : null,
      s.state !== 'full' && !s.restartNeeded ? h('button', { class: 'btn accent', title: `Pick ${s.zipName}. It is checked against Electron's own fingerprint; only the playback file is taken out. Windows asks for an administrator OK.`, onClick: () => void install() }, 'Choose the downloaded file…') : null,
      s.restartNeeded ? h('button', { class: 'btn accent', onClick: () => void api.appRestart() }, 'Start Media Edit again') : null,
      s.canRemove && !s.restartNeeded ? h('button', { class: 'btn', title: 'Puts the patent-free playback file back (from the next start)', onClick: () => void remove() }, 'Remove the Playback pack…') : null,
    ].filter((x): x is HTMLButtonElement => !!x)));
  };
  const install = async () => {
    const r = await api.packInstall();
    if (r.cancelled) return;
    setPack(r.status);
    if (!r.ok) { toast(r.error ?? 'The Playback pack could not be installed.', 6000); return; }
    redraw();
  };
  const remove = async () => {
    if (!await confirmDialog('Remove the Playback pack?', 'MP4, MOV and phone videos will not play properly from the next start.', 'Remove')) return;
    const r = await api.packRemove();
    setPack(r.status);
    if (!r.ok) toast(r.error ?? 'The Playback pack could not be removed.', 6000);
    redraw();
  };
  const s = pack();
  const content = h('div', null,
    status,
    s && !s.dev && s.state !== 'full' ? h('div', { class: 'muted', style: { fontSize: '12px', marginTop: '8px' } }, 'File: ', h('span', { class: 'mono' }, s.zipName)) : null,
    buttons);
  redraw();
  openModal('Playback setup', content, (close) => [h('button', { class: 'btn accent', onClick: close }, 'Done')]);
}

/** At start: offered once per Electron version when the pack is not installed and Windows cannot play AAC here (Help › Playback Setup any time). */
export async function offerPlaybackSetup(): Promise<void> {
  const s = await refreshPack();
  if (!s || s.dev || s.state === 'full' || s.windowsSound) return;
  let seen: string | null = null;
  try { seen = localStorage.getItem(OFFERED); } catch { /* shown again next time */ }
  if (seen === s.electron) return;
  try { localStorage.setItem(OFFERED, s.electron); } catch { /* shown again next time */ }
  openPlaybackSetup();
}
