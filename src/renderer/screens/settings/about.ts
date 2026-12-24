// Help → About. The FFmpeg sentence is fixed: do not reword it (it lives in third-party.ts).
import { api } from '../../api.js';
import { openModal, showTop } from '../../components/modal.js';
import { h } from '../../lib/dom.js';
import { APP_NAME, COPYRIGHT, PRODUCT_BY } from '../../../shared/brand.js';
import { CREDITS, FFMPEG_NOTICE } from './third-party.js';

export async function openAbout(): Promise<void> {
  const info = await api.appInfo();
  const page = h('div', { class: 'about' },
    h('div', { class: 'about-head' },
      h('img', { class: 'about-logo', src: './brand/logo.svg', alt: '', draggable: false }),
      h('div', null, h('div', { class: 'about-name' }, APP_NAME), h('div', { class: 'about-by' }, PRODUCT_BY), h('div', { class: 'muted' }, COPYRIGHT))),
    h('p', null, `Version ${info.appVersion} · Electron ${info.electron} · ${info.platform}`),
    h('p', null, FFMPEG_NOTICE),
    h('div', { class: 'section-label', style: { margin: '16px 0 8px' } }, 'Open-source parts by others'),
    h('div', { class: 'tp-list' }, CREDITS.map((c) => h('div', { class: 'tp-item' },
      h('div', { class: 'tp-head' }, h('b', null, c.name), h('span', { class: 'badge' }, c.licence)),
      h('div', { class: 'muted' }, c.use),
      h('div', { class: 'tp-copy' }, c.copyright)))),
    h('p', { style: { marginTop: '14px', fontSize: '12px' } }, 'All icons and graphics are drawn for this app.'));
  openModal(`About ${APP_NAME}`, page, (close) => [
    h('button', { class: 'btn', onClick: () => void api.openLicenses() }, 'Licence texts'),
    h('button', { class: 'btn accent', onClick: close }, 'Close'),
  ]);
  showTop(page);
}
