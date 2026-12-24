// Audio tool display (own drawing): overview strip, time ruler, and one lane per channel —
// a large waveform (Waveform view) or a small waveform plus a spectrogram (Spectral view).
// Selection tool: drag to select a time range, click to place the playhead. Hand tool: drag to move the
// view. Wheel zooms around the pointer, Shift + wheel scrolls. Fade handles in the top corners (A7–A9).
import type { AudioAnalysis } from '../../../core/audio/analysis.js';
import { CURVE_NAMES, fadeGain, fitFades, NO_FADE, type Fade } from '../../../core/audio/fades.js';
import { DETAIL_MAX_SECONDS, type SpecDetail } from '../../../core/audio/detail.js';
import { minMax, waveAt } from '../../../core/audio/wave-line.js';
import { editHzAt, editTimes, hzOfY, type FreqScaleRef, type SpecEdit, type SpecShape } from '../../../core/audio/spectral-edit.js';
import { cutAt, cutTotal, toCur, toOrig, type Cut } from '../../../core/audio/timeline.js';
import { bandHz } from '../../../core/audio/spectrogram.js';
import { h, fill } from '../../lib/dom.js';

export type AudioView = 'waveform' | 'spectral';
export type FreqScale = 'log' | 'linear';
export type AudioToolMode = 'select' | 'hand' | 'marquee' | 'lasso' | 'brush' | 'heal';
/** Tools that work on the frequency view. */
export const SPECTRAL_TOOLS: AudioToolMode[] = ['marquee', 'lasso', 'brush', 'heal'];

/** The real samples of a stretch of the file (read when zoomed in to 60 s or less). */
export interface WaveSamples {
  /** The stretch asked for (seconds); views inside it use these samples. */
  from: number;
  to: number;
  /** Time of the first sample. */
  first: number;
  sampleRate: number;
  channels: Float32Array[];
}
export interface Sel { a: number; b: number }

export interface LanesEvents {
  seek(t: number): void;
  select(sel: Sel | null): void;
  /** The visible time range changed (scroll / zoom from the mouse). */
  view(start: number, len: number): void;
  /** factor < 1 zooms in, > 1 zooms out, around the time `at`. */
  zoomAt(factor: number, at: number): void;
  /** A fade handle moved; `done` when the mouse is let go. */
  fades(fin: Fade, fout: Fade, done: boolean): void;
  /** Zoomed in on the frequency view: please read these seconds again in detail (`cols` = screen pixels). */
  needDetail(start: number, len: number, cols: number): void;
  /** The frequency selection changed (marquee, lasso, brush). */
  specSelect(shapes: SpecShape[]): void;
  /** A spot-healing stroke was painted (applied at once). */
  heal(shape: SpecShape): void;
}

/** Heat colours (own stops): black → deep purple → red → orange → yellow-white. */
const HEAT: Array<[number, [number, number, number]]> = [
  [0, [0, 0, 0]], [0.18, [32, 6, 64]], [0.38, [104, 16, 130]], [0.58, [214, 32, 40]], [0.78, [252, 136, 16]], [1, [255, 246, 170]],
];
const LUT = (() => {
  const lut = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i++) {
    const v = i / 255;
    let k = 0;
    while (k < HEAT.length - 2 && v > HEAT[k + 1][0]) k++;
    const [a, ca] = HEAT[k], [b, cb] = HEAT[k + 1];
    const f = (v - a) / (b - a);
    for (let c = 0; c < 3; c++) lut[i * 3 + c] = ca[c] + (cb[c] - ca[c]) * f;
  }
  return lut;
})();
/** Lifts the middle levels a little so speech and noise read warmer (as in common audio editors). */
const LIFT = Uint8Array.from({ length: 256 }, (_x, i) => Math.round(Math.pow(i / 255, 0.72) * 255));
export const HEAT_CSS = `linear-gradient(90deg, ${HEAT.map(([p, c]) => `rgb(${c.join(',')}) ${p * 100}%`).join(', ')})`;

const FADE_LINE = '#F5C04A';
/** One wheel notch zooms by this much. */
const WHEEL_ZOOM = 1.25;
const WAVE = '#3FD08A', WAVE_SEL = '#1E5A3C', SEL_BG = '#E9ECF8', GRID = '#123224', GRID_V = '#0E2A1D';
const DB_TICKS = [-1, -3, -6, -9, -12, -18, -24];
const HZ_LOG = [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
const HZ_LIN = [500, 1000, 2000, 3000, 4000, 5000, 6000, 8000, 10000, 15000, 20000];
const STEPS = [0.0001, 0.0002, 0.0005, 0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];

interface Lane { kind: 'wave' | 'spec'; ch: number; el: HTMLElement; canvas: HTMLCanvasElement; scale: HTMLElement; overlay?: HTMLCanvasElement }

function fmtTime(s: number, step: number, total: number): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const digits = step < 0.001 ? 4 : step < 0.01 ? 3 : step < 0.1 ? 2 : 1;
  if (total < 60) return step < 1 ? s.toFixed(digits) : String(Math.round(s));
  const hrs = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const ss = step < 1 ? sec.toFixed(digits).padStart(3 + digits, '0') : p(Math.floor(sec));
  return hrs ? `${hrs}:${p(m)}:${ss}` : `${m}:${ss}`;
}

export class LanesView {
  readonly el: HTMLElement;
  private overview = h('canvas', { class: 'al-ov-canvas' });
  private ovBox = h('span', { class: 'al-ov-box' });
  private ruler = h('canvas', { class: 'al-ruler-canvas' });
  private head = h('span', { class: 'al-head' });
  private lanesBox = h('div', { class: 'al-lanes' });
  private playhead = h('span', { class: 'al-ph' });
  private readout = h('span', { class: 'sv-readout mono hidden' });
  private lanes: Lane[] = [];
  private data: AudioAnalysis | null = null;
  private mode: AudioView = 'waveform';
  private scale: FreqScale = 'linear';
  private floor = 18;
  private start = 0;
  private len = 1;
  private sel: Sel | null = null;
  private ticks: number[] = [];
  private tool: AudioToolMode = 'select';
  private fin: Fade = NO_FADE;
  private fout: Fade = NO_FADE;
  private detail: SpecDetail | null = null;
  private samples: WaveSamples | null = null;
  /** Frequency selection and the shape being drawn. */
  private specSel: SpecShape[] = [];
  private draft: SpecShape | null = null;
  /** Edits already made: shown darker where deleted, until the sharp view shows the edited sound itself. */
  private edits: SpecEdit[] = [];
  private brushPx = 16;
  /**
   * Only this stretch is shown (a clip's sound opened from an editor shows that clip only, not the whole file): the
   * overview, scrolling and the ruler cover it; the ruler and readout count from its start.
   */
  private bounds: [number, number] | null = null;
  /** Time cut out (file seconds): everything is shown in the time after the cuts. */
  private cuts: Cut[] = [];
  private detailTimer = 0;
  private fadeInBtn = h('span', { class: 'al-fade in', title: 'Fade in', role: 'slider', 'aria-label': 'Fade in' });
  private fadeOutBtn = h('span', { class: 'al-fade out', title: 'Fade out', role: 'slider', 'aria-label': 'Fade out' });

  constructor(private readonly ev: LanesEvents) {
    this.el = h('div', { class: 'al' },
      h('div', { class: 'al-ov' }, this.overview, this.ovBox),
      h('div', { class: 'al-ruler' }, this.ruler, this.head, h('span', { class: 'al-ruler-unit mono' }, 'hms')),
      h('div', { class: 'al-body' }, this.lanesBox, this.playhead, this.fadeInBtn, this.fadeOutBtn, this.readout));
    new ResizeObserver(() => this.drawAll()).observe(this.lanesBox);
    this.wireLanes();
    this.wireOverview();
    this.wireFade(this.fadeInBtn, 'in');
    this.wireFade(this.fadeOutBtn, 'out');
  }

  /** Length on screen (after any cut-out time). */
  get duration(): number { return Math.max(0, (this.data?.duration ?? 0) - cutTotal(this.cuts)); }

  /** The stretch that can be shown: the bounds, else the whole length. */
  private get lo(): number { return this.bounds?.[0] ?? 0; }
  private get hi(): number { return this.bounds?.[1] ?? this.duration; }
  setBounds(b: [number, number] | null): void { this.bounds = b; this.drawAll(); }

  /** Screen time → file time, and back. */
  private o(t: number): number { return this.cuts.length ? toOrig(t, this.cuts) : t; }
  private c(o: number): number { return this.cuts.length ? toCur(o, this.cuts) : o; }

  setCuts(cuts: Cut[]): void { this.cuts = cuts; this.detail = null; this.drawAll(); }

  setData(d: AudioAnalysis | null): void { this.data = d; this.detail = null; this.samples = null; this.buildLanes(); this.drawAll(); }
  /** New samples (read in, or with new edits): the sharp frequency view is then rebuilt from them. */
  setSamples(s: WaveSamples | null): void { this.samples = s; this.detail = null; this.drawAll(); }

  /** The read samples, if they cover `start` … `start + len`. */
  samplesFor(start: number, len: number): WaveSamples | null {
    const s = this.samples;
    return s && s.from <= this.o(Math.max(0, start)) + 1e-9 && s.to >= Math.min(this.data?.duration ?? 0, this.o(start + len)) - 1e-9 ? s : null;
  }
  /** The sharp frequency view for one view range (used while that range is shown). */
  setDetail(d: SpecDetail | null): void { this.detail = d; this.drawAll(); }
  setMode(m: AudioView): void { this.mode = m; this.buildLanes(); this.drawAll(); }
  setScale(s: FreqScale): void { this.scale = s; this.drawAll(); }
  setFloor(f: number): void { this.floor = f; this.drawAll(); }
  setView(start: number, len: number): void { this.start = start; this.len = Math.max(0.001, len); this.drawAll(); }
  setSelection(sel: Sel | null): void { this.sel = sel; this.drawAll(); }
  setFades(fin: Fade, fout: Fade): void { this.fin = fin; this.fout = fout; this.drawAll(); }
  setTool(t: AudioToolMode): void {
    this.tool = t;
    this.lanesBox.classList.toggle('hand', t === 'hand');
    this.lanesBox.classList.toggle('spec-tool', SPECTRAL_TOOLS.includes(t));
  }
  setBrush(px: number): void { this.brushPx = px; }
  setEdits(e: SpecEdit[]): void { this.edits = e; this.drawAll(); }
  setSpecSelection(shapes: SpecShape[]): void { this.specSel = shapes; this.drawOverlays(); }

  /** Moves the playhead (no redraw). */
  setTime(t: number): void {
    const x = (t - this.start) / this.len;
    const out = x < 0 || x > 1;
    this.playhead.style.left = `calc((100% - var(--al-scale)) * ${x})`;
    // The ruler already stops where the scale column starts.
    this.head.style.left = `${x * 100}%`;
    this.playhead.classList.toggle('hidden', out);
    this.head.classList.toggle('hidden', out);
  }

  // ---------- lanes ----------

  private buildLanes(): void {
    const d = this.data;
    const n = d?.channels ?? 1;
    const tags = n === 2 ? ['L', 'R'] : ['M'];
    const make = (kind: 'wave' | 'spec', ch: number): Lane => {
      const canvas = h('canvas', { class: 'al-c' });
      const scale = h('div', { class: 'al-scale mono' });
      const overlay = kind === 'spec' ? h('canvas', { class: 'al-sel-ov' }) : undefined;
      const el = h('div', { class: `al-lane ${kind}${this.mode === 'spectral' && kind === 'wave' ? ' small' : ''}` }, canvas, overlay, scale,
        h('span', { class: 'al-tag' }, tags[ch]));
      return { kind, ch, el, canvas, scale, overlay };
    };
    this.lanes = [...Array.from({ length: n }, (_x, c) => make('wave', c)), ...(this.mode === 'spectral' ? Array.from({ length: n }, (_x, c) => make('spec', c)) : [])];
    fill(this.lanesBox, this.lanes.map((l) => l.el));
  }

  private drawAll(): void {
    this.drawRuler();
    this.drawOverview();
    for (const l of this.lanes) (l.kind === 'wave' ? this.drawWave(l) : this.drawSpec(l));
    this.placeFades();
    this.drawOverlays();
    this.askDetail();
  }

  private freqRef(): FreqScaleRef {
    const d = this.data!;
    return { scale: this.scale, minHz: d.minHz, maxHz: d.maxHz };
  }

  /** The frequency selection (white) and the shape being drawn, over each frequency lane. */
  private drawOverlays(): void {
    const shapes = this.draft ? [...this.specSel, this.draft] : this.specSel;
    for (const l of this.lanes) {
      if (!l.overlay) continue;
      const [ctx, W, H] = this.sized(l.overlay);
      ctx.clearRect(0, 0, W, H);
      if (!this.data || !shapes.length) continue;
      const xOf = (t: number) => ((t - this.start) / this.len) * W;
      const yOfHzPx = (hz: number) => Math.max(0, Math.min(1, this.yForHz(Math.max(this.data!.minHz, hz)))) * H;
      for (const sh of shapes) {
        const healing = sh === this.draft && this.tool === 'heal';
        ctx.fillStyle = healing ? 'rgba(120,190,255,0.35)' : 'rgba(255,255,255,0.32)';
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.lineWidth = Math.max(1, devicePixelRatio);
        ctx.setLineDash([4 * devicePixelRatio, 3 * devicePixelRatio]);
        const path = new Path2D();
        if (sh.kind === 'rect') {
          const x0 = xOf(Math.min(sh.t0, sh.t1)), x1 = xOf(Math.max(sh.t0, sh.t1));
          const y0 = yOfHzPx(Math.max(sh.f0, sh.f1)), y1 = yOfHzPx(Math.min(sh.f0, sh.f1));
          path.rect(x0, y0, x1 - x0, y1 - y0);
          ctx.fill(path); ctx.stroke(path);
        } else if (sh.kind === 'poly') {
          sh.pts.forEach(([t, y], i) => { const X = xOf(t), Y = yOfHzPx(hzOfY(y, sh)); if (i) path.lineTo(X, Y); else path.moveTo(X, Y); });
          path.closePath();
          ctx.fill(path); ctx.stroke(path);
        } else {
          const rx = (sh.rt / this.len) * W;
          for (const [t, y] of sh.pts) {
            const top = yOfHzPx(hzOfY(Math.min(1, y + sh.ry), sh)), bottom = yOfHzPx(hzOfY(Math.max(0, y - sh.ry), sh));
            path.moveTo(xOf(t) + rx, (top + bottom) / 2);
            path.ellipse(xOf(t), (top + bottom) / 2, Math.max(1, rx), Math.max(1, (bottom - top) / 2), 0, 0, Math.PI * 2);
          }
          ctx.fill(path, 'nonzero');
        }
      }
      ctx.setLineDash([]);
    }
  }

  /** Marquee, lasso, brush and spot healing on a frequency lane. Shift adds to the selection. */
  private dragSpec(e: MouseEvent, lane: Lane): void {
    const r = lane.canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const ref = this.freqRef();
    const tool = this.tool, add = e.shiftKey;
    const at = (m: MouseEvent): [number, number] => [this.timeAt(m.clientX), Math.max(0, Math.min(1, 1 - (m.clientY - r.top) / r.height))];
    const [t0, y0] = at(e);
    const x0 = e.clientX, yPx0 = e.clientY;
    const pts: Array<[number, number]> = [[t0, y0]];
    let moved = false;
    const shape = (): SpecShape | null => {
      if (tool === 'marquee') {
        const [t1, y1] = pts[pts.length - 1];
        return { kind: 'rect', t0, t1, f0: hzOfY(y0, ref), f1: hzOfY(y1, ref) };
      }
      if (tool === 'lasso') return pts.length >= 3 ? { kind: 'poly', pts: pts.slice(), ...ref } : null;
      return { kind: 'brush', pts: pts.slice(), rt: (this.brushPx / r.width) * this.len, ry: this.brushPx / r.height, ...ref };
    };
    const brushy = tool === 'brush' || tool === 'heal';
    if (brushy) { this.draft = shape(); this.drawOverlays(); }
    const move = (m: MouseEvent) => {
      if (!moved && Math.hypot(m.clientX - x0, m.clientY - yPx0) > 3) moved = true;
      const p = at(m), last = pts[pts.length - 1];
      const step = Math.hypot(((p[0] - last[0]) / this.len) * r.width, (p[1] - last[1]) * r.height);
      const every = Math.max(2, this.brushPx / 3);
      if (tool === 'marquee') pts[1] = p;
      else if (brushy && step >= every) {
        // A fast stroke: fill in the gap so the painted area has no holes.
        const n = Math.ceil(step / every);
        for (let k = 1; k <= n; k++) pts.push([last[0] + ((p[0] - last[0]) * k) / n, last[1] + ((p[1] - last[1]) * k) / n]);
      } else if (!brushy && step >= 3) pts.push(p);
      this.draft = moved || brushy ? shape() : null;
      this.drawOverlays();
    };
    const up = (m: MouseEvent) => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      move(m);
      const sh = shape();
      this.draft = null;
      if (!moved && !brushy) {
        // A click: clears the frequency selection and places the playhead.
        this.specSel = [];
        this.ev.specSelect([]);
        this.ev.seek(this.timeAt(m.clientX));
      } else if (sh && tool === 'heal') {
        this.ev.heal(sh);
      } else if (sh) {
        this.specSel = add ? [...this.specSel, sh] : [sh];
        this.ev.specSelect(this.specSel);
      }
      this.drawOverlays();
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    e.preventDefault();
  }

  /** True when the sharp view matches the range on screen. */
  private detailFits(): boolean {
    const d = this.detail;
    return !!d && Math.abs(d.start - this.start) <= this.len * 1e-6 && Math.abs(d.len - this.len) <= this.len * 1e-6;
  }

  /**
   * Zoomed in (60 s or less): once the view stops changing, ask for the real samples (waveform) and,
   * in Spectral view, the sharp frequency view.
   */
  private askDetail(): void {
    clearTimeout(this.detailTimer);
    if (!this.data || this.len > DETAIL_MAX_SECONDS) return;
    if (this.samplesFor(this.start, this.len) && (this.mode !== 'spectral' || this.detailFits())) return;
    const lane = this.lanes.find((l) => l.kind === 'spec') ?? this.lanes[0];
    const cols = lane ? Math.round(lane.canvas.clientWidth * devicePixelRatio) : 0;
    if (!cols) return;
    const start = this.start, len = this.len;
    this.detailTimer = window.setTimeout(() => this.ev.needDetail(start, len, cols), 180);
  }

  /** Frequency (Hz) at a height in a frequency lane (0 = top, 1 = bottom). */
  private hzAt(yFrac: number): number {
    const d = this.data!;
    const up = 1 - yFrac;
    return this.scale === 'log' ? d.minHz * Math.pow(d.maxHz / d.minHz, up) : Math.max(0, up * d.maxHz);
  }

  /** Raw levels (0–255) for every pixel, from the sharp view: one column per pixel, every frequency step. */
  private detailLevels(ch: number, W: number, H: number): Uint8Array {
    const dd = this.detail!, lane = dd.lanes[ch], binHz = dd.sampleRate / dd.fft, top = dd.bins - 1;
    const out = new Uint8Array(W * H);
    // Each pixel row covers a frequency range: its loudest step when it covers several, else a blend of the two nearest.
    const rowLo = new Int32Array(H), rowHi = new Int32Array(H), rowFrac = new Float32Array(H);
    for (let y = 0; y < H; y++) {
      const lo = this.hzAt((y + 1) / H) / binHz, hi = this.hzAt(y / H) / binHz;
      if (hi - lo >= 1) { rowLo[y] = Math.max(0, Math.floor(lo)); rowHi[y] = Math.min(top, Math.ceil(hi)); rowFrac[y] = -1; }
      else { const c = Math.min(top, Math.max(0, this.hzAt((y + 0.5) / H) / binHz)); rowLo[y] = Math.floor(c); rowHi[y] = Math.min(top, rowLo[y] + 1); rowFrac[y] = c - rowLo[y]; }
    }
    for (let x = 0; x < W; x++) {
      const base = Math.min(dd.cols - 1, Math.floor((x / W) * dd.cols)) * dd.bins;
      for (let y = 0; y < H; y++) {
        let v: number;
        if (rowFrac[y] < 0) { v = 0; for (let k = rowLo[y]; k <= rowHi[y]; k++) if (lane[base + k] > v) v = lane[base + k]; }
        else { const a = lane[base + rowLo[y]], b = lane[base + rowHi[y]]; v = a + (b - a) * rowFrac[y]; }
        out[y * W + x] = v;
      }
    }
    return out;
  }

  /**
   * Raw levels (0–255) for every pixel, from the whole-file picture. Zoomed out, each pixel takes the loudest
   * column it covers; zoomed in, neighbouring columns and bands are blended so it does not look blocky.
   */
  private coarseLevels(ch: number, W: number, H: number): Uint8Array {
    const d = this.data!, spec = d.lanes[ch].spec, B = d.bands;
    const out = new Uint8Array(W * H);
    const perSec = d.cols / Math.max(0.001, d.duration);
    const rowB = new Int32Array(H), rowF = new Float32Array(H);
    for (let y = 0; y < H; y++) {
      const fb = Math.max(0, Math.min(B - 1, this.bandAt((y + 0.5) / H) - 0.5));
      rowB[y] = Math.floor(fb); rowF[y] = fb - rowB[y];
    }
    const blend = W / Math.max(1e-9, this.len * perSec) > 1;
    for (let x = 0; x < W; x++) {
      const t0 = this.o(this.start + (x / W) * this.len), t1 = this.o(this.start + ((x + 1) / W) * this.len);
      if (blend) {
        const fc = ((t0 + t1) / 2) * perSec - 0.5;
        const c0 = Math.max(0, Math.min(d.cols - 1, Math.floor(fc))), c1 = Math.min(d.cols - 1, c0 + 1), cf = Math.max(0, Math.min(1, fc - c0));
        if (fc < -0.5 || fc > d.cols) continue;
        for (let y = 0; y < H; y++) {
          const b0 = rowB[y], b1 = Math.min(B - 1, b0 + 1), bf = rowF[y];
          const a = spec[c0 * B + b0] + (spec[c0 * B + b1] - spec[c0 * B + b0]) * bf;
          const b = spec[c1 * B + b0] + (spec[c1 * B + b1] - spec[c1 * B + b0]) * bf;
          out[y * W + x] = a + (b - a) * cf;
        }
      } else {
        const c0 = Math.floor(t0 * perSec), c1 = Math.min(d.cols, Math.max(c0 + 1, Math.floor(t1 * perSec)));
        if (c0 < 0 || c0 >= d.cols) continue;
        for (let y = 0; y < H; y++) {
          const b = rowB[y] + (rowF[y] >= 0.5 ? 1 : 0);
          let v = 0;
          for (let col = c0; col < c1; col++) { const s = spec[col * B + Math.min(B - 1, b)]; if (s > v) v = s; }
          out[y * W + x] = v;
        }
      }
    }
    this.darkenDeleted(out, W, H);
    return out;
  }

  /** Whole-file picture: deleted areas shown silent (the sharp view, when zoomed in, shows the edited sound itself). */
  private darkenDeleted(levels: Uint8Array, W: number, H: number): void {
    const dels = this.edits.filter((e) => e.op === 'delete').map((e) => ({ e, t: editTimes(e) }));
    if (!dels.length) return;
    const rowHz = Float32Array.from({ length: H }, (_x, y) => this.hzAt((y + 0.5) / H));
    for (let x = 0; x < W; x++) {
      const t = this.o(this.start + ((x + 0.5) / W) * this.len);
      const ranges: Array<[number, number]> = [];
      for (const { e, t: [a, b] } of dels) if (t >= a && t <= b) ranges.push(...editHzAt(e, t));
      if (!ranges.length) continue;
      for (let y = 0; y < H; y++) if (ranges.some(([lo, hi]) => rowHz[y] >= lo && rowHz[y] <= hi)) levels[y * W + x] = 0;
    }
  }

  private gainAt(t: number): number {
    return this.fin.len > 0 || this.fout.len > 0 ? fadeGain(t, this.duration, this.fin, this.fout) : 1;
  }

  /** The fade curve over a lane: silent at the bottom, full level at the top. */
  private drawFadeLine(ctx: CanvasRenderingContext2D, W: number, H: number): void {
    if (!this.fin.len && !this.fout.len) return;
    const D = this.duration;
    ctx.strokeStyle = FADE_LINE;
    ctx.lineWidth = Math.max(1, 1.5 * devicePixelRatio);
    for (const [a, b] of [[0, this.fin.len], [D - this.fout.len, D]]) {
      if (b - a <= 0) continue;
      const x0 = Math.max(0, Math.floor(((a - this.start) / this.len) * W)), x1 = Math.min(W, Math.ceil(((b - this.start) / this.len) * W));
      if (x1 <= x0) continue;
      ctx.beginPath();
      for (let x = x0; x <= x1; x++) {
        const t = Math.max(a, Math.min(b, this.start + (x / W) * this.len));
        const y = (H - 1) - fadeGain(t, D, this.fin, this.fout) * (H - 2);
        if (x === x0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }

  /** Fade handles: the fade-in square at the end of the fade in, the fade-out square at the start of the fade out. */
  private placeFades(): void {
    const D = this.duration;
    const place = (el: HTMLElement, t: number) => {
      const x = (t - this.start) / this.len;
      const out = !this.data || x < -0.001 || x > 1.001;
      el.classList.toggle('hidden', out);
      el.style.left = `calc((100% - var(--al-scale)) * ${Math.max(0, Math.min(1, x))})`;
    };
    place(this.fadeInBtn, this.fin.len);
    place(this.fadeOutBtn, D - this.fout.len);
    this.fadeInBtn.classList.toggle('on', this.fin.len > 0);
    this.fadeOutBtn.classList.toggle('on', this.fout.len > 0);
  }

  private sized(c: HTMLCanvasElement): [CanvasRenderingContext2D, number, number] {
    const W = Math.max(1, Math.round(c.clientWidth * devicePixelRatio)), H = Math.max(1, Math.round(c.clientHeight * devicePixelRatio));
    if (c.width !== W) c.width = W;
    if (c.height !== H) c.height = H;
    return [c.getContext('2d')!, W, H];
  }

  private selPx(W: number): [number, number] | null {
    if (!this.sel) return null;
    const a = ((Math.min(this.sel.a, this.sel.b) - this.start) / this.len) * W, b = ((Math.max(this.sel.a, this.sel.b) - this.start) / this.len) * W;
    return b < 0 || a > W ? null : [Math.max(0, a), Math.min(W, b)];
  }

  private drawWave(l: Lane): void {
    const [ctx, W, H] = this.sized(l.canvas);
    const d = this.data;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    const sel = this.selPx(W);
    if (sel) { ctx.fillStyle = SEL_BG; ctx.fillRect(sel[0], 0, sel[1] - sel[0], H); }
    const mid = H / 2;
    // dB grid (positions of the amplitude for each dB value) and time grid.
    ctx.fillStyle = GRID;
    for (const db of DB_TICKS) { const a = Math.pow(10, db / 20) * (mid - 2); ctx.fillRect(0, Math.round(mid - a), W, 1); ctx.fillRect(0, Math.round(mid + a), W, 1); }
    ctx.fillStyle = GRID_V;
    for (const t of this.ticks) ctx.fillRect(Math.round(((t - this.start) / this.len) * W), 0, 1, H);
    ctx.fillStyle = '#7A2A2A';
    ctx.fillRect(0, Math.round(mid), W, 1);
    const s = d ? this.samplesFor(this.start, this.len) : null;
    if (d && s) {
      this.drawSamples(ctx, s.channels[Math.min(l.ch, s.channels.length - 1)], s, W, mid, sel);
      this.drawFadeLine(ctx, W, H);
    } else if (d) {
      const p = d.lanes[l.ch].peaks;
      const blocks = p.length / 2, perSec = d.sampleRate / d.block;
      for (let x = 0; x < W; x++) {
        const c0 = this.start + (x / W) * this.len, c1 = this.start + ((x + 1) / W) * this.len;
        const t0 = this.o(c0), t1 = this.o(c1);
        let b0 = Math.floor(t0 * perSec), b1 = Math.max(b0 + 1, Math.ceil(t1 * perSec));
        if (b0 >= blocks || b1 <= 0) continue;
        b0 = Math.max(0, b0); b1 = Math.min(blocks, b1);
        let lo = 32767, hi = -32767;
        for (let b = b0; b < b1; b++) { if (p[b * 2] < lo) lo = p[b * 2]; if (p[b * 2 + 1] > hi) hi = p[b * 2 + 1]; }
        const g = this.gainAt((c0 + c1) / 2);
        const y0 = mid - ((hi * g) / 32767) * (mid - 2), y1 = mid - ((lo * g) / 32767) * (mid - 2);
        ctx.fillStyle = sel && x >= sel[0] && x <= sel[1] ? WAVE_SEL : WAVE;
        ctx.fillRect(x, y0, 1, Math.max(1, y1 - y0));
      }
      this.drawFadeLine(ctx, W, H);
    }
    if (!l.el.classList.contains('small')) {
      // Labels from the edges inwards; any that would crowd the one before (or −∞ in the middle) is left out.
      const cssH = H / devicePixelRatio, gap = 13;
      const marks: Array<[number, string]> = [];
      let last = 12; // below the "dB" heading
      for (const db of DB_TICKS) {
        const off = (Math.pow(10, db / 20) / 2) * cssH;
        const y = cssH / 2 - off;
        if (y - last >= gap && cssH / 2 - y >= gap) { marks.push([y, String(db)], [cssH - y, String(db)]); last = y; }
      }
      fill(l.scale, h('span', { style: { top: '0' } }, 'dB'),
        marks.map(([y, t]) => h('span', { style: { top: `${y}px` } }, t)), h('span', { style: { top: '50%' } }, '−∞'));
    } else fill(l.scale);
  }

  /**
   * Waveform from the real samples. A few samples per pixel or fewer: the wave itself as a smooth line
   * (dots on the samples when they are far apart). More: the lowest and highest sample of each pixel.
   */
  private drawSamples(ctx: CanvasRenderingContext2D, data: Float32Array, s: WaveSamples, W: number, mid: number, sel: [number, number] | null): void {
    const sr = s.sampleRate, spp = (this.len * sr) / W;
    const amp = mid - 2;
    const posAt = (t: number) => (this.o(t) - s.first) * sr;
    if (spp > 4) {
      for (let x = 0; x < W; x++) {
        const t0 = this.start + (x / W) * this.len, t1 = this.start + ((x + 1) / W) * this.len;
        const i0 = Math.floor(posAt(t0)), i1 = Math.max(i0 + 1, Math.floor(posAt(t1)));
        if (i1 <= 0 || i0 >= data.length) continue;
        const [lo, hi] = minMax(data, i0, i1);
        const g = this.gainAt((t0 + t1) / 2);
        ctx.fillStyle = sel && x >= sel[0] && x <= sel[1] ? WAVE_SEL : WAVE;
        ctx.fillRect(x, mid - hi * g * amp, 1, Math.max(1, (hi - lo) * g * amp));
      }
      return;
    }
    const xOf = (pos: number) => ((this.c(s.first + pos / sr) - this.start) / this.len) * W;
    // Samples in cut-out time are not drawn; the line jumps over the cut.
    const gone = (pos: number) => this.cuts.length > 0 && !!cutAt(s.first + pos / sr, this.cuts);
    const i0 = Math.max(0, Math.floor(posAt(this.start)) - 1), i1 = Math.min(data.length - 1, Math.ceil(posAt(this.start + this.len)) + 1);
    // Between samples: enough steps that the curve looks smooth (about one every 2 pixels).
    const sub = spp < 1 ? Math.min(32, Math.ceil(1 / spp / 2)) : 1;
    const line = () => {
      ctx.beginPath();
      let pen = false;
      for (let i = i0; i <= i1; i++) {
        for (let k = 0; k < (i < i1 ? sub : 1); k++) {
          const pos = i + k / sub;
          if (gone(pos)) { pen = false; continue; }
          const y = mid - waveAt(data, pos) * this.gainAt(this.c(s.first + pos / sr)) * amp;
          if (pen) ctx.lineTo(xOf(pos), y); else { ctx.moveTo(xOf(pos), y); pen = true; }
        }
      }
      ctx.stroke();
    };
    ctx.lineWidth = Math.max(1, 1.5 * devicePixelRatio);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = WAVE;
    line();
    if (sel) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(sel[0], 0, sel[1] - sel[0], mid * 2);
      ctx.clip();
      ctx.strokeStyle = WAVE_SEL;
      line();
      ctx.restore();
    }
    // Very close: a small square on each real sample.
    if (1 / spp >= 10) {
      const r = Math.max(1.5, 2 * devicePixelRatio);
      ctx.fillStyle = WAVE;
      for (let i = i0; i <= i1; i++) if (!gone(i)) ctx.fillRect(xOf(i) - r, mid - data[i] * this.gainAt(this.c(s.first + i / sr)) * amp - r, r * 2, r * 2);
    }
  }

  private bandAt(yFrac: number): number {
    const d = this.data!;
    const up = 1 - yFrac;
    if (this.scale === 'log') return up * d.bands;
    const hz = Math.max(d.minHz, up * d.maxHz);
    return (Math.log(hz / d.minHz) / Math.log(d.maxHz / d.minHz)) * d.bands;
  }

  private yForHz(hz: number): number {
    const d = this.data!;
    return this.scale === 'log' ? 1 - Math.log(hz / d.minHz) / Math.log(d.maxHz / d.minHz) : 1 - hz / d.maxHz;
  }

  private drawSpec(l: Lane): void {
    const [ctx, W, H] = this.sized(l.canvas);
    const d = this.data;
    if (!d) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); return; }
    const levels = this.detailFits() ? this.detailLevels(l.ch, W, H) : this.coarseLevels(l.ch, W, H);
    const img = ctx.createImageData(W, H);
    const px = img.data;
    const lo = Math.round((this.floor / 100) * 200), span = Math.max(1, 255 - lo);
    const sel = this.selPx(W);
    for (let x = 0; x < W; x++) {
      const inSel = !!sel && x >= sel[0] && x <= sel[1];
      for (let y = 0; y < H; y++) {
        const v = levels[y * W + x];
        const n = v <= lo ? 0 : LIFT[Math.min(255, Math.round(((v - lo) / span) * 255))];
        const i = (y * W + x) * 4;
        let r = LUT[n * 3], g = LUT[n * 3 + 1], b2 = LUT[n * 3 + 2];
        if (inSel) { r = r + (255 - r) * 0.35; g = g + (255 - g) * 0.35; b2 = b2 + (255 - b2) * 0.35; }
        px[i] = r; px[i + 1] = g; px[i + 2] = b2; px[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    // Faded parts are shown darker, by how much quieter they will be.
    if (this.fin.len > 0 || this.fout.len > 0) {
      for (let x = 0; x < W; x++) {
        const g = this.gainAt(this.start + ((x + 0.5) / W) * this.len);
        if (g >= 0.999) continue;
        ctx.fillStyle = `rgba(0,0,0,${((1 - g) * 0.7).toFixed(3)})`;
        ctx.fillRect(x, 0, 1, H);
      }
      this.drawFadeLine(ctx, W, H);
    }
    // Hz labels from the top down; any that would crowd the one above is left out.
    const cssH = H / devicePixelRatio;
    let lastY = 14;
    const marks: Array<[number, number]> = [];
    for (const f of [...(this.scale === 'log' ? HZ_LOG : HZ_LIN)].reverse()) {
      if (f < d.minHz || f >= d.maxHz * 0.97) continue;
      const y = this.yForHz(f) * cssH;
      if (y - lastY >= 13 && cssH - y >= 6) { marks.push([y, f]); lastY = y; }
    }
    fill(l.scale, h('span', { style: { top: '0' } }, 'Hz'),
      marks.map(([y, f]) => h('span', { style: { top: `${y}px` } }, f >= 1000 ? `${f / 1000}k` : String(f))));
  }

  private drawRuler(): void {
    const [ctx, W, H] = this.sized(this.ruler);
    ctx.fillStyle = '#16191D';
    ctx.fillRect(0, 0, W, H);
    const dpr = devicePixelRatio;
    const lo = this.lo, total = (this.hi - lo) || this.len;
    const step = STEPS.find((s) => (s / this.len) * W >= 70 * dpr) ?? 3600;
    const minor = step / (step >= 60 ? 6 : 5);
    this.ticks = [];
    ctx.fillStyle = '#5A616B';
    // Marks counted from the stretch's start (0 for a whole file).
    for (let t = lo + Math.ceil((this.start - lo) / minor) * minor; t <= this.start + this.len; t += minor) {
      const x = Math.round(((t - this.start) / this.len) * W);
      ctx.fillRect(x, H - 4 * dpr, 1, 4 * dpr);
    }
    ctx.font = `${11 * dpr}px ${getComputedStyle(document.body).getPropertyValue('--font-mono') || 'monospace'}`;
    ctx.textBaseline = 'top';
    for (let t = lo + Math.ceil((this.start - lo) / step - 1e-9) * step; t <= this.start + this.len + 1e-9; t += step) {
      const x = Math.round(((t - this.start) / this.len) * W);
      this.ticks.push(t);
      ctx.fillStyle = '#8B929B';
      ctx.fillRect(x, H - 9 * dpr, 1, 9 * dpr);
      ctx.fillStyle = '#C3C8CE';
      // Leave room for the small "hms" tag at the left edge.
      if (t - lo > 1e-9 && x > 30 * dpr) ctx.fillText(fmtTime(t - lo, step, total), x + 3 * dpr, 3 * dpr);
    }
  }

  private drawOverview(): void {
    const [ctx, W, H] = this.sized(this.overview);
    ctx.fillStyle = '#0B0C0E';
    ctx.fillRect(0, 0, W, H);
    const d = this.data;
    if (!d) return;
    const mid = H / 2;
    ctx.fillStyle = '#2E8C5F';
    const blocks = d.lanes[0].peaks.length / 2, lo = this.lo, cur = (this.hi - lo) || 1;
    for (let x = 0; x < W; x++) {
      const b0 = Math.floor((this.o(lo + (x / W) * cur) / d.duration) * blocks), b1 = Math.max(b0 + 1, Math.floor((this.o(lo + ((x + 1) / W) * cur) / d.duration) * blocks));
      let m = 0;
      for (const lane of d.lanes) for (let b = b0; b < b1 && b < blocks; b++) m = Math.max(m, Math.abs(lane.peaks[b * 2]), Math.abs(lane.peaks[b * 2 + 1]));
      const a = (m / 32767) * (mid - 1);
      ctx.fillRect(x, mid - a, 1, Math.max(1, a * 2));
    }
    this.ovBox.style.left = `${((this.start - lo) / cur) * 100}%`;
    this.ovBox.style.width = `${Math.max(0.5, (this.len / cur) * 100)}%`;
  }

  // ---------- mouse ----------

  private timeAt(clientX: number): number {
    const r = this.lanes[0]?.canvas.getBoundingClientRect();
    if (!r || !r.width) return this.start;
    return this.start + Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * this.len;
  }

  private wireLanes(): void {
    const box = this.lanesBox;
    box.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || !this.data) return;
      if (this.tool === 'hand') { this.dragView(e); return; }
      const lane = this.lanes.find((l) => l.el === (e.target as Element).closest('.al-lane'));
      if (SPECTRAL_TOOLS.includes(this.tool) && lane?.kind === 'spec') { this.dragSpec(e, lane); return; }
      const t0 = e.shiftKey && this.sel ? (Math.abs(this.timeAt(e.clientX) - this.sel.a) < Math.abs(this.timeAt(e.clientX) - this.sel.b) ? this.sel.b : this.sel.a) : this.timeAt(e.clientX);
      const x0 = e.clientX;
      let selecting = e.shiftKey && !!this.sel;
      const move = (m: MouseEvent) => {
        if (!selecting && Math.abs(m.clientX - x0) > 3) selecting = true;
        if (selecting) { this.sel = { a: t0, b: this.timeAt(m.clientX) }; this.drawAll(); this.ev.select(this.sel); }
      };
      const up = (m: MouseEvent) => {
        window.removeEventListener('mousemove', move);
        window.removeEventListener('mouseup', up);
        if (selecting) {
          const a = Math.min(t0, this.timeAt(m.clientX)), b = Math.max(t0, this.timeAt(m.clientX));
          this.sel = b - a > 0.005 ? { a, b } : null;
          this.ev.select(this.sel);
          if (this.sel) this.ev.seek(this.sel.a);
        } else {
          this.sel = null;
          this.ev.select(null);
          this.ev.seek(this.timeAt(m.clientX));
        }
        this.drawAll();
      };
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
      e.preventDefault();
    });
    box.addEventListener('mousemove', (e) => this.hover(e));
    box.addEventListener('mouseleave', () => this.readout.classList.add('hidden'));
    box.addEventListener('wheel', (e) => {
      if (!this.data) return;
      e.preventDefault();
      // Wheel zooms around the pointer; Shift + wheel, or a sideways swipe, scrolls.
      const sideways = Math.abs(e.deltaX) > Math.abs(e.deltaY);
      if (!e.shiftKey && !sideways) {
        if (e.deltaY) this.ev.zoomAt(e.deltaY < 0 ? 1 / WHEEL_ZOOM : WHEEL_ZOOM, this.timeAt(e.clientX));
        return;
      }
      const dx = (sideways ? e.deltaX : e.deltaY) / 600;
      const next = Math.max(this.lo, Math.min(this.hi - this.len, this.start + dx * this.len));
      this.ev.view(next, this.len);
    }, { passive: false });
  }

  /** Hand tool: drag moves the view; a click without moving places the playhead. */
  private dragView(e: MouseEvent): void {
    const r = this.lanes[0]?.canvas.getBoundingClientRect();
    if (!r?.width) return;
    const x0 = e.clientX, start0 = this.start, len = this.len;
    let moved = false;
    this.lanesBox.classList.add('grabbing');
    const move = (m: MouseEvent) => {
      if (!moved && Math.abs(m.clientX - x0) > 3) moved = true;
      if (moved) this.ev.view(Math.max(this.lo, Math.min(this.hi - len, start0 - ((m.clientX - x0) / r.width) * len)), len);
    };
    const up = (m: MouseEvent) => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      this.lanesBox.classList.remove('grabbing');
      if (!moved) this.ev.seek(this.timeAt(m.clientX));
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    e.preventDefault();
  }

  /** Fade handle: left / right sets the length, up / down bends the curve (A8). */
  private wireFade(el: HTMLElement, which: 'in' | 'out'): void {
    el.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || !this.data) return;
      e.preventDefault();
      e.stopPropagation();
      const y0 = e.clientY;
      const start = which === 'in' ? this.fin : this.fout;
      const D = this.duration;
      const body = this.lanesBox.getBoundingClientRect();
      const show = (m: MouseEvent, f: Fade) => {
        this.readout.textContent = `Fade ${which} · ${f.len.toFixed(3)} s · ${CURVE_NAMES[f.curve + 2]}`;
        this.readout.classList.remove('hidden');
        this.readout.style.left = which === 'in' ? `${m.clientX - body.left + 14}px` : '';
        this.readout.style.right = which === 'out' ? `${body.right - m.clientX + 14}px` : '';
        this.readout.style.top = `${Math.max(4, m.clientY - body.top + 14)}px`;
      };
      const next = (m: MouseEvent): [Fade, Fade] => {
        const t = this.timeAt(m.clientX);
        const f: Fade = { len: Math.max(0, which === 'in' ? t : D - t), curve: start.curve - Math.round((m.clientY - y0) / 28) };
        return which === 'in' ? fitFades(D, f, this.fout, 'in') : fitFades(D, this.fin, f, 'out');
      };
      el.classList.add('dragging');
      const move = (m: MouseEvent) => {
        const [a, b] = next(m);
        this.fin = a; this.fout = b;
        this.drawAll();
        show(m, which === 'in' ? a : b);
        this.ev.fades(a, b, false);
      };
      const up = (m: MouseEvent) => {
        window.removeEventListener('mousemove', move);
        window.removeEventListener('mouseup', up);
        el.classList.remove('dragging');
        this.readout.classList.add('hidden');
        const [a, b] = next(m);
        this.ev.fades(a, b, true);
      };
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
    });
  }

  private wireOverview(): void {
    const ov = this.overview.parentElement!;
    ov.addEventListener('mousedown', (e) => {
      if (!this.data) return;
      const r = ov.getBoundingClientRect();
      const lo = this.lo, hi = this.hi;
      const at = (x: number) => lo + ((x - r.left) / r.width) * (hi - lo);
      const inBox = at(e.clientX) >= this.start && at(e.clientX) <= this.start + this.len;
      const grab = inBox ? at(e.clientX) - this.start : this.len / 2;
      const go = (x: number) => this.ev.view(Math.max(lo, Math.min(hi - this.len, at(x) - grab)), this.len);
      go(e.clientX);
      const move = (m: MouseEvent) => go(m.clientX);
      const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); };
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
      e.preventDefault();
    });
  }

  private hover(e: MouseEvent): void {
    const d = this.data;
    if (!d || this.el.querySelector('.al-fade.dragging')) return;
    const laneEl = (e.target as Element).closest('.al-lane');
    const lane = this.lanes.find((l) => l.el === laneEl);
    if (!lane) { this.readout.classList.add('hidden'); return; }
    const r = lane.canvas.getBoundingClientRect();
    const t = this.timeAt(e.clientX), tf = this.o(t);
    const yf = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    const p = (n: number) => String(n).padStart(2, '0');
    const tr = Math.max(0, t - this.lo);
    const time = `${p(Math.floor(tr / 60))}:${p(Math.floor(tr % 60))}.${String(Math.floor((tr % 1) * 1000)).padStart(3, '0')}`;
    let text: string;
    if (lane.kind === 'spec' && this.detailFits()) {
      const dd = this.detail!, binHz = dd.sampleRate / dd.fft;
      const col = Math.max(0, Math.min(dd.cols - 1, Math.floor(((t - this.start) / this.len) * dd.cols)));
      const hz = this.hzAt(yf);
      const v = dd.lanes[lane.ch][col * dd.bins + Math.max(0, Math.min(dd.bins - 1, Math.round(hz / binHz)))];
      text = `${time} · ${hz >= 1000 ? (hz / 1000).toFixed(2) + ' kHz' : Math.round(hz) + ' Hz'} · ${v ? Math.round(d.floorDb + (v / 255) * -d.floorDb) + ' dB' : 'silent'}`;
    } else if (lane.kind === 'spec') {
      const band = Math.max(0, Math.min(d.bands - 1, Math.floor(this.bandAt(yf))));
      const col = Math.max(0, Math.min(d.cols - 1, Math.floor((tf / d.duration) * d.cols)));
      const v = d.lanes[lane.ch].spec[col * d.bands + band];
      const hz = bandHz(band + 0.5, d.bands, d.minHz, d.maxHz);
      text = `${time} · ${hz >= 1000 ? (hz / 1000).toFixed(hz >= 10000 ? 0 : 1) + ' kHz' : Math.round(hz) + ' Hz'} · ${v ? Math.round(d.floorDb + (v / 255) * -d.floorDb) + ' dB' : 'silent'}`;
    } else {
      const pk = d.lanes[lane.ch].peaks, perSec = d.sampleRate / d.block;
      const b = Math.max(0, Math.min(pk.length / 2 - 1, Math.floor(tf * perSec)));
      const a = Math.max(Math.abs(pk[b * 2]), Math.abs(pk[b * 2 + 1])) / 32767;
      text = `${time} · ${a > 0 ? (20 * Math.log10(a)).toFixed(1) + ' dB' : '−∞ dB'}`;
    }
    this.readout.textContent = text;
    this.readout.classList.remove('hidden');
    const body = this.lanesBox.getBoundingClientRect();
    const flip = e.clientX - body.left > body.width - 240;
    this.readout.style.left = flip ? '' : `${e.clientX - body.left + 12}px`;
    this.readout.style.right = flip ? `${body.right - e.clientX + 12}px` : '';
    this.readout.style.top = `${Math.max(4, e.clientY - body.top - 28)}px`;
  }
}
