// Export formats like a media encoder's: each format's file type, the video codecs
// it can hold and the sound it takes, all made by the user's own FFmpeg. The names are plain descriptions of the
// file types; nothing is copied from other software. Pure.

export type FormatId =
  | 'h264' | 'hevc' | 'mpeg4' | 'mpeg2' | 'mpeg2dvd' | 'quicktime' | 'prores_mxf' | 'dnx_mxf' | 'mxf_op1a' | 'j2k_mxf'
  | 'avi' | 'avi_raw' | 'wmv' | 'agif'
  | 'seq_png' | 'seq_jpeg' | 'seq_tiff' | 'seq_dpx' | 'seq_exr' | 'seq_targa' | 'seq_bmp' | 'seq_gif'
  | 'aac' | 'aiff' | 'mp3' | 'wav';

export type VideoCodecId =
  | 'h264' | 'hevc' | 'mpeg4' | 'mpeg2' | 'xdcam422' | 'dvd'
  | 'prores_proxy' | 'prores_lt' | 'prores_422' | 'prores_hq' | 'prores_4444'
  | 'dnxhr_lb' | 'dnxhr_sq' | 'dnxhr_hq' | 'dnxhr_hqx' | 'dnxhr_444'
  | 'qtrle' | 'png' | 'mjpeg' | 'xvid' | 'raw' | 'wmv2' | 'j2k' | 'gif'
  | 'img_png' | 'img_jpeg' | 'img_tiff' | 'img_dpx' | 'img_exr' | 'img_targa' | 'img_bmp' | 'img_gif';

export type AudioCodecId = 'aac' | 'mp3' | 'mp2' | 'ac3' | 'wma' | 'pcm16' | 'pcm24' | 'pcm16be' | 'pcm24be';

/** video: a movie file; sequence: one picture per frame, in a folder of its own; audio: sound only. */
export type FormatKind = 'video' | 'sequence' | 'audio';

export interface FormatDef { id: FormatId; label: string; ext: string; kind: FormatKind; video: VideoCodecId[]; audio: AudioCodecId[] }

export const FORMATS: FormatDef[] = [
  { id: 'aac', label: 'AAC Audio', ext: '.m4a', kind: 'audio', video: [], audio: ['aac'] },
  { id: 'aiff', label: 'AIFF', ext: '.aif', kind: 'audio', video: [], audio: ['pcm16be', 'pcm24be'] },
  { id: 'agif', label: 'Animated GIF', ext: '.gif', kind: 'video', video: ['gif'], audio: [] },
  { id: 'prores_mxf', label: 'Apple ProRes MXF OP1a', ext: '.mxf', kind: 'video', video: ['prores_proxy', 'prores_lt', 'prores_422', 'prores_hq', 'prores_4444'], audio: ['pcm24', 'pcm16'] },
  { id: 'avi', label: 'AVI', ext: '.avi', kind: 'video', video: ['mjpeg', 'xvid'], audio: ['pcm16', 'mp3'] },
  { id: 'avi_raw', label: 'AVI (Uncompressed)', ext: '.avi', kind: 'video', video: ['raw'], audio: ['pcm16', 'pcm24'] },
  { id: 'seq_bmp', label: 'BMP', ext: '.bmp', kind: 'sequence', video: ['img_bmp'], audio: [] },
  { id: 'dnx_mxf', label: 'DNxHR MXF OP1a', ext: '.mxf', kind: 'video', video: ['dnxhr_lb', 'dnxhr_sq', 'dnxhr_hq', 'dnxhr_hqx', 'dnxhr_444'], audio: ['pcm24', 'pcm16'] },
  { id: 'seq_dpx', label: 'DPX', ext: '.dpx', kind: 'sequence', video: ['img_dpx'], audio: [] },
  { id: 'seq_gif', label: 'GIF', ext: '.gif', kind: 'sequence', video: ['img_gif'], audio: [] },
  { id: 'h264', label: 'H.264', ext: '.mp4', kind: 'video', video: ['h264'], audio: ['aac'] },
  { id: 'hevc', label: 'HEVC (H.265)', ext: '.mp4', kind: 'video', video: ['hevc'], audio: ['aac'] },
  { id: 'seq_jpeg', label: 'JPEG', ext: '.jpg', kind: 'sequence', video: ['img_jpeg'], audio: [] },
  { id: 'j2k_mxf', label: 'JPEG 2000 MXF OP1a', ext: '.mxf', kind: 'video', video: ['j2k'], audio: ['pcm24', 'pcm16'] },
  { id: 'mp3', label: 'MP3', ext: '.mp3', kind: 'audio', video: [], audio: ['mp3'] },
  { id: 'mpeg2', label: 'MPEG2', ext: '.mpg', kind: 'video', video: ['mpeg2'], audio: ['mp2', 'ac3'] },
  { id: 'mpeg2dvd', label: 'MPEG2-DVD', ext: '.mpg', kind: 'video', video: ['dvd'], audio: ['ac3', 'mp2'] },
  { id: 'mpeg4', label: 'MPEG4', ext: '.mp4', kind: 'video', video: ['mpeg4'], audio: ['aac'] },
  { id: 'mxf_op1a', label: 'MXF OP1a', ext: '.mxf', kind: 'video', video: ['xdcam422'], audio: ['pcm24', 'pcm16'] },
  { id: 'seq_exr', label: 'OpenEXR', ext: '.exr', kind: 'sequence', video: ['img_exr'], audio: [] },
  { id: 'seq_png', label: 'PNG', ext: '.png', kind: 'sequence', video: ['img_png'], audio: [] },
  { id: 'quicktime', label: 'QuickTime', ext: '.mov', kind: 'video', video: ['prores_proxy', 'prores_lt', 'prores_422', 'prores_hq', 'prores_4444', 'dnxhr_lb', 'dnxhr_sq', 'dnxhr_hq', 'dnxhr_hqx', 'dnxhr_444', 'h264', 'qtrle', 'png'], audio: ['pcm16', 'pcm24', 'aac'] },
  { id: 'seq_targa', label: 'Targa', ext: '.tga', kind: 'sequence', video: ['img_targa'], audio: [] },
  { id: 'seq_tiff', label: 'TIFF', ext: '.tif', kind: 'sequence', video: ['img_tiff'], audio: [] },
  { id: 'wav', label: 'Waveform Audio', ext: '.wav', kind: 'audio', video: [], audio: ['pcm16', 'pcm24'] },
  { id: 'wmv', label: 'Windows Media', ext: '.wmv', kind: 'video', video: ['wmv2'], audio: ['wma'] },
];

/** Each video codec: its name, FFmpeg encoder, and whether its size is fixed by its profile (no bitrate to set). */
export const VIDEO_CODECS: Record<VideoCodecId, { label: string; encoder: string; fixedRate?: boolean; hw?: boolean }> = {
  h264: { label: 'H.264', encoder: 'libx264', hw: true },
  hevc: { label: 'HEVC (H.265)', encoder: 'libx265', hw: true },
  mpeg4: { label: 'MPEG-4 Part 2', encoder: 'mpeg4' },
  mpeg2: { label: 'MPEG-2', encoder: 'mpeg2video' },
  xdcam422: { label: 'MPEG-2 XDCAM HD 422 (50 Mbps)', encoder: 'mpeg2video', fixedRate: true },
  dvd: { label: 'MPEG-2 DVD', encoder: 'mpeg2video' },
  prores_proxy: { label: 'Apple ProRes 422 Proxy', encoder: 'prores_ks', fixedRate: true },
  prores_lt: { label: 'Apple ProRes 422 LT', encoder: 'prores_ks', fixedRate: true },
  prores_422: { label: 'Apple ProRes 422', encoder: 'prores_ks', fixedRate: true },
  prores_hq: { label: 'Apple ProRes 422 HQ', encoder: 'prores_ks', fixedRate: true },
  prores_4444: { label: 'Apple ProRes 4444', encoder: 'prores_ks', fixedRate: true },
  dnxhr_lb: { label: 'DNxHR LB (8-bit)', encoder: 'dnxhd', fixedRate: true },
  dnxhr_sq: { label: 'DNxHR SQ (8-bit)', encoder: 'dnxhd', fixedRate: true },
  dnxhr_hq: { label: 'DNxHR HQ (8-bit)', encoder: 'dnxhd', fixedRate: true },
  dnxhr_hqx: { label: 'DNxHR HQX (10-bit)', encoder: 'dnxhd', fixedRate: true },
  dnxhr_444: { label: 'DNxHR 444 (10-bit)', encoder: 'dnxhd', fixedRate: true },
  qtrle: { label: 'Animation', encoder: 'qtrle', fixedRate: true },
  png: { label: 'PNG', encoder: 'png', fixedRate: true },
  mjpeg: { label: 'Motion JPEG', encoder: 'mjpeg' },
  xvid: { label: 'Xvid (MPEG-4)', encoder: 'libxvid' },
  raw: { label: 'Uncompressed RGB', encoder: 'rawvideo', fixedRate: true },
  wmv2: { label: 'Windows Media Video 8', encoder: 'wmv2' },
  j2k: { label: 'JPEG 2000', encoder: 'libopenjpeg' },
  gif: { label: 'GIF', encoder: 'gif', fixedRate: true },
  img_png: { label: 'PNG', encoder: 'png', fixedRate: true },
  img_jpeg: { label: 'JPEG', encoder: 'mjpeg' },
  img_tiff: { label: 'TIFF', encoder: 'tiff', fixedRate: true },
  img_dpx: { label: 'DPX', encoder: 'dpx', fixedRate: true },
  img_exr: { label: 'OpenEXR', encoder: 'exr', fixedRate: true },
  img_targa: { label: 'Targa', encoder: 'targa', fixedRate: true },
  img_bmp: { label: 'BMP', encoder: 'bmp', fixedRate: true },
  img_gif: { label: 'GIF', encoder: 'gif', fixedRate: true },
};

export const AUDIO_CODECS: Record<AudioCodecId, { label: string; encoder: string; pcm?: boolean }> = {
  aac: { label: 'AAC', encoder: 'aac' },
  mp3: { label: 'MP3', encoder: 'libmp3lame' },
  mp2: { label: 'MPEG-1 Layer II', encoder: 'mp2' },
  ac3: { label: 'Dolby Digital (AC-3)', encoder: 'ac3' },
  wma: { label: 'Windows Media Audio', encoder: 'wmav2' },
  pcm16: { label: 'PCM 16-bit', encoder: 'pcm_s16le', pcm: true },
  pcm24: { label: 'PCM 24-bit', encoder: 'pcm_s24le', pcm: true },
  pcm16be: { label: 'PCM 16-bit', encoder: 'pcm_s16be', pcm: true },
  pcm24be: { label: 'PCM 24-bit', encoder: 'pcm_s24be', pcm: true },
};

/** Hardware encoders for H.264 / HEVC (only those that work on this PC are offered). */
export type HwEncoder = 'software' | 'nvidia' | 'intel' | 'amd';
export const HW_NAMES: Record<Exclude<HwEncoder, 'software'>, { label: string; h264: string; hevc: string }> = {
  nvidia: { label: 'NVIDIA (NVENC)', h264: 'h264_nvenc', hevc: 'hevc_nvenc' },
  intel: { label: 'Intel (Quick Sync)', h264: 'h264_qsv', hevc: 'hevc_qsv' },
  amd: { label: 'AMD (AMF)', h264: 'h264_amf', hevc: 'hevc_amf' },
};

export function formatDef(id: FormatId): FormatDef {
  return FORMATS.find((f) => f.id === id) ?? FORMATS.find((f) => f.id === 'h264')!;
}

/** The FFmpeg encoder for a codec, with hardware encoding when chosen. */
export function videoEncoder(codec: VideoCodecId, hw: HwEncoder): string {
  if (hw !== 'software' && (codec === 'h264' || codec === 'hevc')) return HW_NAMES[hw][codec];
  return VIDEO_CODECS[codec].encoder;
}
