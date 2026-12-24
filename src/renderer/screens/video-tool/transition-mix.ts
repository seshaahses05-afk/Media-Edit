// Reel edit transitions in the preview: mixes the last picture of the part
// going out (`a`) with the part coming in (`b`) at progress p (0 … 1), close to what FFmpeg's xfade does in the
// export. Also draws the small pictures on the Transition panel's tiles.
import type { TransKind } from '../../../core/reel/reel.js';

type Src = HTMLCanvasElement;

/** A blocky noise mask (one value per 16 px), made once: Dissolve shows `b` where the noise is under p. */
let noise: Float32Array | null = null;
const noiseAt = (i: number) => { noise ??= Float32Array.from({ length: 4096 }, () => Math.random()); return noise[i % 4096]; };

/** `clear`: see-through instead of black behind the two (the picture has rows under it). */
export function mixTransition(ctx: CanvasRenderingContext2D, a: Src, b: Src, kind: TransKind, p: number, W: number, H: number, clear = false): void {
  ctx.save();
  ctx.fillStyle = '#000';
  if (clear) ctx.clearRect(0, 0, W, H); else ctx.fillRect(0, 0, W, H);
  const clipped = (draw: () => void, clip: () => void) => { ctx.save(); ctx.beginPath(); clip(); ctx.clip(); draw(); ctx.restore(); };
  const both = (clip: () => void) => { ctx.drawImage(a, 0, 0); clipped(() => ctx.drawImage(b, 0, 0), clip); };
  const diag = Math.hypot(W, H);
  switch (kind) {
    case 'slide': ctx.drawImage(a, -p * W, 0); ctx.drawImage(b, (1 - p) * W, 0); break;
    case 'slideright': ctx.drawImage(a, p * W, 0); ctx.drawImage(b, -(1 - p) * W, 0); break;
    case 'slideup': ctx.drawImage(a, 0, -p * H); ctx.drawImage(b, 0, (1 - p) * H); break;
    case 'slidedown': ctx.drawImage(a, 0, p * H); ctx.drawImage(b, 0, -(1 - p) * H); break;
    case 'wipeleft': both(() => ctx.rect(W * (1 - p), 0, W * p, H)); break;
    case 'wiperight': both(() => ctx.rect(0, 0, W * p, H)); break;
    case 'wipeup': both(() => ctx.rect(0, H * (1 - p), W, H * p)); break;
    case 'wipedown': both(() => ctx.rect(0, 0, W, H * p)); break;
    case 'circleopen': both(() => ctx.arc(W / 2, H / 2, (diag / 2) * p, 0, Math.PI * 2)); break;
    case 'circleclose':
      ctx.drawImage(b, 0, 0);
      clipped(() => ctx.drawImage(a, 0, 0), () => ctx.arc(W / 2, H / 2, (diag / 2) * (1 - p), 0, Math.PI * 2));
      break;
    case 'radial': both(() => { ctx.moveTo(W / 2, H / 2); ctx.arc(W / 2, H / 2, diag, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p); ctx.closePath(); }); break;
    case 'diagonal': both(() => { const d = (W + H) * p; ctx.moveTo(0, 0); ctx.lineTo(d, 0); ctx.lineTo(0, d); ctx.closePath(); }); break;
    case 'black': case 'white': {
      ctx.drawImage(p < 0.5 ? a : b, 0, 0);
      ctx.fillStyle = kind === 'white' ? '#FFFFFF' : '#000000';
      ctx.globalAlpha = p < 0.5 ? p * 2 : (1 - p) * 2;
      ctx.fillRect(0, 0, W, H);
      break;
    }
    case 'zoom': {
      ctx.drawImage(b, 0, 0);
      const k = 1 + p;
      ctx.globalAlpha = 1 - p;
      ctx.drawImage(a, (W - W * k) / 2, (H - H * k) / 2, W * k, H * k);
      break;
    }
    case 'squeeze': {
      ctx.drawImage(b, 0, 0);
      const w = W * (1 - p);
      ctx.drawImage(a, (W - w) / 2, 0, Math.max(1, w), H);
      break;
    }
    case 'pixelize': {
      // Bigger blocks towards the middle, then the new picture sharpens.
      const n = Math.max(1, Math.round(4 + 60 * (1 - Math.abs(p - 0.5) * 2)));
      const small = document.createElement('canvas');
      small.width = Math.max(1, Math.round(W / n)); small.height = Math.max(1, Math.round(H / n));
      small.getContext('2d')!.drawImage(p < 0.5 ? a : b, 0, 0, small.width, small.height);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(small, 0, 0, W, H);
      break;
    }
    case 'blur': {
      const r = Math.round((1 - Math.abs(p - 0.5) * 2) * W * 0.04);
      ctx.filter = `blur(${r}px)`;
      ctx.drawImage(a, 0, 0);
      ctx.globalAlpha = p;
      ctx.drawImage(b, 0, 0);
      break;
    }
    case 'dissolve': {
      ctx.drawImage(a, 0, 0);
      const cols = Math.ceil(W / 16), rows = Math.ceil(H / 16);
      clipped(() => ctx.drawImage(b, 0, 0), () => {
        for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (noiseAt(y * cols + x) < p) ctx.rect(x * 16, y * 16, 16, 16);
      });
      break;
    }
    default:
      ctx.drawImage(b, 0, 0);
      ctx.globalAlpha = 1 - p;
      ctx.drawImage(a, 0, 0);
  }
  ctx.restore();
}

/** A small picture of a transition halfway (two coloured pictures mixed), for its tile. */
export function transitionTile(kind: TransKind, W = 88, H = 56): HTMLCanvasElement {
  const pic = (c1: string, c2: string, mark: string) => {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const x = c.getContext('2d')!, g = x.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, c1); g.addColorStop(1, c2);
    x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.fillStyle = '#FFFFFFCC'; x.font = `700 ${H * 0.42}px "Segoe UI", sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(mark, W / 2, H / 2);
    return c;
  };
  const out = document.createElement('canvas');
  out.width = W; out.height = H;
  mixTransition(out.getContext('2d')!, pic('#3A7BD5', '#00D2FF', 'A'), pic('#F7971E', '#FF4E8A', 'B'), kind, kind === 'black' || kind === 'white' ? 0.35 : 0.45, W, H);
  return out;
}
