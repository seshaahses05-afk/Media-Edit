// One export output's settings: the format, the Video and Audio tabs and what to export. 0 means "as
// the source" for size, frame rate and sample rate. `clean` keeps anything read back (or sent to the export queue)
// inside what the formats allow. Pure.
import { AUDIO_CODECS, formatDef, FORMATS, VIDEO_CODECS, type AudioCodecId, type FormatId, type HwEncoder, type VideoCodecId } from './formats.js';

export type RateMode = 'quality' | 'cbr' | 'vbr1' | 'vbr2';
export type FieldOrder = 'progressive' | 'tff' | 'bff';
export type Channels = 'source' | 'mono' | 'stereo' | '5.1';

export interface VideoSettings {
  codec: VideoCodecId;
  hw: HwEncoder;
  /** 0 × 0: the source's size. */
  width: number; height: number;
  /** 0: the source's frame rate. */
  fps: number;
  field: FieldOrder;
  /** '' = automatic. H.264: baseline, main, high; HEVC: main, main10. */
  profile: string;
  /** '' = automatic, e.g. "4.1". */
  level: string;
  /** Quality 1–100 for `quality`; target and maximum in Mbps for the others. */
  rate: RateMode; quality: number; target: number; max: number;
  /** Keyframe distance in frames; 0 = automatic. */
  keyint: number;
  /** DVD: PAL (25 fps, 720 × 576) or NTSC (29.97 fps, 720 × 480); 16:9 or 4:3. */
  tv: 'pal' | 'ntsc'; wide: boolean;
  /** Picture sequences: one picture per frame, or only the first frame. */
  sequence: boolean;
}

export interface AudioSettings {
  codec: AudioCodecId;
  /** 0: the source's sample rate. */
  rate: number;
  channels: Channels;
  kbps: number;
}

export interface EncodeSettings {
  format: FormatId;
  /** The preset's name ("Custom" once changed). */
  preset: string;
  exportVideo: boolean;
  exportAudio: boolean;
  video: VideoSettings;
  audio: AudioSettings;
}

export const FPS_CHOICES = [0, 10, 12, 15, 23.976, 24, 25, 29.97, 30, 50, 59.94, 60];
export const RATE_CHOICES = [0, 22050, 32000, 44100, 48000, 96000];
export const H264_LEVELS = ['', '3.0', '3.1', '4.0', '4.1', '4.2', '5.0', '5.1', '5.2', '6.0', '6.1', '6.2'];
export const HEVC_LEVELS = ['', '4.0', '4.1', '5.0', '5.1', '5.2', '6.0', '6.1', '6.2'];

const VIDEO_BASE: VideoSettings = {
  codec: 'h264', hw: 'software', width: 0, height: 0, fps: 0, field: 'progressive', profile: '', level: '',
  rate: 'quality', quality: 80, target: 16, max: 24, keyint: 0, tv: 'pal', wide: true, sequence: true,
};

/** Sensible first settings for a format (before any preset). */
export function defaultsFor(id: FormatId): EncodeSettings {
  const f = formatDef(id);
  const audioCodec = f.audio[0] ?? 'aac';
  const kbps = audioCodec === 'ac3' ? 192 : audioCodec === 'mp2' ? 224 : 320;
  return {
    format: f.id, preset: 'Custom', exportVideo: f.kind !== 'audio', exportAudio: f.audio.length > 0,
    video: { ...VIDEO_BASE, codec: f.video[0] ?? 'h264', ...(f.id === 'agif' ? { width: 480, height: 0, fps: 15 } : {}) },
    audio: { codec: audioCodec, rate: f.id === 'mxf_op1a' || f.id === 'mpeg2dvd' ? 48000 : 0, channels: 'source', kbps },
  };
}

const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const oneOf = <T extends string>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d);
const even = (v: number) => (v ? Math.max(2, Math.round(v / 2) * 2) : 0);

/** Settings read back or sent to the queue, kept inside what the format allows. */
export function cleanEncode(raw: unknown): EncodeSettings {
  const r = (raw ?? {}) as Partial<EncodeSettings> & { video?: Partial<VideoSettings>; audio?: Partial<AudioSettings> };
  const d = defaultsFor(oneOf(r.format, FORMATS.map((f) => f.id), 'h264'));
  const f = formatDef(d.format), v: Partial<VideoSettings> = r.video ?? {}, a: Partial<AudioSettings> = r.audio ?? {};
  const codec = oneOf(v.codec, f.video, d.video.codec);
  const hwOk = codec === 'h264' || codec === 'hevc';
  return {
    format: d.format,
    preset: typeof r.preset === 'string' && r.preset.length < 120 ? r.preset : 'Custom',
    exportVideo: f.kind !== 'audio' && r.exportVideo !== false,
    exportAudio: f.audio.length > 0 && r.exportAudio !== false,
    video: {
      codec, hw: hwOk ? oneOf(v.hw, ['software', 'nvidia', 'intel', 'amd'] as const, 'software') : 'software',
      width: even(num(v.width, 0, 8192, 0)), height: even(num(v.height, 0, 8192, 0)), fps: num(v.fps, 0, 240, d.video.fps),
      field: oneOf(v.field, ['progressive', 'tff', 'bff'] as const, 'progressive'),
      profile: oneOf(v.profile, ['', 'baseline', 'main', 'high', 'main10'] as const, ''),
      level: typeof v.level === 'string' && /^(\d\.\d)?$/.test(v.level) ? v.level : '',
      rate: oneOf(v.rate, ['quality', 'cbr', 'vbr1', 'vbr2'] as const, 'quality'),
      quality: num(v.quality, 1, 100, 80), target: num(v.target, 0.1, 800, 16), max: num(v.max, 0.1, 800, 24),
      keyint: Math.round(num(v.keyint, 0, 1000, 0)),
      tv: oneOf(v.tv, ['pal', 'ntsc'] as const, 'pal'), wide: v.wide !== false, sequence: v.sequence !== false,
    },
    audio: {
      codec: oneOf(a.codec, f.audio.length ? f.audio : ['aac'] as AudioCodecId[], d.audio.codec),
      rate: RATE_CHOICES.includes(a.rate as number) ? (a.rate as number) : d.audio.rate, channels: oneOf(a.channels, ['source', 'mono', 'stereo', '5.1'] as const, 'source'),
      kbps: num(a.kbps, 32, 640, d.audio.kbps),
    },
  };
}

/** "MP4 · H.264 · 1920×1080 · VBR 1 pass 16 Mbps · AAC 320 kbps" (the queue and the Summary). */
export function describeEncode(s: EncodeSettings): string {
  const f = formatDef(s.format), v = s.video, parts = [f.ext.slice(1).toUpperCase()];
  if (s.exportVideo && f.kind !== 'audio') {
    parts.push(VIDEO_CODECS[v.codec].label);
    if (v.width && v.height) parts.push(`${v.width}×${v.height}`);
    if (v.fps) parts.push(`${v.fps} fps`);
    if (!VIDEO_CODECS[v.codec].fixedRate && f.kind === 'video') {
      parts.push(v.rate === 'quality' ? `quality ${v.quality}` : v.rate === 'cbr' ? `CBR ${v.target} Mbps` : `VBR ${v.rate === 'vbr2' ? '2' : '1'} pass ${v.target} Mbps`);
    }
    if (f.kind === 'sequence') parts.push(v.sequence ? 'sequence' : 'one frame');
  }
  if (s.exportAudio && f.audio.length) {
    const ac = AUDIO_CODECS[s.audio.codec];
    parts.push(ac.pcm ? ac.label : `${ac.label} ${s.audio.kbps} kbps`);
  }
  return parts.join(' · ');
}
