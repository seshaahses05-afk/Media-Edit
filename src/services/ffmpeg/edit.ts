// FFmpeg command lines for the Video tool (VIDEO_TAB_SPEC §9). Pure: given a request and what is
// known about the source, it returns the steps to run. Running them is done by run.ts.
// Quality and rules: fast copy or exact re-encode.
import { rampExpr } from '../../core/edit/pen-points.js';
import { atempoChain } from '../../core/reel/reel.js';
import { join } from 'node:path';
import { valueExpr } from '../../core/edit/reframe.js';
import { motionFromKeys } from '../../core/edit/motion.js';
import { exactReason, type SourceCodec } from '../../core/edit/save-rules.js';
import { AFADE_CURVES, clampCurve } from '../../core/audio/fades.js';
import type { ExportRequest } from '../../shared/types.js';
import { isMono, stereoFrom, fadeFilters, graphInFile, num } from './filter-text.js';
import { clipPart, reelFinish, reelHasSound, reelJoin, reelSteps } from './reel-graph.js';
import { reelUnder } from './reel-rows.js';
import { hasOverlay, overlayGraph } from './overlay-graph.js';
import { seqCanvas, seqGraph } from './seq-graph.js';
import { convertExt, convertStep, describeConvert } from './convert.js';
import { describeEncodeOutput, encodeExt, encodePlan } from './encode.js';

export interface SourceInfo {
  codec: SourceCodec;
  hasAudio: boolean;
  /** False for sound-only files (the Audio tool's "Save with fades"). */
  hasVideo: boolean;
  /** Clockwise turn already stored in the file's rotation flag. */
  rotationCw: number;
  /** Source file extension, with the dot. */
  ext: string;
  /** Picture size as stored (before the rotation flag); used to size clips on upper video tracks. */
  width?: number;
  height?: number;
}

export interface EditStep {
  args: string[];
  /** Seconds of output this step writes (for the progress bar). */
  seconds: number;
  /** Small text files this step reads (a reel's caption lists), written before running and deleted after. */
  files?: Array<{ path: string; content: string }>;
}

export interface EditPlan {
  steps: EditStep[];
  /** Small text files to write before running (the join list). */
  files: Array<{ path: string; content: string }>;
  /** Temporary files to delete afterwards. */
  temp: string[];
  exact: boolean;
  /** Reel cover picture made in the temporary folder, to be put next to the reel. */
  cover?: string;
  /** Folders to make before running (a picture sequence's folder). */
  dirs?: string[];
}

const KEEP_EXT = ['.mp4', '.mov', '.m4v', '.mkv'];

/** Whether this request re-encodes. Fast is only used when nothing needs Exact. */
export function isExact(req: ExportRequest, info: SourceInfo): boolean {
  return req.save === 'exact' || exactReason(req, info.codec) !== null;
}

/** Short description for the export queue, e.g. "MP4 · H.264 · Exact" or "MOV · copy · Fast". */
export function describeOutput(req: ExportRequest, info: SourceInfo): string {
  if (req.kind === 'convert' && req.convert) return describeConvert(req.convert, info);
  if (req.kind === 'encode' && req.encode) return describeEncodeOutput(req.encode);
  const ext = outputExt(req, info).slice(1).toUpperCase();
  if (req.kind === 'audioFade') {
    const sound = ({ '.wav': 'PCM 24-bit', '.flac': 'FLAC', '.mp3': 'MP3' } as Record<string, string>)[outputExt(req, info)] ?? 'AAC';
    if (info.hasVideo && req.cuts?.length) return `${ext} · H.264 · ${sound} sound · cut`;
    return info.hasVideo ? `${ext} · same video · ${sound} sound` : `${ext} · ${sound}`;
  }
  if (!isExact(req, info)) return `${ext} · same video · Fast`;
  const hevc = req.format === 'h265' || ((req.format === 'same' || req.format === 'mov') && info.codec === 'hevc');
  const size = req.reframe ? ` · ${req.reframe.width}×${req.reframe.height}` : '';
  return `${ext} · ${hevc ? 'H.265' : 'H.264'}${size} · Exact`;
}

/** Extension of the new file (keeps the container when it can). */
export function outputExt(req: ExportRequest, info: SourceInfo): string {
  if (req.kind === 'convert' && req.convert) return convertExt(req.convert, info);
  if (req.kind === 'encode' && req.encode) return encodeExt(req.encode);
  if (req.kind === 'audioFade') {
    const ext = info.ext.toLowerCase();
    if (info.hasVideo) return KEEP_EXT.includes(ext) ? ext : '.mp4';
    if (['.wav', '.aif', '.aiff'].includes(ext)) return '.wav';
    return ['.flac', '.mp3'].includes(ext) ? ext : '.m4a';
  }
  if (req.format === 'mov') return '.mov';
  if (req.format === 'h264' || req.format === 'h265') return '.mp4';
  const ext = info.ext.toLowerCase();
  return isExact(req, info) && !KEEP_EXT.includes(ext) ? '.mp4' : ext || '.mp4';
}

function videoEncoder(req: ExportRequest, info: SourceInfo): string[] {
  const hevc = req.format === 'h265' || ((req.format === 'same' || req.format === 'mov') && info.codec === 'hevc');
  return hevc
    ? ['-c:v', 'libx265', '-crf', '20', '-preset', req.fast ? 'fast' : 'slow', '-tag:v', 'hvc1']
    : ['-c:v', 'libx264', '-crf', '18', '-preset', req.fast ? 'fast' : 'slow'];
}

const HEAD = ['-hide_banner', '-v', 'error', '-nostdin', '-y'];
const TAIL = ['-progress', 'pipe:1', '-nostats'];

function rotateFilter(cw: number): string[] {
  const r = ((cw % 360) + 360) % 360;
  return r === 90 ? ['transpose=1'] : r === 270 ? ['transpose=2'] : r === 180 ? ['hflip', 'vflip'] : [];
}

/**
 * The video chain for one part (after the automatic upright turn FFmpeg already does). `noFades`: the fades are
 * added later, after the upper video tracks are laid over, so they fade too.
 */
function videoChain(req: ExportRequest, len: number, offset: number, noFades = false): { chain: string; complex?: (input: string, out: string) => string } {
  // Rows under the main video: the fill goes out on its own as [rfl] and the picture is laid on see-through.
  const split = reelUnder(req);
  const parts: string[] = [...rotateFilter(req.rotate)];
  const fades = noFades ? [] : fadeFilters(len, req.fadeIn, req.fadeOut, false);
  const rf = req.reframe;
  if (rf) {
    // Reframe: the picture is scaled (Crop covers the frame, Fit fits inside it, times the zoom), turned,
    // and placed at x / y over a background — the same placement as the preview (core/edit/reframe.ts placePicture).
    const W = Math.max(2, Math.round(rf.width / 2) * 2), H = Math.max(2, Math.round(rf.height / 2) * 2);
    const fit = rf.fill !== 'crop';
    const pose = { x: rf.position, y: rf.positionY ?? rf.position, z: rf.zoom ?? 100, r: rf.rotation ?? 0 };
    // Separate keyframes per property; older requests carry one list for all.
    const m = rf.motion ?? motionFromKeys(rf.keys);
    const xE = valueExpr(m.pos.map((k) => ({ t: k.t, v: k.x })), rf.smooth, offset, pose.x, 100);
    const yE = valueExpr(m.pos.map((k) => ({ t: k.t, v: k.y })), rf.smooth, offset, pose.y, 100);
    const zE = valueExpr(m.scale, rf.smooth, offset, pose.z, 100);
    const rE = valueExpr(m.rot, rf.smooth, offset, pose.r, 1);
    // Only values that change need working out for every frame.
    const ev = m.pos.length > 1 || m.scale.length > 1 || m.rot.length > 1 ? 'frame' : 'init';
    const turned = m.rot.length > 0 || Math.abs(pose.r) > 1e-6;
    const color = rf.fill === 'color' && /^#[0-9a-f]{6}$/i.test(rf.color) ? '0x' + rf.color.slice(1) : 'black';
    const bw = Math.max(2, Math.round(W / 16) * 2), bh = Math.max(2, Math.round(H / 16) * 2);
    const bg = rf.fill === 'blur'
      ? `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},scale=${bw}:${bh},boxblur=6:2,scale=${W}:${H}`
      : `scale=${W}:${H},drawbox=x=0:y=0:w=iw:h=ih:color=${color}:t=fill`;
    const pre = parts.length ? parts.join(',') + ',' : '';
    const back = split ? `[rb]${bg},setsar=1,split=2[rfl][rz];[rz]format=yuva420p,colorchannelmixer=aa=0[rbg];` : `[rb]${bg},setsar=1[rbg];`;
    const tail = `,setsar=1${fades.length ? ',' + fades.join(',') : ''}`;
    if (!turned) {
      const base = fit ? `min(${W}/iw,${H}/ih)` : `max(${W}/iw,${H}/ih)`;
      return {
        chain: '',
        complex: (input, out) =>
          `${input}${pre}split=2[rb][rf];${back}` +
          `[rf]scale=w='max(2,trunc(iw*${base}*(${zE})/2)*2)':h='max(2,trunc(ih*${base}*(${zE})/2)*2)':eval=${ev}:flags=bicubic,setsar=1[rfg];` +
          `[rbg][rfg]overlay=x='(W-w)*(${xE})':y='(H-h)*(${yE})':eval=${ev}:shortest=1${tail}${out}`,
      };
    }
    // Rotation: the picture is turned around its centre on a see-through square (its diagonal), then scaled; its
    // centre is placed where the unturned picture's centre would be.
    const sw = rf.srcW && rf.srcW > 0 ? rf.srcW : 1920, sh = rf.srcH && rf.srcH > 0 ? rf.srcH : 1080;
    const s = num(fit ? Math.min(W / sw, H / sh) : Math.max(W / sw, H / sh));
    const pw = `${num(sw)}*${s}*(${zE})`, ph = `${num(sh)}*${s}*(${zE})`;
    return {
      chain: '',
      complex: (input, out) =>
        `${input}${pre}split=2[rb][rf];${back}` +
        `[rf]format=rgba,rotate=a='(${rE})*PI/180':c=none:ow='hypot(iw,ih)':oh='hypot(iw,ih)',` +
        `scale=w='max(2,trunc(iw*${s}*(${zE})/2)*2)':h=-2:eval=frame:flags=bicubic,setsar=1[rfg];` +
        `[rbg][rfg]overlay=x='(W-${pw})*(${xE})+(${pw})/2-w/2':y='(H-${ph})*(${yE})+(${ph})/2-h/2':eval=frame:shortest=1${tail}${out}`,
    };
  }
  parts.push(...fades);
  return { chain: parts.join(',') };
}

function audioChain(req: ExportRequest, len: number): string {
  const parts: string[] = [];
  if (Math.abs(req.volume - 1) > 1e-6) parts.push(`volume=${num(Math.max(0, req.volume))}`);
  parts.push(...fadeFilters(len, req.fadeIn, req.fadeOut, true));
  return parts.join(',');
}

const withAudio = (req: ExportRequest, info: SourceInfo) => info.hasAudio && !req.mute;

/** Re-encode one or more parts (joined in order) into `out`. */
/**
 * Sound for one part with added sound files: the video's own sound (volume, unless deleted) or silence,
 * mixed with every added sound that plays during the part, each from the right point and at its own volume;
 * then the fades. `first` is the next free input number; returns the extra inputs and the filter text.
 */
function mixedSound(req: ExportRequest, info: SourceInfo, i: number, s: { start: number; end: number }, first: number): { inputs: string[]; graph: string[] } {
  const len = Math.max(0, s.end - s.start);
  const inputs: string[] = [];
  const graph: string[] = [];
  const std = stereoFrom(false);
  const vol = Math.abs(req.volume - 1) > 1e-6 ? `volume=${num(Math.max(0, req.volume))},` : '';
  graph.push(withAudio(req, info) ? `[${i}:a:0]${vol}${stereoFrom(isMono(req, req.source))},apad[sb${i}]` : `anullsrc=r=48000:cl=stereo,${std}[sb${i}]`);
  const labels = [`[sb${i}]`];
  let n = first;
  for (const snd of req.sounds ?? []) {
    const from = Math.max(s.start, snd.start), to = Math.min(s.end, snd.start + snd.length);
    if (to - from < 0.01) continue;
    // A clip at another speed reads speed × as much of its file, then plays it faster or slower: with its
    // pitch kept (atempo), or higher / lower like a tape (keepPitch false).
    const sp = snd.speed && snd.speed > 0 ? snd.speed : 1;
    inputs.push('-ss', num(snd.offset + (from - snd.start) * sp), '-t', num((to - from) * sp), '-i', snd.path);
    const ms = Math.round((from - s.start) * 1000);
    // Pen points: the volume follows them, in the file's time (this piece starts `c0` into the file).
    const c0 = snd.offset + (from - snd.start) * sp;
    const level = snd.pts?.length ? `volume=eval=frame:volume='${num(Math.max(0, snd.volume))}*(${rampExpr(snd.pts, `(t+${num(c0)})`)})'` : `volume=${num(Math.max(0, snd.volume))}`;
    const tempo = sp === 1 ? [] : snd.keepPitch === false ? [`asetrate=${Math.round(48000 * sp)}`, 'aresample=48000'] : atempoChain(sp);
    graph.push(`[${n}:a:0]${[stereoFrom(isMono(req, snd.path)), level, ...tempo].join(',')},adelay=delays=${ms}:all=1[sx${n}]`);
    labels.push(`[sx${n}]`);
    n++;
  }
  const fades = fadeFilters(len, req.fadeIn, req.fadeOut, true);
  graph.push(`${labels.join('')}amix=inputs=${labels.length}:duration=first:normalize=0,atrim=0:${num(len)}${fades.length ? ',' + fades.join(',') : ''},asetpts=PTS-STARTPTS[a${i}]`);
  return { inputs, graph };
}

/** One part read from the source itself (before the sequence, or when a part is one untouched piece of it). */
/** `parts`: how many parts (their inputs come first, the others' after them). */
function seqless(req: ExportRequest, info: SourceInfo, i: number, s: { start: number; end: number }, parts: number, inputs: string[], extra: string[], graph: string[]): void {
  const len = Math.max(0, s.end - s.start);
  inputs.push('-ss', num(s.start), '-t', num(len), '-i', req.source);
  const layered = hasOverlay(req, s);
  const v = videoChain(req, len, s.start, layered);
  const label = layered ? `m${i}` : `v${i}`;
  // Reframe's inner labels get the part number, so several parts (a reel) never share one.
  if (v.complex) graph.push(v.complex(`[${i}:v:0]`, `,setpts=PTS-STARTPTS[${label}]`).replace(/\[(rb|rf|rbg|rfg|rfl|rz)\]/g, `[$1_${i}]`));
  else graph.push(`[${i}:v:0]${v.chain ? v.chain + ',' : ''}setpts=PTS-STARTPTS[${label}]`);
  if (v.complex && reelUnder(req)) graph.push(`[rfl_${i}]setpts=PTS-STARTPTS[fl${i}]`);
  if (layered) {
    const o = overlayGraph(req, info, i, s, parts + extra.filter((x) => x === '-i').length);
    extra.push(...o.inputs);
    graph.push(...o.graph);
  }
}

function exactPlan(req: ExportRequest, info: SourceInfo, out: string, tempDir?: string): EditStep {
  const whole = req, segs = req.segments;
  const lists: Array<{ path: string; content: string }> = [];
  const mixed = !!req.sounds?.length;
  const audio = mixed || withAudio(req, info) || reelHasSound(req);
  const extra: string[] = [];
  const inputs: string[] = [];
  const graph: string[] = [];
  let total = 0;
  segs.forEach((s, i) => {
    const len = Math.max(0, s.end - s.start);
    total += len;
    // A joined video fades in at its start and out at its end only, not at every join.
    const req = whole.kind === 'join' ? { ...whole, fadeIn: i === 0 ? whole.fadeIn : 0, fadeOut: i === segs.length - 1 ? whole.fadeOut : 0 } : whole;
    // Reel edit: an added clip is its own input, filled to the frame; the video's tracks are not on it.
    const clip = clipPart(req, i, s, audio);
    if (clip) { inputs.push(...clip.inputs); graph.push(...clip.graph); return; }
    if (req.seq) {
      // The sequence: the part's picture is built from its clips on a canvas that is input i.
      inputs.push(...seqCanvas(req, len));
      const g = seqGraph(req, i, s, segs.length + extra.filter((x) => x === '-i').length);
      extra.push(...g.inputs);
      graph.push(...g.graph);
    } else seqless(req, info, i, s, segs.length, inputs, extra, graph);
    if (mixed) {
      const m = mixedSound(req, info, i, s, segs.length + extra.filter((x) => x === '-i').length);
      extra.push(...m.inputs);
      graph.push(...m.graph);
    } else if (withAudio(req, info)) {
      const a = audioChain(req, len);
      // A reel makes every part's sound stereo later: a one-channel video goes to both sides at full level first.
      const up = req.reel && isMono(req, req.source) ? 'pan=stereo|c0=c0|c1=c0,' : '';
      graph.push(`[${i}:a:0]${up}${a ? a + ',' : ''}asetpts=PTS-STARTPTS[a${i}]`);
    } else if (audio) {
      graph.push(`anullsrc=r=48000:cl=stereo,atrim=0:${num(len)}[a${i}]`);
    }
  });
  const n = segs.length;
  const reel = reelSteps(req, segs.length, audio);
  graph.push(...reel.graph);
  // With a reel the joined parts get the texts and music on top (reelFinish writes [v] and [a]).
  const [vo, ao] = req.reel ? ['vc', 'ac'] : ['v', 'a'];
  if (req.reel) graph.push(...reelJoin(req, segs.map((s, i) => (s.end - s.start) / (req.reel!.speeds[i] || 1)), reel.v, reel.a, audio));
  else if (n > 1) {
    const ins = segs.map((_s, i) => (audio ? `[${reel.v[i]}][${reel.a[i]}]` : `[${reel.v[i]}]`)).join('');
    graph.push(`${ins}concat=n=${n}:v=1:a=${audio ? 1 : 0}[${vo}]${audio ? `[${ao}]` : ''}`);
  } else {
    graph.push(`[${reel.v[0]}]null[${vo}]`);
    if (audio) graph.push(`[${reel.a[0]}]anull[${ao}]`);
  }
  if (req.reel) {
    const lens = segs.map((s, i) => (s.end - s.start) / (req.reel!.speeds[i] || 1));
    // The fills, joined the same way, go under the rows that are under the main video.
    if (reel.f.length) graph.push(...reelJoin(req, lens, reel.f, [], false, { v: 'fc', a: '', tag: 'fj' }));

    total = lens.reduce((t, l, i) => t + l - (i < n - 1 && req.reel!.trans?.[i] ? Math.max(0.04, Math.min(req.reel!.trans[i]!.dur, l / 2, lens[i + 1] / 2)) : 0), 0);
    const fin = reelFinish(req, total, audio, segs.length + extra.filter((x) => x === '-i').length, tempDir);
    extra.push(...fin.inputs);
    graph.push(...fin.graph);
    lists.push(...fin.files);
  }
  return {
    ...(lists.length ? { files: lists } : {}),
    seconds: total,
    args: [...HEAD, ...inputs, ...extra, '-filter_complex', graph.join(';'), '-map', '[v]', ...(audio ? ['-map', '[a]'] : []),
      ...videoEncoder(req, info), ...(audio ? ['-c:a', 'aac', '-b:a', '320k'] : ['-an']),
      '-map_metadata', '0', '-map_chapters', '-1', '-movflags', '+faststart', ...TAIL, out],
  };
}

/** Sound encoder for a file with this extension (the Audio tool's saves). */
export function audioEncoderFor(ext: string): string[] {
  if (ext === '.wav') return ['-c:a', 'pcm_s24le'];
  if (ext === '.flac') return ['-c:a', 'flac'];
  if (ext === '.mp3') return ['-c:a', 'libmp3lame', '-q:a', '0'];
  return ['-c:a', 'aac', '-b:a', '320k'];
}

/**
 * The whole file with faded sound (A9): the picture, if any, is copied as it is; only the sound is
 * re-encoded. The curves are FFmpeg's power curves, the same ones the Audio tool plays.
 */
/** The Audio tool's fades as an FFmpeg filter ('' for none). */
export function audioFadeFilter(req: ExportRequest): string {
  const D = Math.max(0, req.segments[0]?.end ?? 0);
  const curve = (c?: number) => AFADE_CURVES[clampCurve(c ?? 0) + 2];
  const f: string[] = [];
  if (req.fadeIn > 0) f.push(`afade=t=in:st=0:d=${num(Math.min(req.fadeIn, D))}:curve=${curve(req.fadeInCurve)}`);
  if (req.fadeOut > 0) f.push(`afade=t=out:st=${num(Math.max(0, D - req.fadeOut))}:d=${num(Math.min(req.fadeOut, D))}:curve=${curve(req.fadeOutCurve)}`);
  return f.join(',');
}

/** Formats that start faster when the index is at the front. */
export function wantsFaststart(ext: string): boolean {
  return ['.mp4', '.mov', '.m4v', '.m4a'].includes(ext);
}

function audioFadeStep(req: ExportRequest, info: SourceInfo, out: string): EditStep {
  const D = Math.max(0, req.segments[0]?.end ?? 0);
  const f = [audioFadeFilter(req)].filter(Boolean);
  const ext = outputExt(req, info);
  return {
    seconds: D,
    args: [...HEAD, '-i', req.source, ...(info.hasVideo ? ['-map', '0:v:0', '-map', '0:a:0', '-c:v', 'copy'] : ['-vn']),
      '-af', f.join(',') || 'anull', ...audioEncoderFor(ext), '-map_metadata', '0', '-map_chapters', '-1',
      ...(wantsFaststart(ext) ? ['-movflags', '+faststart'] : []), ...TAIL, out],
  };
}

/** Stream copy of one part: no quality loss; the start snaps to the nearest keyframe. */
function copyStep(req: ExportRequest, info: SourceInfo, s: { start: number; end: number }, out: string): EditStep {
  const len = Math.max(0, s.end - s.start);
  const turn = ((req.rotate % 360) + 360) % 360;
  // Lossless turn: FFmpeg writes the new rotation flag; anticlockwise degrees.
  const rotate = turn ? ['-display_rotation:v:0', String((360 - ((info.rotationCw + turn) % 360)) % 360)] : [];
  return {
    seconds: len,
    args: [...HEAD, ...rotate, '-ss', num(s.start), '-i', req.source, '-t', num(len),
      '-map', '0:v:0', ...(withAudio(req, info) ? ['-map', '0:a?'] : []), '-c', 'copy', ...(withAudio(req, info) ? [] : ['-an']),
      '-map_metadata', '0', '-map_chapters', '-1', '-avoid_negative_ts', 'make_zero', ...TAIL, out],
  };
}

/**
 * The steps that turn `req` into the file `out`. Temporary files (fast join only) go in `tempDir`.
 */
/**
 * A reel with a cover: the reel is made in the temporary folder, the cover frame is taken from it (texts and
 * stickers included), and the reel is copied to `out` with the picture stored inside as its thumbnail (MP4 / MOV).
 */
function coverPlan(req: ExportRequest, info: SourceInfo, out: string, tempDir: string): EditPlan {
  const ext = outputExt(req, info), reel = join(tempDir, `reel${ext}`), cover = join(tempDir, 'cover.jpg');
  const made = graphInFile(exactPlan(req, info, reel, tempDir), join(tempDir, 'graph.txt'));
  const main = made.step, files = [...made.files, ...(main.files ?? [])];
  const at = Math.max(0, Math.min(req.reel!.cover!, Math.max(0, main.seconds - 0.05)));
  const inside = ['.mp4', '.mov', '.m4v'].includes(ext);
  return {
    exact: true, cover, temp: [reel, cover, ...files.map((f) => f.path)], files,
    steps: [
      main,
      { seconds: 0.5, args: [...HEAD, '-ss', num(at), '-i', reel, '-frames:v', '1', '-q:v', '2', ...TAIL, cover] },
      { seconds: 0.5, args: [...HEAD, '-i', reel, ...(inside ? ['-i', cover, '-map', '0', '-map', '1', '-c', 'copy', '-disposition:v:1', 'attached_pic'] : ['-map', '0', '-c', 'copy']),
        '-movflags', '+faststart', ...TAIL, out] },
    ],
  };
}

export function buildEditPlan(req: ExportRequest, info: SourceInfo, out: string, tempDir: string): EditPlan {
  if (req.kind === 'audioFade') return { steps: [audioFadeStep(req, info, out)], files: [], temp: [], exact: true };
  if (req.kind === 'convert') return { steps: [convertStep(req, info, out)], files: [], temp: [], exact: req.convert?.video !== 'same' };
  if (req.kind === 'encode') return encodePlan(req, info, out, tempDir);
  const exact = isExact(req, info);
  if (exact && req.reel?.cover !== undefined) return coverPlan(req, info, out, tempDir);
  if (exact) {
    const made = graphInFile(exactPlan(req, info, out, tempDir), join(tempDir, 'graph.txt'));
    const files = [...made.files, ...(made.step.files ?? [])];
    return { steps: [made.step], files, temp: files.map((f) => f.path), exact };
  }
  if (req.segments.length === 1) return { steps: [copyStep(req, info, req.segments[0], out)], files: [], temp: [], exact };
  // Fast join: copy each part, then put them end to end without re-encoding.
  const ext = outputExt(req, info);
  const parts = req.segments.map((_s, i) => join(tempDir, `part_${i + 1}${ext}`));
  const list = join(tempDir, 'parts.txt');
  const total = req.segments.reduce((a, s) => a + Math.max(0, s.end - s.start), 0);
  const steps = req.segments.map((s, i) => copyStep({ ...req, rotate: 0 }, info, s, parts[i]));
  steps.push({
    seconds: total,
    args: [...HEAD, '-f', 'concat', '-safe', '0', '-i', list, '-map', '0:v:0', '-map', '0:a?', '-c', 'copy', ...TAIL, out],
  });
  return {
    steps, exact,
    files: [{ path: list, content: parts.map((p) => `file '${p.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n') + '\n' }],
    temp: [...parts, list],
  };
}
