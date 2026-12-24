// FFmpeg arguments for one export output: the picture (size kept in shape with black borders, frame
// rate, field order, pixel format), the encoder with its rate control, and the sound. Two-pass VBR gives two
// commands. Input, progress and file handling are added by services/ffmpeg/encode.ts. Pure.
import { AUDIO_CODECS, formatDef, videoEncoder, type VideoCodecId } from './formats.js';
import type { EncodeSettings, VideoSettings } from './settings.js';

export interface EncodeSource { width: number; height: number; fps: number; hasAudio: boolean; hasVideo: boolean }

const n = (v: number) => String(Math.round(v * 1000) / 1000);
/** Quality 1–100 → an x264-style CRF (100 → 13, 80 → 19, 1 → 43). */
export const crfFor = (q: number) => Math.round(43 - 0.3 * q);
/** Quality 1–100 → the 2–31 scale of the older encoders (lower is better). */
const qscale = (q: number) => Math.max(2, Math.min(31, Math.round(31 - q * 0.29)));

const PIX: Partial<Record<VideoCodecId, string>> = {
  xdcam422: 'yuv422p', prores_proxy: 'yuv422p10le', prores_lt: 'yuv422p10le', prores_422: 'yuv422p10le', prores_hq: 'yuv422p10le',
  prores_4444: 'yuva444p10le', dnxhr_lb: 'yuv422p', dnxhr_sq: 'yuv422p', dnxhr_hq: 'yuv422p', dnxhr_hqx: 'yuv422p10le', dnxhr_444: 'yuv444p10le',
  qtrle: 'rgb24', png: 'rgb24', mjpeg: 'yuvj420p', raw: 'bgr24', j2k: 'yuv420p', img_png: 'rgb24', img_jpeg: 'yuvj420p', img_tiff: 'rgb24',
  img_dpx: 'gbrp10le', img_exr: 'gbrpf32le', img_targa: 'bgr24', img_bmp: 'bgr24',
};
const PRORES = { prores_proxy: 0, prores_lt: 1, prores_422: 2, prores_hq: 3, prores_4444: 4 } as Record<string, number>;

/** The picture's chain: size (kept in shape: black borders), frame rate, field order. */
export function pictureFilters(v: VideoSettings, gif: boolean): string[] {
  const f: string[] = [];
  if (v.fps) f.push(`fps=${n(v.fps)}`);
  if (v.width && v.height && !gif) f.push(`scale=${v.width}:${v.height}:force_original_aspect_ratio=decrease:flags=bicubic`, `pad=${v.width}:${v.height}:(ow-iw)/2:(oh-ih)/2`, 'setsar=1');
  else if (v.width) f.push(`scale=${v.width}:-2:flags=lanczos`, 'setsar=1');
  else if (v.height) f.push(`scale=-2:${v.height}:flags=lanczos`, 'setsar=1');
  if (v.field !== 'progressive') f.push(`setfield=${v.field}`);
  return f;
}

function pixFmt(v: VideoSettings): string | null {
  const fixed = PIX[v.codec];
  if (fixed) return fixed;
  if (v.codec === 'gif' || v.codec === 'img_gif') return null;
  const ten = v.codec === 'hevc' && v.profile === 'main10';
  if (v.hw === 'nvidia') return ten ? 'p010le' : 'yuv420p';
  if (v.hw === 'intel' || v.hw === 'amd') return ten ? 'p010le' : 'nv12';
  return ten ? 'yuv420p10le' : 'yuv420p';
}

/** Rate control for encoders that have it; `pass` 1 or 2 for two-pass VBR. */
function rateArgs(v: VideoSettings, pass: 0 | 1 | 2, passlog: string): string[] {
  const T = `${n(v.target)}M`, M = `${n(Math.max(v.max, v.target))}M`, B = `${n(Math.max(v.max, v.target) * 2)}M`;
  const sw = v.hw === 'software', x26x = sw && (v.codec === 'h264' || v.codec === 'hevc');
  if (v.hw === 'nvidia') {
    if (v.rate === 'quality') return ['-rc', 'vbr', '-cq', String(crfFor(v.quality)), '-b:v', '0'];
    if (v.rate === 'cbr') return ['-rc', 'cbr', '-b:v', T, '-maxrate', T, '-bufsize', B];
    return ['-rc', 'vbr', '-b:v', T, '-maxrate', M, '-bufsize', B, ...(v.rate === 'vbr2' ? ['-multipass', 'fullres'] : [])];
  }
  if (v.hw === 'intel') {
    if (v.rate === 'quality') return ['-global_quality', String(crfFor(v.quality))];
    return ['-b:v', T, '-maxrate', v.rate === 'cbr' ? T : M, '-bufsize', B];
  }
  if (v.hw === 'amd') {
    if (v.rate === 'quality') return ['-rc', 'cqp', '-qp_i', String(crfFor(v.quality)), '-qp_p', String(crfFor(v.quality))];
    return ['-rc', v.rate === 'cbr' ? 'cbr' : 'vbr_peak', '-b:v', T, '-maxrate', v.rate === 'cbr' ? T : M];
  }
  if (v.rate === 'quality') return x26x ? ['-crf', String(crfFor(v.quality))] : ['-q:v', String(qscale(v.quality))];
  const twoPass = pass ? ['-pass', String(pass), '-passlogfile', passlog] : [];
  if (v.rate === 'cbr') return ['-b:v', T, '-minrate', T, '-maxrate', T, '-bufsize', B, ...(v.codec === 'h264' ? ['-x264-params', 'nal-hrd=cbr'] : []), ...twoPass];
  return ['-b:v', T, '-maxrate', M, '-bufsize', B, ...twoPass];
}

/** The encoder and everything about it. */
function videoArgs(s: EncodeSettings, pass: 0 | 1 | 2, passlog: string): string[] {
  const v = s.video, enc = videoEncoder(v.codec, v.hw), out = ['-c:v', enc];
  const pf = pixFmt(v);
  if (v.codec in PRORES) out.push('-profile:v', String(PRORES[v.codec]), '-vendor', 'apl0');
  else if (v.codec.startsWith('dnxhr_')) out.push('-profile:v', v.codec);
  else if (v.codec === 'xdcam422') {
    out.push('-b:v', '50M', '-minrate', '50M', '-maxrate', '50M', '-bufsize', '36408333', '-g', '12', '-bf', '2', '-intra_vlc', '1', '-non_linear_quant', '1', '-qmin', '1', '-qmax', '12', '-intra_dc_precision', '2');
  } else if (v.codec === 'img_jpeg' || v.codec === 'mjpeg' && !['cbr', 'vbr1', 'vbr2'].includes(v.rate)) out.push('-q:v', String(qscale(v.quality)));
  else if (!['qtrle', 'png', 'raw', 'gif', 'dvd'].includes(v.codec) && !v.codec.startsWith('img_')) out.push(...rateArgs(v, pass, passlog));
  if (v.codec === 'dvd') out.push(...(v.rate === 'quality' ? [] : ['-b:v', `${n(Math.min(v.target, 9.8))}M`, '-maxrate', '9.8M']));
  if (v.codec === 'h264' || v.codec === 'hevc') {
    if (v.hw === 'software') out.push('-preset', 'medium');
    else if (v.hw === 'nvidia') out.push('-preset', 'p5');
    if (v.profile && !(v.codec === 'hevc' && v.hw === 'software')) out.push('-profile:v', v.profile);
    if (v.level) out.push('-level:v', v.level);
    if (v.codec === 'hevc') out.push('-tag:v', 'hvc1');
  }
  if (v.codec === 'xvid') out.push('-vtag', 'XVID');
  if (v.keyint && v.codec !== 'xdcam422' && !VIDEO_INTRA.has(v.codec)) out.push('-g', String(v.keyint));
  if (v.field !== 'progressive' && ['h264', 'mpeg2', 'xdcam422', 'dvd', 'mpeg4'].includes(v.codec)) out.push('-flags', '+ildct+ilme', '-field_order', v.field === 'tff' ? 'tt' : 'bb');
  if (pf) out.push('-pix_fmt', pf);
  return out;
}
const VIDEO_INTRA = new Set<VideoCodecId>(['prores_proxy', 'prores_lt', 'prores_422', 'prores_hq', 'prores_4444', 'dnxhr_lb', 'dnxhr_sq', 'dnxhr_hq', 'dnxhr_hqx', 'dnxhr_444', 'png', 'raw', 'mjpeg', 'j2k']);

function audioArgs(s: EncodeSettings): string[] {
  const a = s.audio, c = AUDIO_CODECS[a.codec];
  const out = ['-c:a', c.encoder];
  if (!c.pcm) out.push('-b:a', `${a.kbps}k`);
  if (a.rate) out.push('-ar', String(a.rate));
  if (a.channels !== 'source') out.push('-ac', a.channels === 'mono' ? '1' : a.channels === 'stereo' ? '2' : '6');
  return out;
}

/**
 * The output part of each FFmpeg command (after `-i <source>`), ending with `out`. Two-pass VBR (software and the
 * older encoders) gives a first command that only measures (written to `nullOut`, e.g. NUL on Windows).
 */
export function encodeCommands(s: EncodeSettings, src: EncodeSource, out: string, passlog: string, nullOut: string): string[][] {
  const f = formatDef(s.format), v = s.video;
  const video = f.kind !== 'audio' && s.exportVideo && src.hasVideo;
  const audio = f.audio.length > 0 && s.exportAudio && src.hasAudio && !(f.kind === 'sequence');
  const gif = v.codec === 'gif';
  const chain = video ? pictureFilters(v, gif) : [];
  const vf = gif ? [`${chain.length ? chain.join(',') + ',' : ''}split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4`] : chain.length ? [chain.join(',')] : [];
  const maps = [...(video ? ['-map', '0:v:0'] : []), ...(audio ? ['-map', '0:a:0'] : [])];
  const dvd = v.codec === 'dvd' && video ? ['-target', `${v.tv}-dvd`, '-aspect', v.wide ? '16:9' : '4:3'] : [];
  const still = f.kind === 'sequence' && !v.sequence ? ['-frames:v', '1', '-update', '1'] : [];
  const tail = [...(['.mp4', '.mov', '.m4a'].includes(f.ext) ? ['-movflags', '+faststart'] : []), ...(f.kind === 'sequence' && v.sequence ? ['-start_number', '0'] : [])];
  const common = (pass: 0 | 1 | 2) => [...maps, ...dvd, ...(vf.length ? ['-vf', vf[0]] : []), ...(video ? videoArgs(s, pass, passlog) : ['-vn'])];
  const twoPass = video && v.rate === 'vbr2' && v.hw === 'software' && !VIDEO_INTRA.has(v.codec) && !['xdcam422', 'qtrle', 'gif', 'raw', 'dvd'].includes(v.codec) && f.kind === 'video';
  const sound = audio ? audioArgs(s) : ['-an'];
  const final = [...common(twoPass ? 2 : 0), ...sound, ...still, '-map_metadata', '0', ...tail, out];
  return twoPass ? [[...common(1), '-an', '-f', 'null', nullOut], final] : [final];
}
