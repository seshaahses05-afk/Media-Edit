// Video tool preview (VIDEO_TAB_SPEC §3, §6): the picture with its timecode; in Reframe, a green
// frame box (outside darkened), the optional safe-zone guide, and a live Output preview. Drag the frame box, or
// the picture in the Output preview, to move it; the mouse wheel zooms. The
// Output preview also has the move / scale / turn box.
// Upper video tracks are drawn over the picture by OverlayView.
import { pixelScale } from '../../lib/perf.js';
import { showContextMenu } from '../../components/context-menu.js';
import { placePicture, poseForPlace, clampPose, type FramePose } from '../../../core/edit/reframe.js';
import type { FillMode } from '../../../shared/types.js';
import { h } from '../../lib/dom.js';
import type { OverlayView } from './overlay-view.js';
import { PoseBox } from './pose-box.js';
import { reframeBoxHost, type ReframeSource } from './reframe-box.js';
import type { SeqClock } from './seq-clock.js';

/** `src`: the framed clip's picture size (each clip is framed on its own; the preview may still be loading it). */
/** `cell` (Split screen's grid): the framed clip's box in the output, in its pixels; the clip is framed inside it. */
export interface ReframeView {
  w: number; h: number; fill: FillMode; color: string; pose: FramePose; safe: boolean; label: string; src?: { w: number; h: number };
  cell?: { x: number; y: number; w: number; h: number };
}

/** Where the framed picture is framed: its grid box (always covered), or the whole output frame. */
export function frameArea(rf: ReframeView): { x: number; y: number; w: number; h: number; fit: boolean } {
  return rf.cell ? { ...rf.cell, fit: false } : { x: 0, y: 0, w: rf.w, h: rf.h, fit: rf.fill !== 'crop' };
}

/** Called while the picture is dragged or zoomed (`done` when the change is finished, for Undo). */
export type PoseListener = (pose: FramePose, done: boolean) => void;

export class Preview implements ReframeSource {
  readonly video = h('video', { class: 'vt-video', preload: 'auto', playsInline: true }) as HTMLVideoElement;
  readonly el: HTMLElement;
  private box = h('div', { class: 'vt-picture' });
  private tc = h('span', { class: 'vt-tc mono' });
  private fadeBadge = h('span', { class: 'vt-fade-badge hidden' });
  private crop = h('span', { class: 'vt-crop hidden' });
  private cropLabel = h('span', { class: 'vt-crop-label' });
  private safe = h('span', { class: 'vt-safe', 'aria-hidden': 'true' },
    h('span', { style: { left: '6%', right: '18%', bottom: '4%', height: '16%' } }),
    h('span', { style: { right: '4%', top: '45%', bottom: '4%', width: '10%' } }),
    h('span', { style: { left: '6%', right: '6%', top: '3%', height: '7%' } }));
  private outWrap = h('div', { class: 'vt-out hidden' });
  private out = h('canvas', { class: 'vt-out-canvas', 'aria-label': 'Output preview' });
  private outSize = h('div', { class: 'mono vt-out-size' });
  /** Under the Output preview: the Reel edit button. */
  readonly outActions = h('div', { class: 'vt-out-actions' });
  private rf: ReframeView | null = null;
  private rotate = 0;
  /** Cut's own output shape; null: the video's own. */
  private shape: { w: number; h: number; label?: string } | null = null;
  /**
   * The output frame made plain: with Cut's own shape, an outline round the frame, the
   * outside dimmed, its size on it, the timecode in its corner, and (Show safe zone guide) where Instagram's buttons
   * and caption sit. Preview only; nothing of it is exported.
   */
  private frameEl = h('div', { class: 'vt-shape-frame hidden', 'aria-hidden': 'true' });
  private frameLabel = h('span', { class: 'vt-shape-label' });
  private frameSafe = h('span', { class: 'vt-safe hidden' },
    h('span', { style: { left: '6%', right: '18%', bottom: '4%', height: '16%' } }),
    h('span', { style: { right: '4%', top: '45%', bottom: '4%', width: '10%' } }),
    h('span', { style: { left: '6%', right: '6%', top: '3%', height: '7%' } }));
  private raf = 0;
  private onPose: PoseListener | null = null;
  private wheelTimer = 0;
  private layers: OverlayView | null = null;
  /**
   * Captions and the reel's other rows on the picture: over the video in Cut, on the output preview in
   * Reframe. Draws on a W × H canvas; set by the Video tool (null: none).
   */
  captions: ((ctx: CanvasRenderingContext2D, W: number, H: number) => void) | null = null;
  private caps = h('canvas', { class: 'vt-capcanvas', 'aria-hidden': 'true' }) as HTMLCanvasElement;
  /** Type and Shapes: a click on the picture (true when it was used). */
  onPicture: ((e: MouseEvent) => boolean) | null = null;
  private capsRaf = 0;
  /** V1 hidden: black under the upper tracks. */
  private mainHidden = false;
  /** R8: the box on the Output preview (the canvas itself still moves and zooms the picture). */
  private outBox: PoseBox;

  constructor() {
    this.crop.append(this.safe, this.cropLabel);
    this.frameEl.append(this.frameSafe, this.frameLabel);
    this.box.append(this.video, this.caps, this.crop, this.frameEl, this.fadeBadge, this.tc);
    // Type and Shapes are clicked on the picture: over the video in Cut, on the output preview in Reframe.
    for (const c of [this.caps, this.outWrap]) c.addEventListener('mousedown', (e) => { if (this.onPicture?.(e as MouseEvent)) e.stopImmediatePropagation(); }, { capture: true });
    // Cut has no drawing loop of its own: the captions follow the video while it plays, and after each jump.
    for (const ev of ['seeked', 'loadeddata', 'timeupdate']) this.video.addEventListener(ev, () => this.drawCaps());
    this.video.addEventListener('play', () => { const tick = () => { this.drawCaps(); if (!this.video.paused) this.capsRaf = requestAnimationFrame(tick); }; cancelAnimationFrame(this.capsRaf); tick(); });
    this.outWrap.append(h('div', { class: 'section-label' }, 'Output preview'), this.out, this.outSize, this.outActions);
    this.el = h('div', { class: 'vt-preview' }, h('div', { class: 'vt-picture-wrap' }, this.box), this.outWrap);
    new ResizeObserver(() => this.layout()).observe(this.box);
    this.video.addEventListener('loadedmetadata', () => this.layout());
    this.wireDrag(this.crop, 'frame');
    this.wireDrag(this.out, 'picture');
    for (const el of [this.box, this.out] as HTMLElement[]) el.addEventListener('wheel', (e) => this.wheelZoom(e), { passive: false });
    this.outBox = new PoseBox(this.outWrap, this.out, reframeBoxHost(this), { moveInside: false, canvasEvents: false });
    this.out.addEventListener('dblclick', () => { if (this.rf) this.applyPose({ x: 50, y: 50, z: 100, r: 0 }, true); });
    // Video transform: the framing's choices on a right-click on the Output preview.
    this.out.addEventListener('contextmenu', (e) => {
      if (!this.rf) return;
      showContextMenu(e, [
        { label: 'Video transform', run: () => this.outBox.refresh(true) },
        'separator',
        { label: 'Reset', run: () => this.outBox.reset() },
        { label: 'Fill the frame', run: () => this.outBox.fit('fill') },
        { label: 'Fit the frame', run: () => this.outBox.fit('fit') },
      ]);
    });
  }

  /** The captions follow the sequence's clock, not the video's own time. */
  follow(clock: SeqClock): void {
    clock.onTime(() => this.drawCaps());
  }

  reframePlace(): { rf: ReframeView; vw: number; vh: number } | null {
    const s = this.srcDims();
    return this.rf && s ? { rf: this.rf, vw: s.w, vh: s.h } : null;
  }

  /** The framed picture's size: the clip's, or the video shown. */
  private srcDims(): { w: number; h: number } | null {
    const v = this.video, s = this.rf?.src;
    if (s?.w && s.h) return s;
    return v.videoWidth && v.videoHeight ? { w: v.videoWidth, h: v.videoHeight } : null;
  }

  /** A new pose from a box, through Reframe's own handling. */
  applyPose(p: FramePose, done: boolean): void {
    this.onPose?.(clampPose(p), done);
  }

  /** Upper video tracks: their layer goes over the picture (Trim, Clips) and they are drawn on the Output preview. */
  /** The picture's box (Cut's picture canvas sits in it). */
  get pictureBox(): HTMLElement { return this.box; }

  attachLayers(view: OverlayView): void {
    this.layers = view;
    this.box.insertBefore(view.layer, this.crop);
  }

  setMainHidden(on: boolean): void {
    this.mainHidden = on;
    this.video.classList.toggle('vt-hidden', on);
  }

  /** Reframe: dragging or zooming the picture calls `fn`. */
  setPoseListener(fn: PoseListener): void {
    this.onPose = fn;
  }

  /**
   * Drag to move: the green frame on the big picture (the frame follows the mouse, so the picture moves the
   * other way in the output), or the picture in the Output preview (it follows the mouse).
   */
  private wireDrag(el: HTMLElement, what: 'frame' | 'picture'): void {
    el.addEventListener('mousedown', (e) => {
      const rf = this.rf, v = this.video;
      if (e.button !== 0 || !rf) return;
      // A clip of an upper video track under the mouse is moved instead of the picture.
      if (what === 'picture' && this.layers?.grabOnCanvas(e, this.out)) return;
      // A clip clicked on the Output preview is the one framed now.
      const live = this.rf ?? rf, d = this.srcDims();
      if (!d || !this.onPose) return;
      e.preventDefault();
      const a = frameArea(live), fit = a.fit;
      const start = placePicture(d.w, d.h, a.w, a.h, fit, live.pose);
      const c = this.content();
      // Output pixels per screen pixel moved. Moving the frame over the source moves the picture the other way,
      // turned by the rotation; in the Output preview the picture simply follows the mouse.
      const k = what === 'frame' ? -(start.s * d.w) / (c.s * c.vw) : live.w / Math.max(1, this.out.clientWidth);
      const turn = what === 'frame' ? (live.pose.r * Math.PI) / 180 : 0;
      const x0 = e.clientX, y0 = e.clientY;
      let last = live.pose;
      el.classList.add('dragging');
      const move = (m: MouseEvent) => {
        const dx = (m.clientX - x0) * k, dy = (m.clientY - y0) * k;
        const ox = dx * Math.cos(turn) - dy * Math.sin(turn), oy = dx * Math.sin(turn) + dy * Math.cos(turn);
        last = poseForPlace(d.w, d.h, a.w, a.h, fit, live.pose.z, start.left + ox, start.top + oy, live.pose);
        this.onPose?.(last, false);
      };
      const up = () => {
        window.removeEventListener('mousemove', move);
        window.removeEventListener('mouseup', up);
        el.classList.remove('dragging');
        this.onPose?.(last, true);
      };
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);
    });
  }

  /** Mouse wheel over the picture or the Output preview: zoom in / out. */
  private wheelZoom(e: WheelEvent): void {
    const rf = this.rf;
    if (!rf || !this.onPose || !e.deltaY) return;
    e.preventDefault();
    const pose = clampPose({ ...rf.pose, z: rf.pose.z * (e.deltaY < 0 ? 1.08 : 1 / 1.08) });
    this.onPose(pose, false);
    clearTimeout(this.wheelTimer);
    this.wheelTimer = window.setTimeout(() => this.onPose?.(pose, true), 400);
  }

  setTimecode(text: string): void {
    this.tc.textContent = text;
  }

  setFadeBadge(text: string): void {
    this.fadeBadge.textContent = text;
    this.fadeBadge.classList.toggle('hidden', !text);
  }

  /** Trim's rotation, shown by turning the picture (the file is only turned when saving). */
  /** Cut's own output shape: the frame drawn in it (null: the video's own shape). */
  setShape(shape: { w: number; h: number; label?: string } | null, safe = false): void {
    this.frameSafe.classList.toggle('hidden', !safe);
    if (this.shape?.w === shape?.w && this.shape?.h === shape?.h && this.shape?.label === shape?.label) return;
    this.shape = shape;
    this.placeLayers();
  }

  setRotation(cw: number): void {
    this.rotate = ((cw % 360) + 360) % 360;
    const bw = this.box.clientWidth || 16, bh = this.box.clientHeight || 9;
    const side = this.rotate === 90 || this.rotate === 270;
    this.video.style.transform = this.rotate ? `rotate(${this.rotate}deg)${side ? ` scale(${Math.min(bw, bh) / Math.max(bw, bh)})` : ''}` : '';
    this.placeLayers();
  }

  /**
   * The output frame on screen: the sequence's picture over the video's place, turned with Cut's rotation as
   * the whole picture is when saved; and the captions on the picture as shown.
   */
  private placeLayers(): void {
    this.layers?.layer.classList.toggle('hidden', !!this.rf);
    this.caps.classList.toggle('hidden', !!this.rf);
    if (this.rf) { this.frameEl.classList.add('hidden'); this.box.classList.remove('shaped'); if (this.tc.parentElement !== this.box) this.box.append(this.tc); return; }
    const bw = this.box.clientWidth, bh = this.box.clientHeight, c = this.content();
    const vw = this.shape?.w ?? c.vw, vh = this.shape?.h ?? c.vh, s = Math.min(bw / vw, bh / vh);
    let w = vw * s, hh = vh * s;
    // Turned a quarter, the frame is scaled to fit the box on its side.
    const side = this.rotate === 90 || this.rotate === 270, k = side ? Math.min(bw / hh, bh / w) : 1;
    if (this.layers) {
      this.layers.setFrame({ x: (bw - w) / 2, y: (bh - hh) / 2, w, h: hh });
      this.layers.layer.style.transform = this.rotate ? `rotate(${this.rotate}deg)${side ? ` scale(${k})` : ''}` : '';
    }
    if (side) [w, hh] = [hh * k, w * k];
    Object.assign(this.caps.style, { left: `${(bw - w) / 2}px`, top: `${(bh - hh) / 2}px`, width: `${w}px`, height: `${hh}px` });
    // The frame made plain: its outline, size and corner timecode; the outside dimmed.
    const shaped = !!this.shape;
    this.box.classList.toggle('shaped', shaped);
    this.frameEl.classList.toggle('hidden', !shaped);
    if (shaped) {
      Object.assign(this.frameEl.style, { left: `${(bw - w) / 2}px`, top: `${(bh - hh) / 2}px`, width: `${w}px`, height: `${hh}px` });
      this.frameLabel.textContent = `${this.shape!.label ? `${this.shape!.label} · ` : ''}${this.shape!.w} × ${this.shape!.h}`;
      if (this.tc.parentElement !== this.frameEl) this.frameEl.append(this.tc);
    } else if (this.tc.parentElement !== this.box) this.box.append(this.tc);
    const pw = Math.max(1, Math.round(w * pixelScale())), ph = Math.max(1, Math.round(hh * pixelScale()));
    if (this.caps.width !== pw || this.caps.height !== ph) { this.caps.width = pw; this.caps.height = ph; }
    this.drawCaps();
  }

  /** Where the picture's texts and shapes are drawn now: the output preview in Reframe, else over the video. */
  pictureCanvas(): HTMLCanvasElement {
    return this.rf ? this.out : this.caps;
  }

  /** Cut's captions over the video. */
  drawCaps(): void {
    const ctx = this.caps.getContext('2d')!;
    ctx.clearRect(0, 0, this.caps.width, this.caps.height);
    if (!this.rf) this.captions?.(ctx, this.caps.width, this.caps.height);
  }

  /** Reframe overlay and output preview; null hides them. */
  setReframe(rf: ReframeView | null): void {
    this.rf = rf;
    this.crop.classList.toggle('hidden', !rf);
    this.outWrap.classList.toggle('hidden', !rf);
    if (!rf) { cancelAnimationFrame(this.raf); this.raf = 0; this.placeLayers(); return; }
    this.cropLabel.textContent = rf.label;
    this.safe.classList.toggle('hidden', !rf.safe);
    this.crop.classList.toggle('fit', rf.fill !== 'crop');
    this.outSize.textContent = `${rf.w}×${rf.h} · ${rf.fill === 'crop' ? 'crop' : 'fit'} · ${Math.round(rf.pose.z)}%${rf.pose.r ? ` · ${Math.round(rf.pose.r)}°` : ''}`;
    this.layout();
    if (!this.raf) this.loop();
  }

  /** Where the picture sits inside the preview box (it is letterboxed to keep its shape). */
  private content(): { x: number; y: number; s: number; vw: number; vh: number } {
    const bw = this.box.clientWidth, bh = this.box.clientHeight;
    const vw = this.video.videoWidth || 16, vh = this.video.videoHeight || 9;
    const s = Math.min(bw / vw, bh / vh);
    return { x: (bw - vw * s) / 2, y: (bh - vh * s) / 2, s, vw, vh };
  }

  /**
   * The output frame laid over the source, in source pixels: its centre, size and turn (it turns the other way
   * when the picture is rotated, and can reach past the picture when zoomed out in Fit).
   */
  private source(): { cx: number; cy: number; w: number; h: number; turn: number } | null {
    const rf = this.rf;
    if (!rf) return null;
    const vw = this.video.videoWidth, vh = this.video.videoHeight;
    if (!vw || !vh) return null;
    const f = frameArea(rf), p = placePicture(vw, vh, f.w, f.h, f.fit, rf.pose);
    const a = (-rf.pose.r * Math.PI) / 180;
    const dx = f.w / 2 - (p.left + p.w / 2), dy = f.h / 2 - (p.top + p.h / 2);
    const rx = dx * Math.cos(a) - dy * Math.sin(a), ry = dx * Math.sin(a) + dy * Math.cos(a);
    return { cx: vw / 2 + rx / p.s, cy: vh / 2 + ry / p.s, w: f.w / p.s, h: f.h / p.s, turn: -rf.pose.r };
  }

  private layout(): void {
    this.setRotation(this.rotate);
    const rf = this.rf;
    if (!rf) return;
    const src = this.source();
    const c = this.content();
    if (src) {
      Object.assign(this.crop.style, {
        left: `${c.x + (src.cx - src.w / 2) * c.s}px`, top: `${c.y + (src.cy - src.h / 2) * c.s}px`, width: `${src.w * c.s}px`, height: `${src.h * c.s}px`,
        transform: src.turn ? `rotate(${src.turn}deg)` : '',
      });
    }
    const maxW = 200, maxH = 300;
    const k = Math.min(maxW / rf.w, maxH / rf.h);
    const cw = Math.round(rf.w * k), ch = Math.round(rf.h * k);
    this.out.style.width = `${cw}px`;
    this.out.style.height = `${ch}px`;
    this.out.width = Math.round(cw * pixelScale());
    this.out.height = Math.round(ch * pixelScale());
  }

  private loop(): void {
    this.raf = requestAnimationFrame(() => this.loop());
    this.draw();
  }

  private draw(): void {
    // Reframe's output preview shows the captions too, as the export has them.
    if (this.drawFrame(this.out)) this.captions?.(this.out.getContext('2d')!, this.out.width, this.out.height);
    this.outBox.refresh();
  }

  /**
   * The output picture (reel) at the playhead, drawn on `canvas` at its pixel size; false when there is none yet.
   * `what`: only the fill (the bottom, under Reel's rows), or only the picture with see-through around it.
   */
  drawFrame(canvas: HTMLCanvasElement, what: 'all' | 'fill' | 'picture' = 'all'): boolean {
    const rf = this.rf;
    if (!rf || !this.layers) return false;
    // The picture on its way: the Output preview keeps the last one instead of going black.
    if (canvas === this.out && this.layers.holding()) return false;
    const ctx = canvas.getContext('2d')!;
    const W = canvas.width, H = canvas.height;
    if (what === 'picture') ctx.clearRect(0, 0, W, H);
    else {
      ctx.fillStyle = rf.fill === 'color' ? rf.color : '#000000';
      ctx.fillRect(0, 0, W, H);
    }
    // Every clip of the sequence, each framed by its own pose (same maths as the FFmpeg filter), lowest track
    // first; Fit · blur's blurred copy under V1's clips.
    this.layers.drawOn(ctx, W, H, canvas === this.out, what);
    return true;
  }

  /** The output size (w × h), or null outside Reframe. */
  outputSize(): { w: number; h: number } | null {
    return this.rf ? { w: this.rf.w, h: this.rf.h } : null;
  }

  /** Re-place the crop box (call when the frame position changes). */
  refresh(): void {
    this.layout();
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }
}
