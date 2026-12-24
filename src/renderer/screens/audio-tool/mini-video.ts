// The Audio tool's mini video: a small, silent picture of the video at the right,
// following the playhead — playing along, still when paused, jumping with every seek — so the sound can be fixed while
// seeing what happens. `offset`: the picture's time is the sound's time plus this (a mic file shown with its camera).
import { api } from '../../api.js';
import { h } from '../../lib/dom.js';

/** Drift (s) after which the picture is moved back in step while playing. */
const DRIFT = 0.15;

export class MiniVideo {
  readonly el: HTMLElement;
  private readonly video = h('video', { muted: true, playsInline: true, preload: 'auto', 'aria-label': 'Video' }) as HTMLVideoElement;
  private readonly label = h('div', { class: 'at-mini-name ell' });
  private offset = 0;
  private on = false;

  constructor() {
    this.video.muted = true;
    this.el = h('section', { class: 'at-mini hidden', 'aria-label': 'Video' }, this.video, this.label);
  }

  get shown(): boolean { return this.on; }

  /** Shows `path`'s picture (null: none); `name` is shown under it when it is not the file being edited. */
  set(path: string | null, offset = 0, name = ''): void {
    this.on = !!path;
    this.offset = offset;
    this.el.classList.toggle('hidden', !path);
    this.label.textContent = name;
    this.label.classList.toggle('hidden', !name);
    if (!path) { this.video.removeAttribute('src'); this.video.load(); return; }
    const url = api.mediaUrl(path);
    if (this.video.src !== url) this.video.src = url;
  }

  /** Every frame: the sound's time `t` (s), and whether it plays (`rate`: its speed). */
  sync(t: number, playing: boolean, rate = 1): void {
    const v = this.video;
    if (!this.on || v.readyState < 1) return;
    const want = Math.max(0, t + this.offset), end = Number.isFinite(v.duration) ? v.duration : Infinity;
    if (want >= end) { if (!v.paused) v.pause(); return; }
    if (!playing) {
      if (!v.paused) v.pause();
      if (Math.abs(v.currentTime - want) > 0.02 && !v.seeking) v.currentTime = want;
      return;
    }
    v.playbackRate = rate;
    if (Math.abs(v.currentTime - want) > DRIFT && !v.seeking) v.currentTime = want;
    if (v.paused) void v.play().catch(() => undefined);
  }
}
