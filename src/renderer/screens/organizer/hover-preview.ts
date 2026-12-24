// Hover preview: resting the mouse on a video or sound tile plays it inside the tile (looping), with its sound unless
// hover sound is muted in the gallery's header — the sound fades in, so passing over tiles
// gives no burst. A slider along the bottom of the tile shows where it is; click or drag it to jump.
// Only one preview plays at a time; only formats that play directly (no FFmpeg).
import { shortDuration } from '../../../core/time/timecode.js';
import type { FileEntry } from '../../../shared/types.js';
import { canPreviewNatively } from '../../../shared/media-types.js';
import { api } from '../../api.js';
import { h } from '../../lib/dom.js';
import { hoverSound, onHoverSound } from '../../lib/hover-sound.js';

const DELAY_MS = 250;
/** The sound joins this long after playback starts, then fades in over FADE_MS. */
const SOUND_AFTER_MS = 150;
const FADE_MS = 200;

interface Active {
  tile: HTMLElement;
  video: HTMLMediaElement;
  /** The sound may be heard now (after its short wait). */
  audible: boolean;
  fade: number;
  scrub: HTMLElement;
  raf: number;
  dragging: boolean;
  /** The mouse left the tile while dragging: stop once the drag ends. */
  leftDuringDrag: boolean;
}

let active: Active | null = null;
let timer = 0;

export function stopPreview(): void {
  clearTimeout(timer);
  if (!active) return;
  cancelAnimationFrame(active.raf);
  cancelAnimationFrame(active.fade);
  active.video.pause();
  active.video.removeAttribute('src');
  active.video.load();
  active.video.remove();
  active.scrub.remove();
  active.tile.querySelector('.tile-media')?.classList.remove('previewing', 'previewing-sound');
  active = null;
}

/** Hover sound on: fades the sound in from silence; off: silent (the picture still plays). */
function applySound(a: Active): void {
  cancelAnimationFrame(a.fade);
  const want = hoverSound() && a.audible;
  a.video.muted = !want;
  if (!want) return;
  const from = performance.now();
  a.video.volume = 0;
  const step = () => {
    const k = Math.min(1, (performance.now() - from) / FADE_MS);
    a.video.volume = k;
    if (k < 1 && active === a) a.fade = requestAnimationFrame(step);
  };
  a.fade = requestAnimationFrame(step);
}

// The header's speaker button changes the tile playing now too.
onHoverSound(() => { if (active) applySound(active); });

function start(tile: HTMLElement, f: FileEntry): void {
  stopPreview();
  const media = tile.querySelector('.tile-media');
  if (!media) return;
  const sound = f.kind === 'audio';
  const video = (sound
    ? h('audio', { class: 'preview-sound', loop: true, preload: 'auto', 'aria-hidden': 'true' })
    : h('video', { class: 'preview', muted: true, loop: true, playsinline: true, preload: 'auto', 'aria-hidden': 'true' })) as HTMLMediaElement;
  video.muted = true;
  const fill = h('span', { class: 'scrub-fill' });
  const tip = h('span', { class: 'scrub-tip mono hidden' });
  const scrub = h('span', { class: 'scrub', role: 'slider', 'aria-label': `Position in ${f.name}` },
    h('span', { class: 'scrub-track' }, fill), tip);
  video.src = api.mediaUrl(f.path);
  // Show the moving picture only once it really plays, so the thumbnail never flashes black.
  video.style.opacity = '0';
  const state: Active = { tile, video, scrub, raf: 0, fade: 0, audible: false, dragging: false, leftDuringDrag: false };
  video.addEventListener('playing', () => {
    video.style.opacity = '1';
    window.setTimeout(() => { if (active === state && !state.audible) { state.audible = true; applySound(state); } }, SOUND_AFTER_MS);
  }, { once: true });
  media.append(video, scrub);
  media.classList.add('previewing');
  if (sound) media.classList.add('previewing-sound');
  active = state;

  const fraction = (clientX: number) => {
    const r = scrub.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - r.left) / r.width));
  };
  const showTip = (frac: number) => {
    if (!video.duration) return;
    tip.textContent = `${shortDuration(frac * video.duration)} / ${shortDuration(video.duration)}`;
    // Keep the label inside the tile near the ends.
    tip.style.left = `${Math.min(80, Math.max(20, frac * 100))}%`;
    tip.classList.remove('hidden');
  };
  // A jump made before the clip has loaded is remembered and applied once its length is known.
  let pending: number | null = null;
  video.addEventListener('loadedmetadata', () => { if (pending !== null) { video.currentTime = pending * video.duration; pending = null; } });
  const seek = (frac: number) => {
    if (video.duration) video.currentTime = frac * video.duration;
    else pending = frac;
  };

  // The slider belongs to the preview: clicks on it must not select or open the tile.
  for (const ev of ['click', 'dblclick', 'contextmenu']) scrub.addEventListener(ev, (e) => { e.stopPropagation(); e.preventDefault(); });
  scrub.addEventListener('mousemove', (e) => { if (!state.dragging) showTip(fraction(e.clientX)); });
  scrub.addEventListener('mouseleave', () => { if (!state.dragging) tip.classList.add('hidden'); });
  scrub.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    state.dragging = true;
    scrub.classList.add('dragging');
    video.pause();
    seek(fraction(e.clientX));
    showTip(fraction(e.clientX));
    const move = (m: MouseEvent) => { const fr = fraction(m.clientX); seek(fr); showTip(fr); };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      state.dragging = false;
      scrub.classList.remove('dragging');
      tip.classList.add('hidden');
      if (state.leftDuringDrag) { stopPreview(); return; }
      void video.play().catch(() => undefined);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  });

  const tick = () => {
    if (active !== state) return;
    if (video.duration) fill.style.width = `${(video.currentTime / video.duration) * 100}%`;
    state.raf = requestAnimationFrame(tick);
  };
  state.raf = requestAnimationFrame(tick);
  void video.play().catch(() => stopPreview());
}

/** Adds hover playback to a video or sound tile (formats the display engine can play). */
export function wireHoverPreview(tile: HTMLElement, f: FileEntry): void {
  if ((f.kind !== 'video' && f.kind !== 'audio') || !canPreviewNatively(f.name)) return;
  tile.addEventListener('mouseenter', () => {
    if (active?.tile === tile) { active.leftDuringDrag = false; return; }
    clearTimeout(timer);
    timer = window.setTimeout(() => start(tile, f), DELAY_MS);
  });
  tile.addEventListener('mouseleave', () => {
    if (active?.tile === tile && active.dragging) { active.leftDuringDrag = true; return; }
    if (!active || active.tile === tile) stopPreview(); else clearTimeout(timer);
  });
  // Opening the file (double-click) takes over playback.
  tile.addEventListener('dblclick', () => stopPreview());
}
