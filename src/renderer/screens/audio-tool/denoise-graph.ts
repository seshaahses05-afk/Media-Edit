// The DeNoise window's graph: the noise print (red), the sound at the playhead as
// it was (blue) and as it comes out (green), over the frequencies; and the reduction curve (yellow) with a point at
// each of CURVE_HZ — drag a point up to take more noise off there, down to spare that range.
import { CURVE_HZ, NOISE_FFT, type NoisePrint } from '../../../core/audio/denoise.js';

const LO = 20;
/** Level of a frequency curve as dB below a full-scale tone. */
const dbOf = (m: number) => 20 * Math.log10(Math.max(1e-9, m) / (NOISE_FFT / 4));
const TOP = 0, BOTTOM = -100;

export interface GraphData {
  noise: NoisePrint;
  /** Magnitudes per bin (NOISE_FFT / 2 + 1) at the playhead, or null when not playing. */
  orig: Float64Array | null;
  out: Float64Array | null;
  curve: number[];
}

export class DenoiseGraph {
  readonly canvas = document.createElement('canvas');
  private data: GraphData | null = null;
  private drag = -1;

  constructor(private readonly onCurve: (curve: number[], done: boolean) => void) {
    this.canvas.className = 'dn-graph';
    this.canvas.width = 1040;
    this.canvas.height = 400;
    this.canvas.setAttribute('aria-label', 'Noise print (red), original (blue), result (green) at each frequency; the yellow reduction curve can be dragged');
    this.canvas.addEventListener('mousedown', (e) => this.down(e));
    this.canvas.addEventListener('mousemove', (e) => { if (this.drag < 0) this.canvas.style.cursor = this.handleAt(e) >= 0 ? 'ns-resize' : ''; });
  }

  private get hi(): number { return (this.data?.noise.sampleRate ?? 48000) / 2; }
  private x(hz: number): number { return (Math.log(hz / LO) / Math.log(this.hi / LO)) * this.canvas.width; }
  /** The curve's height: 1 (take all) at the top band, 0 (spare) at the bottom. */
  private cy(v: number): number { const H = this.canvas.height; return 18 + (1 - v) * (H - 46); }

  private handleAt(e: MouseEvent): number {
    if (!this.data) return -1;
    const r = this.canvas.getBoundingClientRect(), k = this.canvas.width / r.width, px = (e.clientX - r.left) * k, py = (e.clientY - r.top) * k;
    let best = -1, d = 22;
    CURVE_HZ.forEach((hz, i) => {
      if (hz >= this.hi) return;
      const dd = Math.hypot(this.x(hz) - px, this.cy(this.data!.curve[i]) - py);
      if (dd < d) { d = dd; best = i; }
    });
    return best;
  }

  private down(e: MouseEvent): void {
    const i = this.handleAt(e);
    if (i < 0 || !this.data) return;
    e.preventDefault();
    this.drag = i;
    const r = this.canvas.getBoundingClientRect(), k = this.canvas.width / r.width, H = this.canvas.height;
    const set = (m: MouseEvent, done: boolean) => {
      const py = (m.clientY - r.top) * k, v = Math.max(0, Math.min(1, 1 - (py - 18) / (H - 46)));
      const curve = [...this.data!.curve];
      curve[i] = Math.round(v * 100) / 100;
      this.onCurve(curve, done);
    };
    const move = (m: MouseEvent) => set(m, false);
    const up = (m: MouseEvent) => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); this.drag = -1; set(m, true); };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }

  draw(d: GraphData): void {
    this.data = d;
    const c = this.canvas, g = c.getContext('2d')!, W = c.width, H = c.height, css = getComputedStyle(c);
    const y = (db: number) => ((TOP - db) / (TOP - BOTTOM)) * H;
    g.clearRect(0, 0, W, H);
    g.strokeStyle = css.getPropertyValue('--border') || '#2E333A';
    g.lineWidth = 1;
    g.fillStyle = css.getPropertyValue('--muted') || '#8B929B';
    g.font = `${Math.round(H / 20)}px sans-serif`;
    for (const hz of [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000]) {
      if (hz >= this.hi) continue;
      g.beginPath(); g.moveTo(this.x(hz), 0); g.lineTo(this.x(hz), H); g.stroke();
      const label = hz >= 1000 ? `${hz / 1000}k` : String(hz), tw = g.measureText(label).width;
      g.fillText(label, Math.min(this.x(hz) + 3, W - tw - 3), H - 4);
    }
    for (let db = -20; db > BOTTOM; db -= 20) { g.beginPath(); g.moveTo(0, y(db)); g.lineTo(W, y(db)); g.stroke(); g.fillText(`${db} dB`, 3, y(db) - 3); }
    const sr = d.noise.sampleRate;
    const path = (mags: ArrayLike<number>) => {
      g.beginPath(); g.moveTo(0, H);
      for (let k = 1; k < mags.length; k++) { const hz = (k * sr) / NOISE_FFT; if (hz >= LO && hz <= this.hi) g.lineTo(this.x(hz), y(dbOf(mags[k]))); }
      g.lineTo(W, H); g.closePath();
    };
    path(d.noise.mags); g.fillStyle = '#E5534B55'; g.fill(); g.strokeStyle = '#E5534B'; g.stroke();
    if (d.orig) { path(d.orig); g.strokeStyle = '#4C9EFF'; g.lineWidth = 1.5; g.stroke(); }
    if (d.out) { path(d.out); g.fillStyle = '#45E39740'; g.fill(); g.strokeStyle = '#45E397'; g.lineWidth = 1.5; g.stroke(); }
    // The reduction curve and its points.
    const pts = CURVE_HZ.map((hz, i) => [this.x(Math.min(hz, this.hi)), this.cy(d.curve[i])] as const).filter((_p, i) => CURVE_HZ[i] < this.hi);
    g.strokeStyle = '#FFC94D'; g.lineWidth = 2;
    g.beginPath(); pts.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py))); g.stroke();
    for (const [px, py] of pts) { g.beginPath(); g.arc(px, py, 7, 0, Math.PI * 2); g.fillStyle = '#FFC94D'; g.fill(); g.strokeStyle = '#0B0C0E'; g.stroke(); }
    // Which way is more: beside the curve's first point, clear of the points.
    g.fillStyle = '#FFC94D';
    g.fillText('more ↑', this.x(22), 16);
    g.fillText('less ↓', this.x(22), H - 24);
  }
}
