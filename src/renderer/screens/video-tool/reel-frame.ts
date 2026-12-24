// Reel edit's Reframe tool: the move / scale / turn box on the reel picture for the
// part at the playhead, as in Multicam. For the video being reframed the box and the panel are Reframe's own (the
// framing is shared with the Reframe tab, keyframes included); an added clip or photo has its own place instead.
// A selected layer gets the same box, and its panel has its opacity and volume too.
import { clipRect, placeFor, type ClipPlace } from '../../../core/reel/clip-place.js';
import { showContextMenu } from '../../components/context-menu.js';
import { layerPlace, type ReelLayer } from '../../../core/reel/reel-layer.js';
import type { ReelPart } from '../../../core/reel/reel.js';
import { h } from '../../lib/dom.js';
import { icon } from '../../icons/icons.js';
import { syncRange } from '../../lib/range-fill.js';
import { PoseBox, type Placed, type PoseBoxHost } from './pose-box.js';
import type { Preview } from './preview.js';
import type { ReelCtx } from './reel-actions.js';
import { mediaSize, type Media } from './reel-draw.js';
import { reframeBoxHost } from './reframe-box.js';

/** What the box works on: the part at the playhead (the video itself or an added clip), or the selected layer. */
type Target = { part: ReelPart; media: Media | null; layer?: undefined } | { layer: ReelLayer; media: Media; part?: undefined };

export class ReelFrame {
  private box: PoseBox;
  /** The part the panel was made for: the panel follows the playhead from part to part. */
  private shownFor: number | null = null;

  constructor(private readonly c: ReelCtx, stage: HTMLElement, private readonly canvas: HTMLCanvasElement, private readonly preview: Preview) {
    this.box = new PoseBox(stage, canvas, this.boxHost(), { moveInside: true, canvasEvents: true });
  }

  /** After each drawing: the box shows while the Reframe tool, or a layer's, is open. */
  refresh(): void {
    const on = this.c.tool === 'reframe' || (this.c.tool === 'layer' || this.c.tool === 'image');
    this.box.refresh(on);
    const id = this.c.tool === 'reframe' ? this.c.player.current()?.part.id ?? null : null;
    if (id !== this.shownFor) { this.shownFor = id; if (id !== null) queueMicrotask(() => this.c.render()); }
  }

  /**
   * Right-click on the reel's picture: Video transform opens the box for the part at the playhead (Reframe for
   * the video itself, the clip's own place for an added clip); Reset, Fill and Fit act on it at once.
   */
  menu(e: MouseEvent): void {
    if (!this.c.player.current()) return;
    const open = () => { if (this.c.tool !== 'reframe' && this.c.tool !== 'layer' && this.c.tool !== 'image') { this.c.tool = 'reframe'; this.c.render(); } };
    const then = (f: () => void) => () => { open(); queueMicrotask(() => { this.box.refresh(true); f(); }); };
    showContextMenu(e, [
      { label: 'Video transform', run: open },
      'separator',
      { label: 'Reset', run: then(() => this.box.reset()) },
      { label: 'Fill the frame', run: then(() => this.box.fit('fill')) },
      { label: 'Fit the frame', run: then(() => this.box.fit('fit')) },
    ]);
  }

  /** Starts moving the selected layer at once (it was just clicked on the picture). */
  grab(e: MouseEvent): void { this.box.grab(e); }

  private target(): Target | null {
    const sel = this.c.sel;
    if ((this.c.tool === 'layer' || this.c.tool === 'image')) {
      const l = sel?.kind === 'layer' ? this.c.st().layers.find((x) => x.id === sel.id) : undefined, t = this.c.player.t;
      return l && t >= l.start && t < l.start + l.length ? { layer: l, media: this.c.player.layerMedia(l) } : null;
    }
    const cur = this.c.player.current();
    return cur ? { part: cur.part, media: cur.media } : null;
  }

  /** An added clip's or layer's size and the reel's frame, when both are known. */
  private fileFrame(media: Media | null): { mw: number; mh: number; W: number; H: number } | null {
    const f = this.preview.outputSize(), m = media ? mediaSize(media) : null;
    return f && m?.w && m.h ? { mw: m.w, mh: m.h, W: f.w, H: f.h } : null;
  }

  private setPlace(id: number, place: ClipPlace | undefined, record: boolean): void {
    const parts = this.c.st().parts.map((p) => {
      if (p.id !== id) return p;
      const { place: _old, ...rest } = p;
      return place ? { ...rest, place } : rest;
    });
    this.c.set({ parts }, record);
  }

  private setLayer(id: number, change: Partial<ReelLayer>, record: boolean): void {
    this.c.set({ layers: this.c.st().layers.map((l) => (l.id !== id ? l : { ...l, ...change })) }, record);
  }

  /** The main video's picture (not a clip or layer) is under (clientX, clientY) on the reel picture. */
  onPicture(clientX: number, clientY: number): boolean {
    const cur = this.c.player.current(), f = this.preview.outputSize();
    const p = cur && !cur.part.src ? reframeBoxHost(this.preview).placed() : cur?.part.src ? this.clipPlaced(cur.part, cur.media) : null;
    if (!p || !f) return false;
    const r = this.canvas.getBoundingClientRect(), k = f.w / Math.max(1, r.width);
    const a = (-p.r * Math.PI) / 180, dx = (clientX - r.left) * k - p.cx, dy = (clientY - r.top) * k - p.cy;
    return Math.abs(dx * Math.cos(a) - dy * Math.sin(a)) <= p.w / 2 && Math.abs(dx * Math.sin(a) + dy * Math.cos(a)) <= p.h / 2;
  }

  private clipPlaced(part: ReelPart, media: Media | null): Placed | null {
    const f = this.fileFrame(media);
    if (!f) return null;
    const r = clipRect(part.place, f.mw, f.mh, f.W, f.H);
    return { cx: r.cx, cy: r.cy, w: r.w, h: r.h, r: r.r, s: r.z };
  }

  private boxHost(): PoseBoxHost {
    const main = reframeBoxHost(this.preview);
    return {
      frame: () => {
        const t = this.target();
        if (!t) return null;
        if (t.part && !t.part.src) return main.frame();
        const f = this.fileFrame(t.media);
        return f ? { w: f.W, h: f.H } : null;
      },
      placed: () => {
        const t = this.target();
        if (!t) return null;
        if (t.part) return t.part.src ? this.clipPlaced(t.part, t.media) : main.placed();
        const f = this.fileFrame(t.media);
        if (!f) return null;
        const r = clipRect(layerPlace(t.layer, f.mw, f.mh), f.mw, f.mh, f.W, f.H);
        return { cx: r.cx, cy: r.cy, w: r.w, h: r.h, r: r.r, s: r.z };
      },
      change: (to, from, done) => {
        const t = this.target();
        if (t?.part && !t.part.src) { main.change(to, from, done); return; }
        const f = t ? this.fileFrame(t.media) : null;
        if (!t || !f) return;
        const place = placeFor(f.mw, f.mh, f.W, f.H, to.cx, to.cy, to.s, to.r);
        if (t.part) this.setPlace(t.part.id, place, done); else this.setLayer(t.layer.id, { place }, done);
      },
      reset: () => {
        const t = this.target();
        if (t?.part && !t.part.src) main.reset();
        else if (t?.part) this.setPlace(t.part.id, undefined, true);
        else if (t) this.setLayer(t.layer.id, { place: undefined }, true);
      },
    };
  }

  /** A slider row: label, range and its value. */
  private slider(label: string, value: number, lo: number, hi: number, unit: string, set: (v: number, record: boolean) => void): HTMLElement {
    const text = h('span', { class: 'mono rp-val' }, `${Math.round(value)}${unit}`);
    const put = (v: number, record: boolean) => { text.textContent = `${v}${unit}`; set(v, record); };
    const input = h('input', {
      type: 'range', min: String(lo), max: String(hi), step: '1', value: String(Math.round(value)), 'aria-label': label,
      onInput: (e: Event) => put(Number((e.target as HTMLInputElement).value), false),
      onChange: (e: Event) => put(Number((e.target as HTMLInputElement).value), true),
    }) as HTMLInputElement;
    syncRange(input);
    return h('label', { class: 'rp-slider' }, h('span', null, label), input, text);
  }

  /** The four place sliders for a file's place `p` (`put` gets the whole new place). */
  private placeSliders(p: ClipPlace, put: (place: ClipPlace, record: boolean) => void): HTMLElement[] {
    const one = (label: string, key: 'x' | 'y' | 'z' | 'r', lo: number, hi: number, unit: string) =>
      this.slider(label, p[key], lo, hi, unit, (v, record) => put({ ...p, [key]: v }, record));
    return [one('Left / right', 'x', 0, 100, '%'), one('Up / down', 'y', 0, 100, '%'), one('Scale', 'z', 20, 400, '%'), one('Rotation', 'r', -180, 180, '°')];
  }

  /** The tool's panel: Reframe's own settings for the video, or the added clip's place. */
  sheet(): HTMLElement {
    const cur = this.c.player.current();
    if (!cur) return h('div', { class: 'rp-frame' });
    if (!cur.part.src) return h('div', { class: 'rp-frame' }, ...this.c.host.reframeControls());
    const f = this.fileFrame(cur.media);
    if (!f) return h('div', { class: 'rp-frame' });
    const p = cur.part.place ?? placeFor(f.mw, f.mh, f.W, f.H, f.W / 2, f.H / 2, 100, 0);
    return h('div', { class: 'rp-frame' },
      ...this.placeSliders({ ...p, w: f.mw, h: f.mh }, (place, record) => this.setPlace(cur.part.id, place, record)),
      h('button', { class: 'btn', disabled: !cur.part.place, onClick: () => this.setPlace(cur.part.id, undefined, true) }, icon('undo', 15), 'Fill the frame'));
  }

  /** The selected layer's panel: place, opacity, volume (a video with sound), and Delete. */
  layerSheet(remove: () => void): HTMLElement {
    const sel = this.c.sel, l = sel?.kind === 'layer' ? this.c.st().layers.find((x) => x.id === sel.id) : undefined;
    if (!l) return h('div', { class: 'rp-frame' });
    const f = this.fileFrame(this.c.player.layerMedia(l));
    const set = (change: Partial<ReelLayer>, record: boolean) => this.setLayer(l.id, change, record);
    return h('div', { class: 'rp-frame' },
      ...(f ? this.placeSliders(layerPlace(l, f.mw, f.mh), (place, record) => set({ place }, record)) : []),
      this.slider('Opacity', l.opacity, 0, 100, '%', (v, record) => set({ opacity: v }, record)),
      l.hasAudio ? this.slider('Volume', l.volume, 0, 200, '%', (v, record) => set({ volume: v }, record)) : null,
      h('div', { class: 'rp-sheet-row' },
        h('button', { class: 'btn', disabled: !l.place, onClick: () => set({ place: undefined }, true) }, icon('undo', 15), 'Reset place'),
        h('button', { class: 'btn', onClick: remove }, icon('trash', 15), 'Delete')));
  }
}
