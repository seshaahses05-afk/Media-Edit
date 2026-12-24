// Help → FFmpeg Setup…. FFmpeg is never included; the user installs it.
import { FFMPEG_DOWNLOAD_URL } from '../../../shared/ipc.js';
import { api } from '../../api.js';
import { openModal } from '../../components/modal.js';
import { h } from '../../lib/dom.js';
import { ffmpeg, refreshFfmpeg } from '../../lib/ffmpeg-state.js';
import { CAP_ENCODERS, CAP_LABELS } from '../../../services/ffmpeg/needs.js';

const INSTALL: Array<[string, string]> = [
  ['Windows', 'winget install Gyan.FFmpeg'],
  ['macOS', 'brew install ffmpeg'],
  ['Linux', 'sudo apt install ffmpeg'],
];

function statusLine(): HTMLElement {
  const s = ffmpeg();
  return s.found
    ? h('div', null,
      h('div', { class: 'notice info' }, `FFmpeg found: version ${s.version ?? '?'} · `, h('span', { class: 'mono' }, s.ffmpegPath ?? '')),
      abilities())
    : h('div', { class: 'notice warn' }, 'FFmpeg not found.');
}

/** What this FFmpeg can do, so missing parts are clear before a feature needs them. */
function abilities(): HTMLElement | null {
  const c = ffmpeg().caps;
  if (!c) return null;
  if (!c.listsRead) return h('div', { class: 'muted ff-caps-note', title: 'Every feature is offered; FFmpeg reports any problem.' }, 'Could not read what this FFmpeg can do.');
  const row = (ok: boolean, text: string) => h('li', { class: ok ? 'ok' : 'no' }, h('span', { 'aria-hidden': 'true' }, ok ? '✓' : '✕'), ' ', text, ok ? null : h('span', { class: 'sr-only' }, ' (missing)'));
  const has = (f: string) => c.filters.includes(f);
  return h('div', { class: 'ff-caps', title: 'Anything marked ✕ is greyed out in the app. A "full" FFmpeg build has all of them.' },
    h('div', { class: 'section-label' }, 'What your FFmpeg can do'),
    h('ul', null,
      CAP_ENCODERS.map((e) => row(c.encoders.includes(e), CAP_LABELS[e] ?? e)),
      row(c.displayRotation, 'Lossless rotation flag (FFmpeg 7+)'),
      row(['crop', 'scale', 'pad', 'setsar', 'transpose', 'fade', 'afade', 'volume', 'concat'].every(has), 'Video tool: trim, fades, volume, rotate, join, reframe'),
      row(['split', 'boxblur', 'overlay'].every(has), 'Reframe · Fit · blur'),
      row(has('highpass'), CAP_LABELS.highpass)));
}

export function openFfmpegSetup(): void {
  const status = h('div', null, statusLine());
  const content = h('div', null,
    status,
    h('p', { style: { marginTop: '14px' } }, 'Download page: ', h('span', { class: 'mono' }, FFMPEG_DOWNLOAD_URL)),
    h('div', { class: 'grid2' },
      INSTALL.map(([os, cmd]) => [h('span', { class: 'muted' }, os), h('code', { class: 'code' }, cmd)])),
  );
  const redraw = () => status.replaceChildren(statusLine());
  openModal('FFmpeg setup', content, (close) => [
    h('button', { class: 'btn', title: 'FFmpeg is a separate program, not included with this app. Without it, the organizer, notes, tags, common formats and Multicam still work.', onClick: () => api.openFfmpegDownloadPage() }, 'Download page'),
    h('button', { class: 'btn', title: 'Look for FFmpeg again after installing it', onClick: async () => { await refreshFfmpeg('recheck'); redraw(); } }, 'Check again'),
    h('button', { class: 'btn', title: 'Pick FFmpeg when it is in an unusual folder', onClick: async () => { await refreshFfmpeg('locate'); redraw(); } }, 'Locate FFmpeg…'),
    h('button', { class: 'btn accent', onClick: close }, 'Done'),
  ]);
}
