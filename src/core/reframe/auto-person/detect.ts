// Auto Reframe · follow person: turns the person detector's raw output into boxes.
// The detector (MediaPipe person detection, Apache 2.0, run by ONNX Runtime) looks at a 224 × 224 picture and
// scores 2254 fixed "anchor" spots; each spot also gives the face position and two body circles (hips → whole
// body, shoulders → upper body). We use the upper-body circle as the person, and the face for framing height.
// Own code, written from MediaPipe's published anchor settings.

export const DETECT_SIZE = 224;
export const ANCHOR_COUNT = 2254;
const VALUES = 12;
const MIN_SCORE = 0.5;
const OVERLAP = 0.3;

/**
 * A person, in parts of the source picture (0–1): the square around the upper body (shoulders centre ± the
 * upper-body circle), where the face is (`fx`, `fy`), and how sure the detector is.
 */
export interface PersonBox { x: number; y: number; w: number; h: number; fx: number; fy: number; score: number }

/** Anchor centres (0–1) for the detector's 2254 spots: strides 8, 16, 32 · 32 · 32, two anchors per cell and layer. */
export function anchors(): Float32Array {
  const strides = [8, 16, 32, 32, 32];
  const out: number[] = [];
  let layer = 0;
  while (layer < strides.length) {
    let perCell = 0, next = layer;
    while (next < strides.length && strides[next] === strides[layer]) { perCell += 2; next++; }
    const cells = Math.ceil(DETECT_SIZE / strides[layer]);
    for (let y = 0; y < cells; y++) for (let x = 0; x < cells; x++) for (let a = 0; a < perCell; a++) out.push((x + 0.5) / cells, (y + 0.5) / cells);
    layer = next;
  }
  return Float32Array.from(out);
}

let cached: Float32Array | null = null;

/**
 * Boxes from the raw output (`scores`: 2254 values, `raw`: 2254 × 12), in the 224 × 224 picture's parts (0–1),
 * best first, with overlapping boxes of the same person removed.
 */
export function decode(scores: Float32Array, raw: Float32Array): PersonBox[] {
  const a = (cached ??= anchors());
  const found: PersonBox[] = [];
  for (let i = 0; i < ANCHOR_COUNT; i++) {
    const score = 1 / (1 + Math.exp(-Math.max(-100, Math.min(100, scores[i]))));
    if (score < MIN_SCORE) continue;
    const o = i * VALUES;
    const at = (k: number): [number, number] => [raw[o + k] / DETECT_SIZE + a[i * 2], raw[o + k + 1] / DETECT_SIZE + a[i * 2 + 1]];
    // Values: face centre, (face size — fixed in this model), hips, whole-body edge, shoulders, upper-body edge.
    const [fx, fy] = at(0), [sx, sy] = at(8), [ex, ey] = at(10);
    const r = Math.hypot(ex - sx, ey - sy);
    if (!(r > 0)) continue;
    found.push({ x: sx - r, y: sy - r, w: 2 * r, h: 2 * r, fx, fy, score });
  }
  found.sort((p, q) => q.score - p.score);
  const kept: PersonBox[] = [];
  for (const b of found) if (kept.every((k) => overlap(k, b) < OVERLAP)) kept.push(b);
  return kept;
}

function overlap(p: PersonBox, q: PersonBox): number {
  const w = Math.max(0, Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x));
  const h = Math.max(0, Math.min(p.y + p.h, q.y + q.h) - Math.max(p.y, q.y));
  const inter = w * h;
  return inter / (p.w * p.h + q.w * q.h - inter || 1);
}

/** Where a picture of `w` × `h` pixels sits inside the 224 × 224 square (centred, black around it). */
export function letterbox(w: number, h: number): { scale: number; left: number; top: number } {
  const scale = DETECT_SIZE / Math.max(w, h);
  return { scale, left: Math.floor((DETECT_SIZE - w * scale) / 2), top: Math.floor((DETECT_SIZE - h * scale) / 2) };
}

/** A box found in the square → parts (0–1) of the original picture. */
export function toSource(b: PersonBox, w: number, h: number): PersonBox {
  const { scale, left, top } = letterbox(w, h);
  const sx = (v: number) => (v * DETECT_SIZE - left) / (w * scale), sy = (v: number) => (v * DETECT_SIZE - top) / (h * scale);
  const x0 = sx(b.x), y0 = sy(b.y), x1 = sx(b.x + b.w), y1 = sy(b.y + b.h);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0, fx: sx(b.fx), fy: sy(b.fy), score: b.score };
}

/**
 * The model's input from an RGB picture (`w` × `h`, 3 bytes per pixel, at most 224 on its longer side): planes of
 * red, green, blue, scaled to −1 … 1, the picture centred in the square and black around it.
 */
export function toInput(rgb: Uint8Array, w: number, h: number): Float32Array {
  const N = DETECT_SIZE, out = new Float32Array(3 * N * N).fill(-1);
  const { left, top } = letterbox(w, h);
  for (let y = 0; y < Math.min(h, N - top); y++) {
    for (let x = 0; x < Math.min(w, N - left); x++) {
      const s = (y * w + x) * 3, d = (y + top) * N + x + left;
      out[d] = rgb[s] / 127.5 - 1;
      out[N * N + d] = rgb[s + 1] / 127.5 - 1;
      out[2 * N * N + d] = rgb[s + 2] / 127.5 - 1;
    }
  }
  return out;
}
