// Drawing Reel edit texts: the words with their effects — box or highlighter,
// glow, shadow, glitch split, outline, gradient fill, letter spacing, capitals, italic. The same drawing makes the
// preview and the pictures the export lays over the reel, so the saved reel looks like the preview.
import type { ReelText } from '../../../core/reel/reel-items.js';
import { animDurs } from '../../../core/reel/anim.js';
import { textAnimAt, type TextAnimState } from '../../../core/reel/text-anim.js';

type Box = { x: number; y: number; w: number; h: number };

/**
 * Draws `t` on a W × H picture (pixels). Several lines are allowed. `a`: where its animation has it now —
 * moved, scaled and turned about its centre, faded, or only partly typed. Returns the box it covers when still.
 */
export function drawReelText(ctx: CanvasRenderingContext2D, t: ReelText, W: number, H: number, a?: TextAnimState): Box {
  const fx = t.fx ?? {};
  let px = Math.max(4, (t.size / 100) * W);
  const pct = (v: number | undefined) => ((v ?? 0) / 100) * px;
  const lines = (fx.caps ? t.text.toUpperCase() : t.text).split(/\r?\n/);
  const setFont = () => {
    ctx.font = `${fx.italic ? 'italic ' : ''}${fx.weight ?? (t.bold ? 700 : 400)} ${px}px "${t.font.replace(/"/g, '')}", "Segoe UI", sans-serif`;
    (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${pct(fx.spacing)}px`;
    return Math.max(...lines.map((l) => ctx.measureText(l).width), px);
  };
  ctx.save();
  let wide = setFont();
  // A caption too wide for the picture shrinks to fit, whatever font or style it has.
  if (t.caption && wide > W * 0.9) { px *= (W * 0.9) / wide; wide = setFont(); }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const lh = px * 1.2;
  const cx = (t.x / 100) * W, cy = (t.y / 100) * H, top = cy - (lh * lines.length) / 2;
  const pad = px * 0.35, box = { x: cx - wide / 2 - pad, y: top - pad * 0.6, w: wide + pad * 2, h: lh * lines.length + pad * 1.2 };
  if (a) {
    ctx.globalAlpha = Math.max(0, Math.min(1, a.alpha));
    ctx.translate(cx + a.dx * W, cy + a.dy * H);
    ctx.rotate(a.rot);
    ctx.scale(a.sx, a.sy);
    ctx.translate(-cx, -cy);
  }
  // Typewriter: only the first letters show, each line where it will be when whole.
  let typed = a && a.chars < 1 ? Math.floor(a.chars * lines.reduce((n, l) => n + [...l].length, 0)) : Infinity;
  if (t.style === 'box') {
    ctx.fillStyle = fx.boxColor ?? '#000000B3';
    ctx.beginPath();
    ctx.roundRect(box.x, box.y, box.w, box.h, Math.min(box.h / 2, pad * 2 * (fx.boxRadius ?? 0.5)));
    ctx.fill();
  }
  const fill = (y: number) => {
    if (!fx.fill2) return t.color;
    const g = ctx.createLinearGradient(0, y - px / 2, 0, y + px / 2);
    g.addColorStop(0, t.color);
    g.addColorStop(1, fx.fill2);
    return g;
  };
  lines.forEach((whole, i) => {
    const y = top + lh * (i + 0.5), chars = [...whole];
    const l = typed >= chars.length ? whole : chars.slice(0, Math.max(0, typed)).join('');
    typed -= chars.length;
    if (!l) return;
    // A part line starts where the whole line starts.
    const lx = l === whole ? cx : cx - ctx.measureText(whole).width / 2;
    ctx.textAlign = l === whole ? 'center' : 'left';
    // Glow, then a shadow (hard or soft), drawn as the fill under the real letters.
    if (fx.glow) {
      ctx.save();
      ctx.shadowColor = fx.glow;
      for (const b of [px * 0.5, px * 0.25]) { ctx.shadowBlur = b; ctx.fillStyle = fx.glow; ctx.fillText(l, lx, y); }
      ctx.restore();
    }
    if (fx.shadow) {
      ctx.save();
      ctx.fillStyle = fx.shadow;
      if (fx.shadowBlur) { ctx.filter = `blur(${pct(fx.shadowBlur)}px)`; }
      ctx.fillText(l, lx + pct(fx.shadowX), y + pct(fx.shadowY));
      if (fx.stroke && !fx.shadowBlur) { ctx.lineWidth = pct(fx.strokeW) * 2; ctx.strokeStyle = fx.shadow; ctx.strokeText(l, lx + pct(fx.shadowX), y + pct(fx.shadowY)); }
      ctx.restore();
    }
    if (fx.glitch) {
      const d = px * 0.06;
      ctx.save();
      ctx.globalAlpha *= 0.85;
      ctx.fillStyle = '#FF2A55'; ctx.fillText(l, lx - d, y);
      ctx.fillStyle = '#20E3FF'; ctx.fillText(l, lx + d, y);
      ctx.restore();
    }
    if (fx.stroke && (fx.strokeW ?? 0) > 0) { ctx.lineWidth = pct(fx.strokeW) * 2; ctx.strokeStyle = fx.stroke; ctx.strokeText(l, lx, y); }
    else if (t.style === 'outline') { ctx.lineWidth = Math.max(2, px * 0.12); ctx.strokeStyle = '#000000'; ctx.strokeText(l, lx, y); }
    ctx.fillStyle = fill(y);
    ctx.fillText(l, lx, y);
  });
  ctx.restore();
  return box;
}

/** The picture the export lays over the reel for one text: full frame, see-through around the words. */
export function textPicture(t: ReelText, W: number, H: number): string {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  drawReelText(c.getContext('2d')!, t, W, H);
  return c.toDataURL('image/png');
}

/**
 * The export's frames for a text coming in and going out: 30 a second from the start of each, drawn as the
 * preview draws them. The still picture (textPicture) covers the time between.
 */
export function textFrames(t: ReelText, W: number, H: number): Array<{ start: number; end: number; frames: string[] }> {
  const { din, dout } = animDurs(t, t.length), c = document.createElement('canvas'), ctx = c.getContext('2d')!;
  c.width = W; c.height = H;
  const run = (from: number, d: number) => ({
    start: from, end: from + d,
    frames: Array.from({ length: Math.max(1, Math.ceil(d * 30 - 1e-6)) }, (_x, i) => {
      ctx.clearRect(0, 0, W, H);
      drawReelText(ctx, t, W, H, textAnimAt(t, from + i / 30));
      return c.toDataURL('image/png');
    }),
  });
  return [...(din > 0 ? [run(t.start, din)] : []), ...(dout > 0 ? [run(t.start + t.length - dout, dout)] : [])];
}
