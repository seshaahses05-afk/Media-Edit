// Sync view: one loudness waveform per camera on the shared timeline.
// Click a waveform to set that camera's sync point ◆ (snaps to a nearby spike);
// drag it sideways to slide the camera. When all ◆ line up, the cameras are in sync.
import { h, fill } from '../../lib/dom.js';
import { openFfmpegSetup } from '../settings/ffmpeg-setup.js';
import type { Camera } from './camera.js';

export const ZOOMS = [0.5, 1, 2, 5, 10, 30, 60, 300, 1800];

export interface SyncViewHost {
  cams(): Camera[];
  playhead(): number;
  bounds(): { start: number; end: number };
  heard(c: Camera): boolean;
  selectedId(): string | null;
  highOnly(): boolean;
  spikesOn(): boolean;
  sensitivity(): number;
  zoom(): number;
  select(c: Camera): void;
  setMarker(c: Camera, local: number): void;
  /** `commit` = false while dragging (no undo step yet). */
  slide(c: Camera, offset: number, commit: boolean, before?: number): void;
}

const ACCENT = '#45E397';

export class SyncView {
  readonly el = h('div', { class: 'sv-rows' });
  readonly ruler = h('div', { class: 'sv-ruler mono' });
  private canvases = new Map<string, HTMLCanvasElement>();

  constructor(private readonly host: SyncViewHost) {}

  /** Visible window on the shared timeline, centred on the playhead. */
  window(): { from: number; len: number } {
    const b = this.host.bounds(), s = b.start, e = b.end;
    const full = Math.max(1, e - s);
    const len = Math.min(this.host.zoom(), full);
    const from = Math.max(s, Math.min(this.host.playhead() - len / 2, e - len));
    return { from, len };
  }

  /** Rebuilds the rows (after cameras are added, removed or renamed). */
  render(): void {
    this.canvases.clear();
    fill(this.el, this.host.cams().map((c) => {
      const canvas = h('canvas', { 'aria-label': `${c.label} waveform. Click to set the sync point, drag to slide the camera.` });
      this.canvases.set(c.id, canvas);
      this.wire(canvas, c);
      const msg = c.waveStatus === 'loading' ? h('div', { class: 'msg' }, 'Reading audio…')
        : c.waveStatus === 'needs-ffmpeg' ? h('div', { class: 'msg' }, 'Waveform for this file needs FFmpeg.',
          h('button', { class: 'link-btn', onClick: () => openFfmpegSetup() }, 'FFmpeg setup'))
          : c.waveStatus === 'no-audio' ? h('div', { class: 'msg' }, 'No sound found in this file.') : null;
      return h('div', { class: 'sv-row' },
        h('button', {
          class: 'sv-label', 'aria-pressed': String(this.host.selectedId() === c.id), onClick: () => this.host.select(c),
          title: 'Select this camera for the sync tools',
        }, h('div', { class: 'n' }, c.label), h('div', { class: 'r ell' }, c.role)),
        h('div', { class: 'sv-canvas-wrap' }, canvas, msg));
    }));
    this.draw();
  }

  draw(): void {
    const { from, len } = this.window();
    const cams = this.host.cams();
    const high = this.host.highOnly();
    const spikesOn = this.host.spikesOn();
    const sens = this.host.sensitivity();
    const play = this.host.playhead();
    for (const c of cams) {
      const canvas = this.canvases.get(c.id);
      if (!canvas) continue;
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
      const hgt = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== hgt) canvas.height = hgt;
      const g = canvas.getContext('2d')!;
      g.clearRect(0, 0, w, hgt);
      const spp = len / w;
      const xOf = (shared: number) => ((shared - from) / len) * w;

      // Where this camera has no recording.
      g.fillStyle = '#0B0C0E';
      const x0 = xOf(c.offset), x1 = xOf(c.offset + c.duration);
      if (x0 > 0) g.fillRect(0, 0, Math.min(w, x0), hgt);
      if (x1 < w) g.fillRect(Math.max(0, x1), 0, w - Math.max(0, x1), hgt);

      const env = c.envelope(high);
      if (env) {
        const vals = env.values;
        const spikeSet = spikesOn ? c.spikes(high, sens) : [];
        let si = 0;
        const base = this.host.heard(c) ? '#7FA6D6' : '#4A5563';
        const mid = hgt / 2;
        for (let x = 0; x < w; x++) {
          const l0 = from + x * spp - c.offset, l1 = l0 + spp;
          if (l1 < 0 || l0 > c.duration) continue;
          const i0 = Math.max(0, Math.floor(l0 * env.rate)), i1 = Math.min(vals.length, Math.max(i0 + 1, Math.ceil(l1 * env.rate)));
          let v = 0;
          for (let i = i0; i < i1; i++) if (vals[i] > v) v = vals[i];
          while (si < spikeSet.length && spikeSet[si] < l0) si++;
          const isSpike = si < spikeSet.length && spikeSet[si] <= l1 + spp;
          const bar = Math.max(1 * dpr, v * (hgt - 8 * dpr));
          g.fillStyle = isSpike ? ACCENT : base;
          g.fillRect(x, mid - bar / 2, 1, bar);
        }
      }

      // Playhead.
      const px = xOf(play);
      g.fillStyle = '#FFFFFF';
      g.fillRect(Math.round(px), 0, Math.max(1, dpr), hgt);

      // Sync point ◆.
      if (c.marker !== null) {
        const mx = xOf(c.offset + c.marker), s = 5 * dpr, y = 8 * dpr;
        g.fillStyle = ACCENT;
        g.beginPath();
        g.moveTo(mx, y - s); g.lineTo(mx + s, y); g.lineTo(mx, y + s); g.lineTo(mx - s, y);
        g.closePath();
        g.fill();
        g.fillRect(Math.round(mx), y + s, Math.max(1, dpr), hgt - y - s);
      }
      if (c.locked) {
        g.fillStyle = '#FFFFFF0D';
        g.fillRect(0, 0, w, hgt);
      }
    }
    const labels = [0, 0.25, 0.5, 0.75, 1].map((f) => fmt(from + f * len - this.host.bounds().start));
    fill(this.ruler, labels.map((l) => h('span', null, l)));
  }

  private wire(canvas: HTMLCanvasElement, c: Camera): void {
    canvas.addEventListener('mousedown', (down) => {
      if (down.button !== 0) return;
      // Measure before selecting: selecting redraws the rows, and a replaced canvas measures 0 wide
      // (which made a drag send the camera's offset to NaN and its picture blank).
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0) return;
      const { from, len } = this.window();
      const startOffset = c.offset;
      this.host.select(c);
      let dragging = false;
      const move = (e: MouseEvent) => {
        const dx = e.clientX - down.clientX;
        // 6 px before a drag starts, so a slightly shaky click still places the sync point ◆.
        if (!dragging && Math.abs(dx) > 6 && !c.locked) dragging = true;
        if (dragging) this.host.slide(c, startOffset + (dx / rect.width) * len, false);
      };
      const up = (e: MouseEvent) => {
        window.removeEventListener('mousemove', move);
        window.removeEventListener('mouseup', up);
        if (dragging) {
          this.host.slide(c, startOffset + ((e.clientX - down.clientX) / rect.width) * len, true, startOffset);
          return;
        }
        let local = from + ((e.clientX - rect.left) / rect.width) * len - c.offset;
        // Snap to a spike within 8 px.
        const snap = (8 / rect.width) * len;
        const near = (this.host.spikesOn() ? c.spikes(this.host.highOnly(), this.host.sensitivity()) : [])
          .reduce<number | null>((best, s) => (Math.abs(s - local) <= snap && (best === null || Math.abs(s - local) < Math.abs(best - local)) ? s : best), null);
        if (near !== null) local = near;
        if (local >= 0 && local <= c.duration) this.host.setMarker(c, local);
      };
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
    });
  }
}

function fmt(sec: number): string {
  const s = Math.max(0, sec);
  if (s < 60) return s.toFixed(s < 10 ? 2 : 1) + 's';
  const m = Math.floor(s / 60);
  return `${m}:${(s % 60).toFixed(1).padStart(4, '0')}`;
}
