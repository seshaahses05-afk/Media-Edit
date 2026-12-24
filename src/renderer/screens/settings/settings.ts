// Settings: label names, FFmpeg location and Performance (Light mode for weak PCs).
import { api } from '../../api.js';
import { confirmDialog, openModal, toast } from '../../components/modal.js';
import { h } from '../../lib/dom.js';
import { ffmpeg } from '../../lib/ffmpeg-state.js';
import { LABELS } from '../../lib/library.js';
import { openFfmpegSetup } from './ffmpeg-setup.js';
import { perf, refreshPerf } from '../../lib/perf.js';
import type { LightChoice } from '../../../core/perf/light.js';

export function openSettings(onChange: () => void): void {
  const inputs = LABELS.map((l) => h('input', { class: 'input sm dark', value: l.name, 'aria-label': `Name for ${l.color} label` }));
  const s = ffmpeg();



  const winLabel = h('div', { class: 'section-label hidden', style: { margin: '18px 0 8px' } }, 'Windows');
  // Video pictures in File Explorer: videos Windows cannot read (10-bit or 4:2:2 camera clips, MXF) get a picture
  // made with FFmpeg; off: Explorer as before. Only when the installer added it.
  const picBox = h('input', { type: 'checkbox', disabled: true, 'aria-label': 'File pictures in File Explorer' }) as HTMLInputElement;
  const picRow = h('label', { class: 'radio hidden', title: 'In File Explorer: sound files show their waveform, PDF files their first page, and videos and images Windows cannot read (such as 10-bit camera clips, MXF, PSD) their picture, made with FFmpeg. The files are only read.' },
    picBox, 'File pictures in File Explorer');
  let picWas = false;
  void api.explorerPicturesGet().then((st) => {
    if (!st.available) return;
    picWas = st.on;
    picBox.checked = st.on;
    picBox.disabled = false;
    picRow.classList.remove('hidden');
    winLabel.classList.remove('hidden');
  }).catch(() => undefined);

  // Light mode: Auto follows the PC (weak = 4 GB or less, or 4 threads or fewer); On / Off are the user's.
  const pc = perf();
  const lightPick = h('select', { class: 'select', 'aria-label': 'Light mode' },
    ([['auto', `Auto (${pc.weak ? 'on' : 'off'} on this PC)`], ['on', 'On'], ['off', 'Off']] as Array<[LightChoice, string]>)
      .map(([v, t]) => h('option', { value: v, selected: v === pc.choice }, t))) as HTMLSelectElement;
  // Editing copies: the space they use, and a button to delete them all (the originals are not touched).
  const copyText = h('span', null, 'Editing copies: …');
  const clearBtn = h('button', { class: 'btn sm', disabled: true }, 'Delete editing copies') as HTMLButtonElement;
  const showCopies = () => void api.copyUsage().then((u) => {
    copyText.textContent = `Editing copies: ${u.count ? `${(u.bytes / 1024 ** 3).toFixed(1)} GB (${u.count})` : 'none'}`;
    clearBtn.disabled = !u.count;
  });
  clearBtn.onclick = async () => {
    if (await confirmDialog('Delete editing copies?', 'Your own files are not touched.', 'Delete')) {
      await api.copyClear();
      showCopies();
    }
  };
  showCopies();
  // Background checks: how the problem / shake check shares the PC; saved at once.
  const bgPick = h('select', { class: 'select', 'aria-label': 'Background checks',
    onChange: (e: Event) => void api.backgroundModeSet((e.target as HTMLSelectElement).value as 'fastest' | 'balanced' | 'gentle') },
  ([['fastest', 'Fastest', 'Uses the whole PC'], ['balanced', 'Balanced', 'Full speed, steps back while you work'], ['gentle', 'Gentle', 'Always behind (very weak PCs)']] as Array<[string, string, string]>)
    .map(([v, t, tip]) => h('option', { value: v, title: tip }, t))) as HTMLSelectElement;
  void api.backgroundModeGet().then((m) => { bgPick.value = m; }).catch(() => undefined);
  // Saved thumbnails: the space they use, and clearing them (they are made again when needed).
  const thumbText = h('span', null, 'Saved thumbnails: …');
  const thumbBtn = h('button', { class: 'btn sm', disabled: true }, 'Clear thumbnail cache') as HTMLButtonElement;
  const showThumbs = () => void api.thumbUsage().then((u) => {
    thumbText.textContent = `Saved thumbnails: ${u.files ? `${(u.bytes / 1024 ** 2).toFixed(1)} MB (${u.files})` : 'none'}`;
    thumbBtn.disabled = !u.files;
  });
  thumbBtn.onclick = async () => {
    if (await confirmDialog('Clear the thumbnail cache?', 'Your videos are not touched.', 'Clear')) {
      await api.thumbClear();
      showThumbs();
    }
  };
  showThumbs();


  openModal('Settings', h('div', null,
    h('div', { class: 'section-label', style: { marginBottom: '8px' } }, 'Label names'),
    h('div', { class: 'grid2', style: { gridTemplateColumns: '22px minmax(0,1fr)' } },
      LABELS.map((l, i) => [h('span', { class: 'dot', style: { background: l.color, width: '14px', height: '14px' } }), inputs[i]])),


    h('div', { class: 'section-label', style: { margin: '18px 0 8px' } }, 'FFmpeg'),
    h('div', { class: 'row-between' },
      h('span', null, s.found ? `Found · version ${s.version ?? '?'}` : 'Not found'),
      h('button', { class: 'btn sm', onClick: () => openFfmpegSetup() }, 'FFmpeg setup…')),
    s.found ? h('div', { class: 'mono muted ell', style: { fontSize: '12px' } }, s.ffmpegPath ?? '') : null,

    winLabel,
    picRow,

    h('div', { class: 'section-label', style: { margin: '18px 0 8px' } }, 'Performance'),
    h('div', { class: 'row-between' }, h('span', null, 'Light mode'), lightPick),
    h('div', { class: 'muted', style: { fontSize: '12px' } }, `This PC: ${pc.ramGB} GB · ${pc.threads} threads`),
    h('div', { class: 'row-between', style: { marginTop: '8px' } }, copyText, clearBtn),
    h('div', { class: 'row-between', style: { marginTop: '8px' } }, h('span', null, 'Background checks'), bgPick),
    h('div', { class: 'row-between', style: { marginTop: '8px' } }, thumbText, thumbBtn),
  ), (close) => [
    h('button', { class: 'btn', onClick: close }, 'Cancel'),
    h('button', {
      class: 'btn accent',
      onClick: () => {
        LABELS.forEach((l, i) => { const v = inputs[i].value.trim(); if (v) l.name = v; });
        if (lightPick.value !== pc.choice) void refreshPerf(lightPick.value as LightChoice);
        if (!picBox.disabled && picBox.checked !== picWas) {
          void api.explorerPicturesSet(picBox.checked).then((r) => { if (!r.ok) toast(r.error ?? 'Windows did not accept the change.', 3200); });
        }
        close();
        onChange();
      },
    }, 'Save'),
  ]);
}
