// Help › Version: this copy's version and build date, and what it runs on, with Copy (for support). No online
// update check: the app makes no online calls.
import { api } from '../../api.js';
import { openModal, toast } from '../../components/modal.js';
import { h } from '../../lib/dom.js';
import { APP_NAME, PRODUCT_BY } from '../../../shared/brand.js';

export async function openVersion(): Promise<void> {
  const i = await api.appInfo();
  const built = i.built ? new Date(i.built).toLocaleString(undefined, { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
  const build = Number((i.os ?? '').split('.')[2] ?? 0);
  const win = i.platform === 'win32' ? `${build >= 22000 ? 'Windows 11' : 'Windows 10'} (${i.os})` : `${i.platform} ${i.os ?? ''}`;
  const rows: Array<[string, string]> = [
    ['Version', i.appVersion], ['Built', built], ['Windows', win], ['Processor type', i.arch ?? '—'],
    ['Electron', i.electron], ['Chromium', i.chrome], ['Node.js', i.node],
  ];
  const text = `${APP_NAME} ${i.appVersion}\n${PRODUCT_BY}\n${rows.slice(1).map(([k, v]) => `${k}: ${v}`).join('\n')}`;
  openModal('Version', h('div', { class: 'ver' },
    h('div', { class: 'ver-head' }, h('img', { class: 'ver-logo', src: './brand/logo.svg', alt: '', draggable: false }), h('b', null, APP_NAME), h('span', { class: 'ver-num mono' }, i.appVersion)),
    h('div', { class: 'muted' }, PRODUCT_BY),
    h('div', { class: 'ver-grid' }, rows.slice(1).map(([k, v]) => [h('span', { class: 'muted' }, k), h('span', { class: 'mono' }, v)]))),
  (close) => [
    h('button', { class: 'btn', onClick: () => void api.copyText(text).then(() => toast('Copied', 900)) }, 'Copy'),
    h('button', { class: 'btn accent', onClick: close }, 'Close'),
  ]);
}
