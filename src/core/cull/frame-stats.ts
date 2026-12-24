// Measures one small grey frame for culling: brightness, how much is crushed to black or
// burnt to white, sharpness, and the camera move since the previous frame. Own code, no library.

/** An 8-bit grey picture, one byte per pixel, row by row. */
export interface Gray { w: number; h: number; data: Uint8Array }

export interface FrameStats {
  /** Average brightness, 0–255. */
  luma: number;
  /** Spread of brightness (standard deviation). Very flat pictures cannot be judged for focus or shake. */
  contrast: number;
  /** Share of pixels that are nearly black / nearly white (0–1). */
  dark: number;
  bright: number;
  /** Variance of the Laplacian (edge strength). Low = soft or out of focus. */
  sharp: number;
}

export interface Motion {
  /** Camera move since the previous frame, as a share of the picture width. */
  dx: number;
  dy: number;
  /** Average pixel difference after lining the frames up (0–255). High = a cut, no good match. */
  residual: number;
  /** Average pixel difference without moving (0–255). Zero = the very same picture. */
  still: number;
}

const DARK_LEVEL = 20;
const BRIGHT_LEVEL = 245;

export function frameStats(f: Gray): FrameStats {
  const { w, h, data } = f;
  const n = w * h;
  let sum = 0, sum2 = 0, dark = 0, bright = 0;
  for (let i = 0; i < n; i++) {
    const v = data[i];
    sum += v;
    sum2 += v * v;
    if (v < DARK_LEVEL) dark++;
    else if (v > BRIGHT_LEVEL) bright++;
  }
  const luma = n ? sum / n : 0;
  const contrast = n ? Math.sqrt(Math.max(0, sum2 / n - luma * luma)) : 0;
  let ls = 0, ls2 = 0, m = 0;
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const i = row + x;
      const lap = 4 * data[i] - data[i - 1] - data[i + 1] - data[i - w] - data[i + w];
      ls += lap;
      ls2 += lap * lap;
      m++;
    }
  }
  const lm = m ? ls / m : 0;
  return { luma, contrast, dark: n ? dark / n : 0, bright: n ? bright / n : 0, sharp: m ? ls2 / m - lm * lm : 0 };
}

/** Halves a picture (2 × 2 average). */
export function half(f: Gray): Gray {
  const w = f.w >> 1, h = f.h >> 1, out = new Uint8Array(w * h), s = f.data;
  for (let y = 0; y < h; y++) {
    const a = 2 * y * f.w, b = a + f.w;
    for (let x = 0; x < w; x++) out[y * w + x] = (s[a + 2 * x] + s[a + 2 * x + 1] + s[b + 2 * x] + s[b + 2 * x + 1] + 2) >> 2;
  }
  return { w, h, data: out };
}

/** Average difference between `a` and `b` moved by (dx, dy), over the middle of the picture. */
function diffAt(a: Gray, b: Gray, dx: number, dy: number, margin: number, step: number): number {
  let s = 0, n = 0;
  for (let y = margin; y < a.h - margin; y += step) {
    const ra = y * a.w, rb = (y + dy) * b.w;
    for (let x = margin; x < a.w - margin; x += step) {
      s += Math.abs(a.data[ra + x] - b.data[rb + x + dx]);
      n++;
    }
  }
  return n ? s / n : 255;
}

/** Best shift within ±range around (cx, cy). */
function search(a: Gray, b: Gray, cx: number, cy: number, range: number, margin: number, step: number): { x: number; y: number; d: number } {
  let best = { x: cx, y: cy, d: Infinity };
  for (let dy = cy - range; dy <= cy + range; dy++) {
    for (let dx = cx - range; dx <= cx + range; dx++) {
      const d = diffAt(a, b, dx, dy, margin, step);
      // Ties go to the smaller move, so flat pictures read as "no move".
      if (d < best.d - 1e-9 || (Math.abs(d - best.d) <= 1e-9 && Math.abs(dx) + Math.abs(dy) < Math.abs(best.x) + Math.abs(best.y))) best = { x: dx, y: dy, d };
    }
  }
  return best;
}

/**
 * How the picture moved from `prev` to `cur` (both already halved once, about 160 px wide).
 * Coarse search on a quarter-size copy, then a fine step at full size.
 */
export function motionBetween(prev: Gray, cur: Gray, prevSmall: Gray, curSmall: Gray): Motion {
  const range = Math.max(2, Math.round(prevSmall.w * 0.06));
  const coarse = search(prevSmall, curSmall, 0, 0, range, range + 1, 1);
  const fineMargin = 2 * range + 3;
  const fine = search(prev, cur, coarse.x * 2, coarse.y * 2, 1, fineMargin, 2);
  return {
    dx: fine.x / prev.w,
    dy: fine.y / prev.w,
    residual: fine.d,
    still: diffAt(prev, cur, 0, 0, fineMargin, 2),
  };
}
