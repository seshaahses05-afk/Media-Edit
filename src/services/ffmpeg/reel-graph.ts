// Reel edit in exports: added clips as parts (filled to the frame, centred, or where the box put them — moved, scaled,
// turned, over Reframe's fill),
// each part's speed and the colour look, then — on the finished reel's clock — the texts on top and the music
// mixed in. Pure; used by edit.ts.
import { clipRect, type ClipPlace } from '../../core/reel/clip-place.js';
import { atempoChain, xfadeName } from '../../core/reel/reel.js';
import { lookFilter } from '../../core/reel/look.js';
import type { ExportRequest } from '../../shared/types.js';
import { isMono, num, stereoFrom } from './filter-text.js';
import { animatedPart } from './reel-anim.js';
import { lookKeepingAlpha, reelUnder, rowsOn } from './reel-rows.js';

const STD_AUDIO = 'aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo';

/** Does the reel need a sound track even when the video being reframed has none (added clips' sound, music)? */
export function reelHasSound(req: ExportRequest): boolean {
  const r = req.reel;
  return !!r && (!!r.music?.length || !!r.clips?.some((c) => c?.hasAudio));
}

/** Input arguments and filters for part `i` when it is an added clip; null for a part of the video itself. */
export function clipPart(req: ExportRequest, i: number, s: { start: number; end: number }, audio: boolean): { inputs: string[]; graph: string[] } | null {
  const clip = req.reel?.clips?.[i];
  if (!clip || !req.reframe) return null;
  const len = Math.max(0, s.end - s.start);
  const W = Math.max(2, Math.round(req.reframe.width / 2) * 2), H = Math.max(2, Math.round(req.reframe.height / 2) * 2);
  const inputs = clip.image ? ['-loop', '1', '-framerate', '30', '-t', num(len), '-i', clip.path] : ['-ss', num(s.start), '-t', num(len), '-i', clip.path];
  // With rows under the main video the part also gives its fill as [fl<i>] (a clip filling the frame: itself).
  const split = reelUnder(req);
  const graph = [clip.place
    ? placedClip(i, clip.place, W, H, req.reframe, split)
    : `[${i}:v:0]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,setpts=PTS-STARTPTS${split ? `,split=2[v${i}][fl${i}]` : `[v${i}]`}`];
  if (audio) graph.push(clip.hasAudio && !clip.image ? `[${i}:a:0]${stereoFrom(isMono(req, clip.path))},asetpts=PTS-STARTPTS[a${i}]` : `anullsrc=r=48000:cl=stereo,atrim=0:${num(len)}[a${i}]`);
  return { inputs, graph };
}

const even = (v: number) => Math.max(2, Math.round(v / 2) * 2);

/**
 * A placed clip: scaled to its size, turned around its centre on a see-through square, and laid with its centre
 * where the preview puts it, over the background Reframe's Fill says (a blurred copy of the clip, a colour, or black).
 */
function placedClip(i: number, place: ClipPlace, W: number, H: number, rf: NonNullable<ExportRequest['reframe']>, split = false): string {
  const p = clipRect(place, place.w, place.h, W, H);
  const color = rf.fill === 'color' && /^#[0-9a-f]{6}$/i.test(rf.color) ? '0x' + rf.color.slice(1) : 'black';
  const bg = rf.fill === 'blur'
    ? `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},scale=${even(W / 8)}:${even(H / 8)},boxblur=6:2,scale=${W}:${H}`
    : `scale=${W}:${H},drawbox=x=0:y=0:w=iw:h=ih:color=${color}:t=fill`;
  const turn = Math.abs(p.r) > 1e-6 ? `,format=rgba,rotate=a=${num((p.r * Math.PI) / 180)}:c=none:ow='hypot(iw,ih)':oh='hypot(iw,ih)'` : '';
  // `split`: the background goes out as the fill [fl<i>], and the clip is laid on see-through.
  const back = split ? `[cb${i}]${bg},setsar=1,setpts=PTS-STARTPTS,split=2[fl${i}][cz${i}];[cz${i}]format=yuva420p,colorchannelmixer=aa=0[cg${i}];` : `[cb${i}]${bg},setsar=1[cg${i}];`;
  return `[${i}:v:0]split=2[cb${i}][cf${i}];${back}` +
    `[cf${i}]scale=${even(p.w)}:${even(p.h)}:flags=bicubic,setsar=1${turn}[cp${i}];` +
    `[cg${i}][cp${i}]overlay=x='${num(p.cx)}-w/2':y='${num(p.cy)}-h/2':shortest=1,setsar=1,setpts=PTS-STARTPTS[v${i}]`;
}

/**
 * Each part's speed (picture clock; sound with its pitch kept), the look, the reel's video-sound volume, and the
 * same picture and sound format for every part so they can be joined. Returns the labels to join; with rows under
 * the main video the pictures keep their see-through and the fills ([fl<i>]) get the same steps (`f`).
 */
export function reelSteps(req: ExportRequest, n: number, audio: boolean): { graph: string[]; v: string[]; a: string[]; f: string[] } {
  const v = Array.from({ length: n }, (_x, i) => `v${i}`), a = Array.from({ length: n }, (_x, i) => `a${i}`);
  const split = reelUnder(req), f = split ? Array.from({ length: n }, (_x, i) => `fw${i}`) : [];
  if (!req.reel) return { graph: [], v, a, f };
  const graph: string[] = [];
  const look = lookFilter(req.reel.look);
  const vol = req.reel.videoVolume ?? 1;
  // Transitions (xfade) and animations need every part at the same frame rate.
  const anims = req.reel.anims ?? [];
  const fps = req.reel.trans?.some(Boolean) || anims.some(Boolean) ? ',fps=30' : '';
  const W = Math.max(2, Math.round((req.reframe?.width ?? 1080) / 2) * 2), H = Math.max(2, Math.round((req.reframe?.height ?? 1920) / 2) * 2);
  for (let i = 0; i < n; i++) {
    const sp = req.reel.speeds[i] || 1, seg = req.segments[i];
    const length = seg ? (seg.end - seg.start) / sp : 0;
    // The look comes after the animation, so the black around a moving part gets it too (as in the preview).
    const speed = `setpts=(PTS-STARTPTS)/${num(sp)}`;
    graph.push(...animatedPart(i, anims[i], length, W, H, speed, `${split ? lookKeepingAlpha(look, i) : (look ? look + ',' : '') + 'format=yuv420p'},setsar=1${fps}`, split));
    v[i] = `w${i}`;
    if (split) graph.push(`[fl${i}]${speed},${look ? look + ',' : ''}format=yuv420p,setsar=1${fps}[fw${i}]`);
    if (audio) {
      const steps = [STD_AUDIO, ...atempoChain(sp), ...(Math.abs(vol - 1) > 1e-6 ? [`volume=${num(Math.max(0, vol))}`] : [])];
      graph.push(`[a${i}]${steps.join(',')}[b${i}]`);
      a[i] = `b${i}`;
    }
  }
  return { graph, v, a, f };
}


/**
 * Joins the parts in order into [vc] (and [ac]): with a transition the next part overlaps the end of the one before
 * (xfade for the picture, acrossfade for the sound); without one they are simply put end to end. `out`: other names
 * (the fills under the rows, are joined the same way into [fc]).
 */
export function reelJoin(req: ExportRequest, lens: number[], v: string[], a: string[], audio: boolean, out = { v: 'vc', a: 'ac', tag: 'j' }): string[] {
  const n = lens.length, trans = req.reel?.trans ?? [];
  if (!trans.some(Boolean) || n < 2) {
    if (n === 1) return [`[${v[0]}]null[${out.v}]`, ...(audio ? [`[${a[0]}]anull[${out.a}]`] : [])];
    const ins = v.map((x, i) => (audio ? `[${x}][${a[i]}]` : `[${x}]`)).join('');
    return [`${ins}concat=n=${n}:v=1:a=${audio ? 1 : 0}[${out.v}]${audio ? `[${out.a}]` : ''}`];
  }
  const graph: string[] = [];
  let cv = v[0], ca = a[0], length = lens[0];
  for (let i = 1; i < n; i++) {
    const t = trans[i - 1];
    const d = t ? Math.max(0.04, Math.min(t.dur, lens[i - 1] / 2, lens[i] / 2)) : 0;
    const nv = i === n - 1 ? out.v : `${out.tag}v${i}`, na = i === n - 1 ? out.a : `${out.tag}a${i}`;
    if (t) {
      graph.push(`[${cv}][${v[i]}]xfade=transition=${xfadeName(t.kind)}:duration=${num(d)}:offset=${num(Math.max(0, length - d))}[${nv}]`);
      if (audio) graph.push(`[${ca}][${a[i]}]acrossfade=d=${num(d)}[${na}]`);
      length += lens[i] - d;
    } else {
      graph.push(`[${cv}]${audio ? `[${ca}]` : ''}[${v[i]}]${audio ? `[${a[i]}]` : ''}concat=n=2:v=1:a=${audio ? 1 : 0}[${nv}]${audio ? `[${na}]` : ''}`);
      length += lens[i];
    }
    cv = nv; ca = na;
  }
  return graph;
}

/**
 * After the parts are joined ([vc], [ac]): the rows' texts, stickers and layers in row order (reel-rows.ts),
 * and the music clips mixed in at their place. Writes [v] and [a]. `first` is the next free input.
 */
export function reelFinish(req: ExportRequest, total: number, audio: boolean, first: number, tempDir?: string): { inputs: string[]; graph: string[]; files: Array<{ path: string; content: string }> } {
  const rows = rowsOn(req, total, first, tempDir);
  const files = rows.files;
  const inputs = rows.inputs, graph = rows.graph;
  let n = rows.next;
  if (!audio) return { inputs, graph, files };
  const labels = ['[ac]'];
  for (const m of req.reel?.music ?? []) {
    const len = Math.min(m.length, Math.max(0, total - m.start));
    if (len < 0.05) continue;
    // An added clip's fixed sound at its part's speed: that much more of the file, sped up.
    const sp = m.speed ?? 1;
    inputs.push('-ss', num(m.offset), '-t', num(len * sp), '-i', m.path);
    const fades = [
      ...(m.fadeIn > 0 ? [`afade=t=in:st=0:d=${num(Math.min(m.fadeIn, len))}`] : []),
      ...(m.fadeOut > 0 ? [`afade=t=out:st=${num(Math.max(0, len - m.fadeOut))}:d=${num(Math.min(m.fadeOut, len))}`] : []),
    ];
    graph.push(`[${n}:a:0]${[stereoFrom(isMono(req, m.path)), ...(sp !== 1 ? atempoChain(sp) : [])].join(',')},volume=${num(Math.max(0, m.volume))}${fades.length ? ',' + fades.join(',') : ''},adelay=delays=${Math.round(m.start * 1000)}:all=1[mu${n}]`);
    labels.push(`[mu${n}]`);
    n++;
  }
  graph.push(labels.length > 1 ? `${labels.join('')}amix=inputs=${labels.length}:duration=first:normalize=0[a]` : '[ac]anull[a]');
  return { inputs, graph, files };
}
