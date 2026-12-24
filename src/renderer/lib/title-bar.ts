// One title bar: when Windows' minimise / maximise / close are drawn over the page, the top rows become the
// title bar (theme.css, html.wco) and keep room for those buttons: --wco-right is how wide they are, kept up to date.
import { api } from '../api.js';

interface Overlay extends EventTarget { visible: boolean; getTitlebarAreaRect(): DOMRect }

/** Each screen's top row (theme.css lists the same ones). */
const TOP = '.topbar.compact-top, .vt-header, .mc-header, .rp-head';

export function watchTitleBar(): void {
  const o = (navigator as Navigator & { windowControlsOverlay?: Overlay }).windowControlsOverlay;
  const root = document.documentElement;
  const update = () => {
    const on = !!o?.visible;
    root.classList.toggle('wco', on);
    if (!on || !o) return;
    const r = o.getTitlebarAreaRect();
    // The buttons are what the title bar area leaves free at the right.
    const right = r.width > 0 ? Math.max(0, Math.round(window.innerWidth - (r.x + r.width))) : 138;
    root.style.setProperty('--wco-right', `${right}px`);
  };
  update();
  o?.addEventListener('geometrychange', update);
  window.addEventListener('resize', update);
  // The buttons as tall as the top row on screen now: checked twice a second, sent only when it changes.
  let sent = 0;
  window.setInterval(() => {
    if (!o?.visible) return;
    const top = [...document.querySelectorAll<HTMLElement>(TOP)].find((e) => { const r = e.getBoundingClientRect(); return r.height > 0 && r.top < 2 && r.bottom > 20; });
    const hgt = top ? Math.round(top.getBoundingClientRect().height) : 40;
    if (hgt !== sent) { sent = hgt; api.setTitleBarHeight(hgt); }
  }, 500);
}
