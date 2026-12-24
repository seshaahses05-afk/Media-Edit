// Upper video tracks in exports: the videos and photos on V2 … V8 laid over the
// final picture of each part with FFmpeg's overlay filter. Pure; used by edit.ts.
import { rampExpr } from '../../core/edit/pen-points.js';
import type { ExportRequest } from '../../shared/types.js';
import type { SourceInfo } from './edit.js';
import { fadeFilters, num } from './filter-text.js';

/** Size of the final picture: the reel's, or the source's after its rotation flag and the Trim turn. */
function frameSize(req: ExportRequest, info: SourceInfo): { W: number; H: number } {
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  if (req.reframe) return { W: even(req.reframe.width), H: even(req.reframe.height) };
  const w = info.width && info.width > 0 ? info.width : 1920, h = info.height && info.height > 0 ? info.height : 1080;
  const side = (((info.rotationCw + req.rotate) % 180) + 180) % 180 === 90;
  return side ? { W: h, H: w } : { W: w, H: h };
}

/**
 * Upper video tracks for one part: every clip that shows during the part is read from the right point (a
 * photo is repeated), fitted to the frame times its size, given its opacity and fades, and laid over the picture at
 * its place, bottom track first; then the part's fades. `first` is the next free input number.
 */
export function overlayGraph(req: ExportRequest, info: SourceInfo, i: number, s: { start: number; end: number }, first: number): { inputs: string[]; graph: string[] } {
  const len = Math.max(0, s.end - s.start);
  const { W, H } = frameSize(req, info);
  const inputs: string[] = [];
  const graph: string[] = [];
  let cur = `m${i}`;
  if (req.hideMain) { graph.push(`[${cur}]drawbox=x=0:y=0:w=iw:h=ih:color=black:t=fill[h${i}]`); cur = `h${i}`; }
  let n = first;
  for (const o of req.overlays ?? []) {
    const from = Math.max(s.start, o.start), to = Math.min(s.end, o.start + o.length);
    if (to - from < 0.01) continue;
    const d = to - from, delay = from - s.start;
    inputs.push(...(o.image ? ['-loop', '1', '-framerate', '30', '-t', num(d)] : ['-ss', num(o.offset + (from - o.start)), '-t', num(d)]), '-i', o.path);
    // Fades in the clip's own time; a part that starts inside a fade-in shows the rest of it from see-through.
    const fades: string[] = [];
    const into = from - o.start, endAt = o.start + o.length - from;
    if (o.fadeIn > 0 && into < o.fadeIn) fades.push(`fade=t=in:st=0:d=${num(o.fadeIn - into)}:alpha=1`);
    if (o.fadeOut > 0 && endAt <= d + 0.01) fades.push(`fade=t=out:st=${num(Math.max(0, endAt - o.fadeOut))}:d=${num(Math.min(o.fadeOut, endAt))}:alpha=1`);
    // Pen points: the see-through follows them in the file's time (this layer starts `into` into the clip).
    const op = o.pts?.length
      ? `,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*(${rampExpr(o.pts, `(T+${num(o.offset + into)})`)})'`
      : o.opacity < 0.999 ? `,colorchannelmixer=aa=${num(Math.max(0, o.opacity))}` : '';
    graph.push(`[${n}:v:0]scale=w=${Math.round((W * o.size) / 100)}:h=${Math.round((H * o.size) / 100)}:force_original_aspect_ratio=decrease:force_divisible_by=2,` +
      `setsar=1,format=rgba${op}${fades.length ? ',' + fades.join(',') : ''},setpts=PTS-STARTPTS+${num(delay)}/TB[o${n}]`);
    graph.push(`[${cur}][o${n}]overlay=x='W*${num(o.x / 100)}-w/2':y='H*${num(o.y / 100)}-h/2':eof_action=pass:enable='between(t,${num(delay)},${num(delay + d)})'[q${n}]`);
    cur = `q${n}`;
    n++;
  }
  const fades = fadeFilters(len, req.fadeIn, req.fadeOut, false);
  graph.push(`[${cur}]${fades.length ? fades.join(',') + ',' : ''}format=yuv420p[v${i}]`);
  return { inputs, graph };
}

export const hasOverlay = (req: ExportRequest, s: { start: number; end: number }) =>
  !!req.hideMain || (req.overlays ?? []).some((o) => Math.min(s.end, o.start + o.length) - Math.max(s.start, o.start) >= 0.01);
