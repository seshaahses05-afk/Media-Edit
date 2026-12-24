// Background checks: a window tells the app process when someone scrolls, drags, types or a video plays,
// at most twice a second — Balanced lets the background check step back for those moments.
import { api } from '../api.js';

let last = 0;
let started = false;

function ping(): void {
  const t = performance.now();
  if (t - last < 500) return;
  last = t;
  api.userActive();
}

export function watchActivity(): void {
  if (started) return;
  started = true;
  for (const ev of ['wheel', 'scroll', 'pointerdown', 'keydown']) window.addEventListener(ev, ping, { capture: true, passive: true });
  window.addEventListener('pointermove', (e) => { if (e.buttons) ping(); }, { passive: true });
  // A video playing (not a tile's short hover picture) counts as busy the whole time.
  setInterval(() => {
    for (const v of document.querySelectorAll('video')) if (!v.paused && !v.closest('.tile, .list-row')) { ping(); return; }
  }, 1000);
}
