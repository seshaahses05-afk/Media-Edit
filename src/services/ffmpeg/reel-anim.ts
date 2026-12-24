// Reel edit part animations in exports: the part's picture is moved, scaled and
// turned frame by frame with the same formulas as the preview (core/reel/anim.ts), laid on black, and faded for
// Fade. Pure; used by reel-graph.ts.
import { animDurs, animExpr, type PartAnims } from '../../core/reel/anim.js';
import { num } from './filter-text.js';

/**
 * The filters for part `i` from [v<i>] to [w<i>]: `head` (its speed) first, then its animations, then `tail` (look,
 * pixel format). The part is `length` seconds long on the reel's clock; W × H is the reel's frame. `clear`: laid on
 * see-through instead of black (rows under the main video).
 */
export function animatedPart(i: number, a: PartAnims | null | undefined, length: number, W: number, H: number, head: string, tail: string, clear = false): string[] {
  if (!a || (!a.animIn && !a.animOut)) return [`[v${i}]${head},${tail}[w${i}]`];
  const ex = (v: 'dx' | 'dy' | 'sx' | 'sy' | 'rot') => animExpr(a, length, v);
  const dx = ex('dx'), dy = ex('dy'), sx = ex('sx'), sy = ex('sy'), rot = ex('rot');
  const { din, dout } = animDurs(a, length);
  const fades = [
    ...(a.animIn?.kind === 'fade' && din > 0 ? [`fade=t=in:st=0:d=${num(din)}`] : []),
    ...(a.animOut?.kind === 'fade' && dout > 0 ? [`fade=t=out:st=${num(Math.max(0, length - dout))}:d=${num(dout)}`] : []),
  ];
  if (!dx && !dy && !sx && !sy && !rot) return [`[v${i}]${[head, ...fades, tail].join(',')}[w${i}]`];
  // Turned pictures get a bigger see-through canvas so their corners are not cut; the empty part is filled
  // see-through (not "none", which leaves earlier frames there).
  const geo = [
    'format=rgba',
    ...(rot ? [`rotate=a=${rot}:c=black@0:ow=hypot(iw\\,ih):oh=hypot(iw\\,ih)`] : []),
    ...(sx || sy ? [`scale=w=max(2\\,trunc(iw*${sx ?? 1}/2)*2):h=max(2\\,trunc(ih*${sy ?? 1}/2)*2):eval=frame`] : []),
  ];
  return [
    `[v${i}]${head},${geo.join(',')}[ma${i}]`,
    `color=c=black${clear ? '@0' : ''}:s=${W}x${H}:r=30:d=${num(length)}${clear ? ',format=yuva420p' : ''}[bg${i}]`,
    `[bg${i}][ma${i}]overlay=x=(W-w)/2+(${dx ?? 0})*W:y=(H-h)/2+(${dy ?? 0})*H:shortest=1,${[...fades, tail].join(',')}[w${i}]`,
  ];
}
