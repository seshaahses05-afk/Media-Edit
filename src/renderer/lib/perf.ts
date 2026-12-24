// Light mode in the window: read once at start and after the Settings switch. Screens ask it for the
// picture sharpness of their canvases and draw Reframe's blur the cheap way while it is on.
import type { LightChoice, PerfInfo } from '../../core/perf/light.js';
import { api } from '../api.js';

let info: PerfInfo = { light: false, choice: 'auto', weak: false, ramGB: 0, threads: 0 };

export const perf = (): PerfInfo => info;
export const light = (): boolean => info.light;

export async function refreshPerf(choice?: LightChoice): Promise<PerfInfo> {
  info = choice ? await api.perfSet(choice) : await api.perfGet();
  return info;
}

/** Canvas pixels per screen pixel: up to 2 on sharp screens, 1 in Light mode (a quarter of the drawing work). */
export const pixelScale = (): number => (info.light ? 1 : Math.min(devicePixelRatio || 1, 2));

const small = document.createElement('canvas');

/**
 * `src` drawn blurred to cover the W × H frame (Reframe's Blur fill). In Light mode a small copy is stretched up,
 * which looks almost the same and costs far less than a full-size blur.
 */
export function drawBlurCover(ctx: CanvasRenderingContext2D, src: CanvasImageSource, sw: number, sh: number, W: number, H: number): void {
  const k = Math.max(W / sw, H / sh), dw = sw * k, dh = sh * k;
  if (!info.light) {
    ctx.filter = `blur(${Math.round(W / 24)}px)`;
    ctx.drawImage(src, (W - dw) / 2, (H - dh) / 2, dw, dh);
    ctx.filter = 'none';
    return;
  }
  const w = Math.max(2, Math.round(W / 16)), h = Math.max(2, Math.round(H / 16));
  if (small.width !== w || small.height !== h) { small.width = w; small.height = h; }
  const sc = small.getContext('2d')!;
  sc.drawImage(src, (w - dw / 16) / 2, (h - dh / 16) / 2, dw / 16, dh / 16);
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'low';
  ctx.drawImage(small, 0, 0, W, H);
  ctx.restore();
}
