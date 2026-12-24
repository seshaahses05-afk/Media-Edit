// Built-in export presets: common sizes and bitrates per format, including the sizes the social sites
// ask for (named after the sites, as chosen; nothing is uploaded). Each preset is the format's defaults
// with a few settings changed. The user's own presets are kept on this PC by the Export page. Pure.
import type { FormatId, VideoCodecId } from './formats.js';
import { defaultsFor, type AudioSettings, type EncodeSettings, type VideoSettings } from './settings.js';

type Patch = { v?: Partial<VideoSettings>; a?: Partial<AudioSettings> };
type Def = [name: string, patch: Patch];

const size = (width: number, height: number, target: number, max = target * 1.5): Partial<VideoSettings> => ({ width, height, rate: 'vbr1', target, max });
const aac = (kbps: number): Partial<AudioSettings> => ({ codec: 'aac', kbps, rate: 48000 });
const codec = (c: VideoCodecId, a: Partial<AudioSettings> = { codec: 'pcm24', rate: 48000 }): Patch => ({ v: { codec: c }, a });

const H264: Def[] = [
  ['Match Source - High quality', { v: { rate: 'quality', quality: 85 }, a: aac(320) }],
  ['Match Source - Medium quality', { v: { rate: 'quality', quality: 70 }, a: aac(192) }],
  ['Match Source - Small file', { v: { rate: 'quality', quality: 55 }, a: aac(128) }],
  ['High Quality 480p SD', { v: size(854, 480, 4), a: aac(320) }],
  ['High Quality 720p HD', { v: size(1280, 720, 10), a: aac(320) }],
  ['High Quality 1080p HD', { v: size(1920, 1080, 20, 24), a: aac(320) }],
  ['High Quality 2160p 4K', { v: size(3840, 2160, 50, 60), a: aac(320) }],
  ['YouTube 480p SD', { v: size(854, 480, 2.5), a: aac(320) }],
  ['YouTube 720p HD', { v: size(1280, 720, 5), a: aac(320) }],
  ['YouTube 1080p Full HD', { v: size(1920, 1080, 8), a: aac(320) }],
  ['YouTube 1440p 2K', { v: size(2560, 1440, 16), a: aac(320) }],
  ['YouTube 2160p 4K Ultra HD', { v: size(3840, 2160, 40), a: aac(320) }],
  ['Vimeo 720p HD', { v: size(1280, 720, 10), a: aac(320) }],
  ['Vimeo 1080p Full HD', { v: size(1920, 1080, 20), a: aac(320) }],
  ['Vimeo 2160p 4K Ultra HD', { v: size(3840, 2160, 50), a: aac(320) }],
  ['Facebook 720p HD', { v: size(1280, 720, 4), a: aac(192) }],
  ['Facebook 1080p Full HD', { v: size(1920, 1080, 8), a: aac(192) }],
  ['Instagram Reel 1080×1920', { v: size(1080, 1920, 8), a: aac(192) }],
  ['Instagram Post 1080×1350', { v: size(1080, 1350, 8), a: aac(192) }],
  ['Instagram Square 1080×1080', { v: size(1080, 1080, 8), a: aac(192) }],
  ['X 720p HD', { v: size(1280, 720, 6), a: aac(192) }],
  ['X 1080p Full HD', { v: size(1920, 1080, 10), a: aac(192) }],
  ['Mobile Device 720p HD', { v: { ...size(1280, 720, 5), profile: 'main' }, a: aac(160) }],
  ['Mobile Device 1080p HD', { v: { ...size(1920, 1080, 10), profile: 'main' }, a: aac(160) }],
];

const PRORES: Def[] = [['Apple ProRes 422 Proxy', codec('prores_proxy')], ['Apple ProRes 422 LT', codec('prores_lt')], ['Apple ProRes 422', codec('prores_422')],
  ['Apple ProRes 422 HQ', codec('prores_hq')], ['Apple ProRes 4444', codec('prores_4444')]];
const DNX: Def[] = [['DNxHR LB', codec('dnxhr_lb')], ['DNxHR SQ', codec('dnxhr_sq')], ['DNxHR HQ', codec('dnxhr_hq')], ['DNxHR HQX', codec('dnxhr_hqx')], ['DNxHR 444', codec('dnxhr_444')]];
const SEQ: Def[] = [['Match Source - sequence', { v: { sequence: true } }], ['First frame only', { v: { sequence: false } }]];
const xdcam = (w: number, h: number, fps: number, field: VideoSettings['field']): Patch => ({ v: { width: w, height: h, fps, field }, a: { codec: 'pcm24', rate: 48000 } });

const PRESETS: Partial<Record<FormatId, Def[]>> = {
  h264: H264,
  hevc: [
    ['Match Source - High quality', { v: { rate: 'quality', quality: 85 }, a: aac(320) }],
    ['Match Source - Medium quality', { v: { rate: 'quality', quality: 70 }, a: aac(192) }],
    ['High Quality 1080p HD', { v: size(1920, 1080, 12, 16), a: aac(320) }],
    ['High Quality 2160p 4K', { v: size(3840, 2160, 35, 45), a: aac(320) }],
    ['High Quality 2160p 4K 10-bit', { v: { ...size(3840, 2160, 40, 50), profile: 'main10' }, a: aac(320) }],
    ['YouTube 2160p 4K Ultra HD', { v: size(3840, 2160, 30), a: aac(320) }],
  ],
  quicktime: [...PRORES, ...DNX, ['H.264 Match Source', { v: { codec: 'h264', rate: 'quality', quality: 85 }, a: aac(320) }],
    ['Animation (lossless)', codec('qtrle')], ['PNG (lossless)', codec('png')]],
  prores_mxf: PRORES,
  dnx_mxf: DNX,
  mxf_op1a: [['XDCAM HD 422 1080i 25', xdcam(1920, 1080, 25, 'tff')], ['XDCAM HD 422 1080p 25', xdcam(1920, 1080, 25, 'progressive')],
    ['XDCAM HD 422 1080i 29.97', xdcam(1920, 1080, 29.97, 'tff')], ['XDCAM HD 422 720p 50', xdcam(1280, 720, 50, 'progressive')]],
  j2k_mxf: [['Match Source', { v: { rate: 'quality', quality: 85 } }]],
  mpeg2: [['Match Source - High bitrate', { v: { rate: 'vbr1', target: 15, max: 20 }, a: { codec: 'mp2', kbps: 384 } }],
    ['MPEG2 1080p HD', { v: size(1920, 1080, 20, 25), a: { codec: 'mp2', kbps: 384 } }], ['MPEG2 720p HD', { v: size(1280, 720, 10, 15), a: { codec: 'mp2', kbps: 256 } }]],
  mpeg2dvd: [['PAL DVD 16:9', { v: { tv: 'pal', wide: true, rate: 'vbr1', target: 6 }, a: { codec: 'ac3', kbps: 192, rate: 48000 } }],
    ['PAL DVD 4:3', { v: { tv: 'pal', wide: false, rate: 'vbr1', target: 6 }, a: { codec: 'ac3', kbps: 192, rate: 48000 } }],
    ['NTSC DVD 16:9', { v: { tv: 'ntsc', wide: true, rate: 'vbr1', target: 6 }, a: { codec: 'ac3', kbps: 192, rate: 48000 } }],
    ['NTSC DVD 4:3', { v: { tv: 'ntsc', wide: false, rate: 'vbr1', target: 6 }, a: { codec: 'ac3', kbps: 192, rate: 48000 } }]],
  mpeg4: [['Match Source', { v: { rate: 'vbr1', target: 8, max: 12 }, a: aac(192) }], ['Small 640×360', { v: size(640, 360, 1), a: aac(96) }]],
  avi: [['Motion JPEG Match Source', { v: { codec: 'mjpeg', rate: 'quality', quality: 85 }, a: { codec: 'pcm16' } }],
    ['Xvid Match Source', { v: { codec: 'xvid', rate: 'vbr1', target: 8, max: 12 }, a: { codec: 'mp3', kbps: 192 } }]],
  avi_raw: [['Uncompressed RGB Match Source', { a: { codec: 'pcm16' } }]],
  wmv: [['Match Source', { v: { rate: 'vbr1', target: 8, max: 12 }, a: { codec: 'wma', kbps: 192 } }], ['720p HD', { v: size(1280, 720, 4) , a: { codec: 'wma', kbps: 160 } }],
    ['1080p HD', { v: size(1920, 1080, 8), a: { codec: 'wma', kbps: 192 } }]],
  agif: [['Match Source - 15 fps', { v: { width: 0, height: 0, fps: 15 } }], ['640 wide - 15 fps', { v: { width: 640, height: 0, fps: 15 } }],
    ['480 wide - 15 fps', { v: { width: 480, height: 0, fps: 15 } }], ['320 wide - 12 fps', { v: { width: 320, height: 0, fps: 12 } }]],
  seq_png: SEQ, seq_jpeg: SEQ, seq_tiff: SEQ, seq_dpx: SEQ, seq_exr: SEQ, seq_targa: SEQ, seq_bmp: SEQ, seq_gif: SEQ,
  aac: [['AAC 320 kbps', { a: aac(320) }], ['AAC 256 kbps', { a: aac(256) }], ['AAC 192 kbps', { a: aac(192) }], ['AAC 128 kbps', { a: aac(128) }]],
  mp3: [['MP3 320 kbps', { a: { kbps: 320 } }], ['MP3 192 kbps', { a: { kbps: 192 } }], ['MP3 128 kbps', { a: { kbps: 128 } }]],
  wav: [['48 kHz 24-bit', { a: { codec: 'pcm24', rate: 48000 } }], ['48 kHz 16-bit', { a: { codec: 'pcm16', rate: 48000 } }], ['44.1 kHz 16-bit', { a: { codec: 'pcm16', rate: 44100 } }]],
  aiff: [['48 kHz 24-bit', { a: { codec: 'pcm24be', rate: 48000 } }], ['48 kHz 16-bit', { a: { codec: 'pcm16be', rate: 48000 } }], ['44.1 kHz 16-bit', { a: { codec: 'pcm16be', rate: 44100 } }]],
};

function apply(format: FormatId, name: string, p: Patch): EncodeSettings {
  const d = defaultsFor(format);
  return { ...d, preset: name, video: { ...d.video, ...p.v }, audio: { ...d.audio, ...p.a } };
}

/** The built-in presets of a format, in menu order. */
export function presetsFor(format: FormatId): EncodeSettings[] {
  return (PRESETS[format] ?? [['Match Source', {}]]).map(([name, p]) => apply(format, name, p));
}

/** The first preset of a format: what a newly chosen format starts with. */
export function firstPreset(format: FormatId): EncodeSettings {
  const name = format === 'h264' || format === 'hevc' ? 'High Quality 1080p HD' : undefined;
  const all = presetsFor(format);
  return all.find((p) => p.preset === name) ?? all[0];
}
