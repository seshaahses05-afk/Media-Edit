// The sequence in exports: one part's picture built from every clip — a canvas at
// the output size (black, or Fill's colour), each video and photo laid on it lowest track first, only for its time:
// at its place and size (as upper tracks always were, overlay-graph.ts), or framed like Reframe frames a picture
// (scale, turn and place with keyframes on the clip's own clock, as edit.ts frames the video; Fit · blur puts a
// blurred copy of a V1 clip under it). Then Cut's turn and the part's fades. Pure; used by edit.ts.
import { rampExpr } from '../../core/edit/pen-points.js';
import { speedOf } from '../../core/edit/clip-speed.js';
import { valueExpr } from '../../core/edit/reframe.js';
import { piecesIn } from '../../core/edit/sequence.js';
import { cellPixels } from '../../core/edit/grid-cells.js';
import type { ExportRequest, SeqFrame, SeqOut } from '../../shared/types.js';
import { fadeFilters, num } from './filter-text.js';
import { reelUnder } from './reel-rows.js';

type Clip = SeqOut['clips'][number];
/** A grid box's clip without its own framing: centred, just covering its box. */
const CENTRE_FRAME: SeqFrame = { fit: false, x: 50, y: 50, z: 100, r: 0, smooth: 50, motion: { pos: [], scale: [], rot: [] } };
const even = (v: number) => Math.max(2, Math.round(v / 2) * 2);

/** The part's canvas: input number `i` of the command line, `len` seconds of black (or Fill's colour). */
export function seqCanvas(req: ExportRequest, len: number): string[] {
  const q = req.seq!;
  const color = q.fill === 'color' && /^#[0-9a-f]{6}$/i.test(q.color) ? '0x' + q.color.slice(1) : 'black';
  return ['-f', 'lavfi', '-t', num(len), '-i', `color=c=${color}:s=${even(q.width)}x${even(q.height)}:r=${num(q.fps)}`];
}

/** A clip's see-through: its opacity or Pen points, and its own fades where this piece meets them. */
function alpha(c: Clip, into: number, d: number): string {
  // These run before the speed change, on the file's own time: timeline seconds × the clip's speed.
  const fades: string[] = [], s = speedOf(c);
  const endAt = c.length - into;
  if (c.fadeIn > 0 && into < c.fadeIn) fades.push(`fade=t=in:st=0:d=${num((c.fadeIn - into) * s)}:alpha=1`);
  if (c.fadeOut > 0 && endAt <= d + 0.01) fades.push(`fade=t=out:st=${num(Math.max(0, endAt - c.fadeOut) * s)}:d=${num(Math.min(c.fadeOut, endAt) * s)}:alpha=1`);
  const op = c.pts?.length
    ? `,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*(${rampExpr(c.pts, `(T+${num(c.offset + into * s)})`)})'`
    : c.opacity < 0.999 ? `,colorchannelmixer=aa=${num(Math.max(0, c.opacity))}` : '';
  return `${op}${fades.length ? ',' + fades.join(',') : ''}`;
}

/**
 * A framed clip (Reframe): the scale and turn for its input, and where the overlay puts it. Key times are on the
 * clip's clock: `clock` is where this piece starts on it, `delay` where in the part.
 */
function framed(f: SeqFrame, clock: number, delay: number, W: number, H: number): { chain: string; at: string } {
  const m = f.motion, v = (keys: Array<{ t: number; v: number }>, from: number, base: number, div: number) => valueExpr(keys, f.smooth, from, base, div);
  // The input starts at 0 on this piece; the overlay's time is the part's.
  const xE = v(m.pos.map((k) => ({ t: k.t, v: k.x })), clock - delay, f.x, 100), yE = v(m.pos.map((k) => ({ t: k.t, v: k.y })), clock - delay, f.y, 100);
  const zIn = v(m.scale, clock, f.z, 100), zOut = v(m.scale, clock - delay, f.z, 100), rIn = v(m.rot, clock, f.r, 1);
  const ev = m.pos.length > 1 || m.scale.length > 1 || m.rot.length > 1 ? 'frame' : 'init';
  if (!m.rot.length && Math.abs(f.r) < 1e-6) {
    const base = f.fit ? `min(${W}/iw,${H}/ih)` : `max(${W}/iw,${H}/ih)`;
    return {
      chain: `scale=w='max(2,trunc(iw*${base}*(${zIn})/2)*2)':h='max(2,trunc(ih*${base}*(${zIn})/2)*2)':eval=${ev}:flags=bicubic,setsar=1,format=rgba`,
      at: `x='(W-w)*(${xE})':y='(H-h)*(${yE})'`,
    };
  }
  // Turned around its centre on a see-through square (its diagonal), then scaled; its centre goes where the unturned
  // picture's centre would be.
  const sw = f.srcW && f.srcW > 0 ? f.srcW : 1920, sh = f.srcH && f.srcH > 0 ? f.srcH : 1080;
  const s = num(f.fit ? Math.min(W / sw, H / sh) : Math.max(W / sw, H / sh));
  const pw = `${num(sw)}*${s}*(${zOut})`, ph = `${num(sh)}*${s}*(${zOut})`;
  return {
    chain: `format=rgba,rotate=a='(${rIn})*PI/180':c=none:ow='hypot(iw,ih)':oh='hypot(iw,ih)',scale=w='max(2,trunc(iw*${s}*(${zIn})/2)*2)':h=-2:eval=frame:flags=bicubic,setsar=1`,
    at: `x='(W-${pw})*(${xE})+(${pw})/2-w/2':y='(H-${ph})*(${yE})+(${ph})/2-h/2'`,
  };
}

/**
 * Part `i` ([s.start, s.end) of the sequence) as `[v<i>]`, on the canvas that is input `i`; `first` is the next free
 * input number. With rows under the video the canvas also goes out alone as `[fl<i>]` (the fill) and the clips
 * are laid on see-through.
 */
export function seqGraph(req: ExportRequest, i: number, s: { start: number; end: number }, first: number): { inputs: string[]; graph: string[] } {
  const q = req.seq!, W = even(q.width), H = even(q.height), len = Math.max(0, s.end - s.start);
  const inputs: string[] = [], graph: string[] = [];
  const under = reelUnder(req);
  let cur = `${i}:v:0`, n = first;
  if (under) { graph.push(`[${i}:v:0]split=2[fl${i}][cz${i}]`, `[cz${i}]format=yuva420p,colorchannelmixer=aa=0[c${i}]`); cur = `c${i}`; }
  for (const p of piecesIn(q.clips, s.start, s.end)) {
    const c = p.clip, d = p.length, delay = p.at, into = s.start + p.at - c.start;
    // A clip at another speed reads that much more (or less) of its file and plays it in the piece's time.
    const sp = c.image ? 1 : speedOf(c);
    // A text's animation: its frames, 30 a second, from where this piece starts in the clip.
    inputs.push(...(c.frames ? ['-framerate', '30', '-start_number', String(Math.max(0, Math.floor(into * 30 + 1e-6))), '-t', num(d)]
      : c.image ? ['-loop', '1', '-framerate', num(q.fps), '-t', num(d)] : ['-ss', num(p.fileFrom), '-t', num(d * sp)]), '-i', c.path);
    const on = `eof_action=pass:enable='between(t,${num(delay)},${num(delay + d)})'`;
    const shift = sp === 1 ? `setpts=PTS-STARTPTS+${num(delay)}/TB` : `setpts=(PTS-STARTPTS)/${num(sp)}+${num(delay)}/TB`;
    let src = `[${n}:v:0]`;
    if (c.cell) {
      // Split screen's grid box: the clip covers its box, framed inside it, on a see-through box laid there.
      const b = cellPixels(c.cell, W, H), f: SeqFrame = { ...(c.frame ?? CENTRE_FRAME), fit: false };
      const place = framed(f, c.offset + into * sp, delay, b.w, b.h);
      graph.push(`${src}${place.chain}${alpha(c, into, d)},${shift}[o${n}]`);
      graph.push(`color=c=black@0:s=${b.w}x${b.h}:r=${num(q.fps)}:d=${num(len)},format=rgba[cb${n}]`);
      graph.push(`[cb${n}][o${n}]overlay=${place.at}:format=auto:${on}[cl${n}]`);
      graph.push(`[${cur}][cl${n}]overlay=x=${b.x}:y=${b.y}:${on}[q${n}]`);
      cur = `q${n}`;
      n++;
      continue;
    }
    if (q.fill === 'blur' && c.frame && c.track === 0) {
      // Fit · blur: a blurred copy of the clip covering the frame, under it.
      const bw = Math.max(2, Math.round(W / 16) * 2), bh = Math.max(2, Math.round(H / 16) * 2);
      graph.push(`[${n}:v:0]split=2[sb${n}][sp${n}]`,
        `[sb${n}]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},scale=${bw}:${bh},boxblur=6:2,scale=${W}:${H},setsar=1,${shift}[bo${n}]`,
        `[${cur}][bo${n}]overlay=0:0:${on}[bq${n}]`);
      cur = `bq${n}`;
      src = `[sp${n}]`;
    }
    // Cut's own turn of the clip: turned on a see-through square around its centre, which stays where it was.
    const turn = !c.frame && c.r ? `,rotate=a=${num((c.r * Math.PI) / 180)}:c=none:ow=rotw(${num((c.r * Math.PI) / 180)}):oh=roth(${num((c.r * Math.PI) / 180)})` : '';
    const place = c.frame ? framed(c.frame, c.offset + into * sp, delay, W, H) : {
      chain: `scale=w=${Math.round((W * c.size) / 100)}:h=${Math.round((H * c.size) / 100)}:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1,format=rgba${turn}`,
      at: `x='W*${num(c.x / 100)}-w/2':y='H*${num(c.y / 100)}-h/2'`,
    };
    graph.push(`${src}${place.chain}${alpha(c, into, d)},${shift}[o${n}]`);
    graph.push(`[${cur}][o${n}]overlay=${place.at}:${on}[q${n}]`);
    cur = `q${n}`;
    n++;
  }
  const r = ((req.rotate % 360) + 360) % 360;
  const turn = r === 90 ? ['transpose=1'] : r === 270 ? ['transpose=2'] : r === 180 ? ['hflip', 'vflip'] : [];
  const end = [...turn, ...fadeFilters(len, req.fadeIn, req.fadeOut, false), under ? 'format=yuva420p' : 'format=yuv420p'];
  graph.push(`[${cur}]${end.join(',')}[v${i}]`);
  return { inputs, graph };
}
