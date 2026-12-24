// Video transform in Cut: the selected clip on Cut's picture gets the move / scale /
// turn box (pose-box.ts, as Reframe and Reel have) — drag inside to move, a corner to scale, the round handle to turn
// (Shift: 15° steps), a double-click puts it back — and the picture's right-click menu has Video transform, Reset,
// Fill the frame and Fit the frame. Changes go to the clip's place, size and turn (one Undo step each).
import { overlayBox, SIZE_MAX, SIZE_MIN, type VideoClip } from '../../../core/edit/video-tracks.js';
import { showContextMenu } from '../../components/context-menu.js';
import { PoseBox, type PoseBoxHost } from './pose-box.js';

export interface CutTransformHost {
  /** The clip the box is for now (selected, showing at the playhead, its track not locked), or null. */
  clip(): VideoClip | null;
  natural(c: VideoClip): { w: number; h: number };
  set(id: number, change: Partial<VideoClip>, done: boolean): void;
  /** Selects the clip under a right-click on the picture (null: none there). */
  pickAt(e: MouseEvent): VideoClip | null;
}

export class CutTransform {
  readonly box: PoseBox;

  constructor(holder: HTMLElement, private readonly canvas: HTMLCanvasElement, private readonly host: CutTransformHost) {
    this.box = new PoseBox(holder, canvas, this.boxHost(), { moveInside: true, canvasEvents: false });
    holder.addEventListener('contextmenu', (e) => this.menu(e));
  }

  refresh(on: boolean): void { this.box.refresh(on); }

  private boxHost(): PoseBoxHost {
    const placed = () => {
      const c = this.host.clip(), n = c ? this.host.natural(c) : null, W = this.canvas.width, H = this.canvas.height;
      if (!c || !n?.w || !n.h || !W || !H) return null;
      const b = overlayBox(c, n.w, n.h, W, H);
      return { c, p: { cx: b.left + b.w / 2, cy: b.top + b.h / 2, w: b.w, h: b.h, r: c.r ?? 0, s: c.size } };
    };
    return {
      frame: () => (this.canvas.width && this.canvas.height ? { w: this.canvas.width, h: this.canvas.height } : null),
      placed: () => placed()?.p ?? null,
      change: (to, _from, done) => {
        const at = placed();
        if (!at) return;
        const W = this.canvas.width, H = this.canvas.height, r = Math.round(to.r * 10) / 10;
        this.host.set(at.c.id, {
          x: Math.round((to.cx / W) * 1000) / 10, y: Math.round((to.cy / H) * 1000) / 10,
          size: Math.round(Math.max(SIZE_MIN, Math.min(SIZE_MAX, to.s)) * 10) / 10, ...(Math.abs(r) > 1e-3 ? { r } : { r: undefined }),
        }, done);
      },
      reset: () => { const c = this.host.clip(); if (c) this.host.set(c.id, { x: 50, y: 50, size: 100, r: undefined }, true); },
    };
  }

  /** Right-click on Cut's picture: the clip there is selected and its transform choices shown. */
  private menu(e: MouseEvent): void {
    const c = this.host.pickAt(e);
    if (!c) return;
    e.preventDefault();
    showContextMenu(e, [
      { label: 'Video transform', run: () => this.box.refresh(true) },
      'separator',
      { label: 'Reset', run: () => this.box.reset() },
      { label: 'Fill the frame', run: () => this.box.fit('fill') },
      { label: 'Fit the frame', run: () => this.box.fit('fit') },
    ]);
  }
}
