// What each export needs from the user's FFmpeg, and the reason shown when it is missing.
// Pure (no Node), so the window can grey options out; the app process checks every job again.
// Keep in step with the command lines in edit.ts.
import { AUDIO_CODECS, HW_NAMES, VIDEO_CODECS } from '../../core/encode/formats.js';
import type { ExportRequest, FfmpegCaps } from '../../shared/types.js';
import { convertNeeds } from './convert.js';
import { encodeNeeds } from './encode-needs.js';

/** Encoders worth knowing about. */
// Plus every encoder the Export page's formats use, software and graphics-card ones.
const ENCODE_ENCODERS = [...Object.values(VIDEO_CODECS).map((c) => c.encoder), ...Object.values(AUDIO_CODECS).map((c) => c.encoder),
  ...Object.values(HW_NAMES).flatMap((x) => [x.h264, x.hevc])];
export const CAP_ENCODERS = [...new Set(['libx264', 'libx265', 'aac', 'libmp3lame', ...ENCODE_ENCODERS])];

/** Filters worth knowing about: the Video tool's, plus the ones planned for culling checks and audio sync. */
export const CAP_FILTERS = [
  'crop', 'scale', 'pad', 'setsar', 'split', 'boxblur', 'overlay', 'transpose', 'hflip', 'vflip',
  'fade', 'afade', 'volume', 'concat', 'trim', 'atempo', 'lutrgb', 'drawbox', 'amix', 'adelay', 'apad', 'atrim', 'anullsrc',
  'colorchannelmixer', 'format', 'fps', 'palettegen', 'paletteuse', 'setfield', 'xfade', 'acrossfade', 'rotate', 'color', 'whisper', 'highpass', 'blackdetect', 'blurdetect', 'freezedetect', 'silencedetect', 'signalstats',
  // Remove silence in Split screen: the kept stretches joined.
  'select', 'setpts', 'asetnsamples', 'aselect', 'asetpts',
  // Clip speed without keeping the pitch.
  'asetrate', 'aresample',
  // Opacity pen lines and Reel rows under the main video: asked for, but missing from this list, so these
  // exports were always refused as "missing from your FFmpeg" (audit fix, 16 Nov 2026).
  'geq', 'alphaextract', 'alphamerge',
];

/** Friendly names for the setup dialog. */
export const CAP_LABELS: Record<string, string> = {
  libx264: 'H.264 encoder (libx264)', libx265: 'H.265 encoder (libx265)', aac: 'AAC audio encoder', libmp3lame: 'MP3 encoder (libmp3lame)',
  crop: 'Crop', scale: 'Resize', pad: 'Fit with bars', boxblur: 'Blur (Fit · blur)', overlay: 'Overlay', split: 'Split',
  transpose: 'Rotate 90°', hflip: 'Flip', vflip: 'Flip', setsar: 'Pixel shape', fade: 'Picture fade', afade: 'Sound fade', drawbox: 'Background fill', colorchannelmixer: 'See-through (opacity)', format: 'Pixel format',
  volume: 'Volume', concat: 'Join parts', trim: 'Cut picture', atempo: 'Sound speed', lutrgb: 'Contrast / brightness', amix: 'Mix sounds', adelay: 'Delay sound', apad: 'Pad sound', atrim: 'Cut sound', anullsrc: 'Silence', highpass: 'High pitch only (audio sync)',
  xfade: 'Transitions', acrossfade: 'Sound cross-fade', rotate: 'Turn (animations)', color: 'Colour background', whisper: 'Speech to text (Auto captions)',
  fps: 'Frame rate', palettegen: 'GIF colours', paletteuse: 'GIF colours', setfield: 'Field order',
  ...Object.fromEntries([...Object.values(VIDEO_CODECS), ...Object.values(AUDIO_CODECS)].map((c) => [c.encoder, `${c.label} encoder (${c.encoder})`])),
  ...Object.fromEntries(Object.values(HW_NAMES).flatMap((x) => [[x.h264, `${x.label} H.264 encoder`], [x.hevc, `${x.label} HEVC encoder`]])),
  blackdetect: 'Black frame check', blurdetect: 'Blur check', freezedetect: 'Frozen picture check',
  silencedetect: 'Silence check', signalstats: 'Brightness check',
  geq: 'Opacity line', alphaextract: 'See-through (rows under the video)', alphamerge: 'See-through (rows under the video)',
};

export interface ExportNeeds { encoders: string[]; filters: string[] }

/** Encoders and filters the command line for `r` will use. */
export function exportNeeds(r: Pick<ExportRequest, 'kind' | 'segments' | 'format' | 'fadeIn' | 'fadeOut' | 'volume' | 'mute' | 'rotate' | 'reframe' | 'sounds' | 'overlays' | 'hideMain' | 'seq' | 'cuts' | 'reel' | 'convert' | 'encode'>,
  exact: boolean, hevcSource: boolean, hasAudio = true, outExt = '', hasVideo = false): ExportNeeds {
  // Export page: what its choices need.
  if (r.kind === 'convert' && r.convert) return convertNeeds(r.convert, { hasVideo, ext: outExt }, hasAudio);
  if (r.kind === 'encode' && r.encode) return encodeNeeds(r.encode, hasAudio, hasVideo);
  // Audio tool "Save with fades": only the sound is re-encoded (WAV and FLAC encoders are always there); a video
  // with time cut out also has its picture cut and re-encoded.
  if (r.kind === 'audioFade') {
    const cutPicture = hasVideo && !!r.cuts?.length;
    return {
      encoders: [...(outExt === '.mp3' ? ['libmp3lame'] : ['.wav', '.flac'].includes(outExt) ? [] : ['aac']), ...(cutPicture ? ['libx264'] : [])],
      filters: [...(r.fadeIn > 0 || r.fadeOut > 0 ? ['afade'] : []), ...(cutPicture ? ['trim', 'concat'] : [])],
    };
  }
  if (!exact) return { encoders: [], filters: [] };
  const hevc = r.format === 'h265' || ((r.format === 'same' || r.format === 'mov') && hevcSource);
  const audio = hasAudio && !r.mute;
  const enc = [hevc ? 'libx265' : 'libx264', ...(audio ? ['aac'] : [])];
  const f = new Set<string>();
  const turn = ((r.rotate % 360) + 360) % 360;
  if (turn === 90 || turn === 270) f.add('transpose');
  if (turn === 180) { f.add('hflip'); f.add('vflip'); }
  if (r.fadeIn > 0 || r.fadeOut > 0) { f.add('fade'); if (audio) f.add('afade'); }
  if (audio && Math.abs(r.volume - 1) > 1e-6) f.add('volume');
  if (r.segments.length > 1) f.add('concat');
  if (r.sounds?.length) { ['amix', 'adelay', 'apad', 'atrim', 'anullsrc'].forEach((x) => f.add(x)); if (!enc.includes('aac')) enc.push('aac'); }
  // Clip speed: sounds sped up or slowed, keeping their pitch or not.
  if (r.sounds?.some((x) => x.speed)) f.add(r.sounds.some((x) => x.speed && x.keepPitch === false) ? 'asetrate' : 'atempo');
  if (r.sounds?.some((x) => x.speed && x.keepPitch !== false)) f.add('atempo');
  if (r.overlays?.length) ['scale', 'format', 'colorchannelmixer', 'overlay', 'fade'].forEach((x) => f.add(x));
  if (r.hideMain) f.add('drawbox');
  // The sequence: a colour canvas with every clip scaled, faded and laid on it (turned and blurred in Reframe).
  if (r.seq) {
    ['color', 'scale', 'setsar', 'format', 'overlay', 'fade', 'colorchannelmixer'].forEach((x) => f.add(x));
    if (r.seq.clips.some((c) => (c.frame && (c.frame.r || c.frame.motion.rot.length)) || c.r)) f.add('rotate');
    if (r.seq.fill === 'blur') ['split', 'crop', 'boxblur'].forEach((x) => f.add(x));
    if (r.seq.clips.some((c) => c.pts?.length)) f.add('geq');
  }
  if (r.reel) {
    if (r.segments.length > 1) f.add('concat');
    if (r.reel.clips?.some(Boolean)) { f.add('scale'); f.add('crop'); }
    if (r.reel.texts?.length) f.add('overlay');
    // Layers are scaled, turned and faded; with rows under the video its see-through is kept through the look.
    if (r.reel.texts?.some((t) => t.layer)) ['scale', 'rotate', 'colorchannelmixer', 'format'].forEach((x) => f.add(x));
    if (r.reel.texts?.some((t) => t.under)) ['alphaextract', 'alphamerge', 'colorchannelmixer', 'format'].forEach((x) => f.add(x));
    if (r.reel.music?.length) { ['amix', 'adelay', 'afade'].forEach((x) => f.add(x)); if (!enc.includes('aac')) enc.push('aac'); }
    if (r.reel.clips?.some((c) => c && (c.image || !c.hasAudio))) f.add('anullsrc');
    if (r.reel.trans?.some(Boolean)) { f.add('xfade'); if (audio) f.add('acrossfade'); }
    if (r.reel.anims?.some(Boolean)) ['color', 'overlay', 'scale', 'rotate', 'fade', 'format'].forEach((x) => f.add(x));
    if (audio && r.reel.speeds.some((s) => Math.abs(s - 1) > 1e-9)) f.add('atempo');
    if (r.reel.look.preset !== 'none' || r.reel.look.contrast || r.reel.look.brightness || r.reel.look.saturation) { f.add('colorchannelmixer'); f.add('lutrgb'); f.add('format'); }
  }
  const rf = r.reframe;
  if (rf) {
    ['scale', 'setsar', 'split', 'overlay'].forEach((x) => f.add(x));
    if (rf.fill === 'blur') { f.add('crop'); f.add('boxblur'); } else f.add('drawbox');
  }
  return { encoders: enc, filters: [...f] };
}

/** Why the user's FFmpeg cannot make this, or null. Unknown abilities never block. */
export function unsupportedReason(needs: ExportNeeds, caps?: FfmpegCaps): string | null {
  if (!caps?.listsRead) return null;
  const missingEnc = needs.encoders.filter((e) => !caps.encoders.includes(e));
  if (missingEnc.includes('libx265')) return 'Your FFmpeg has no H.265 encoder (libx265). Choose MP4 · H.264, or install a full FFmpeg build (Help › FFmpeg Setup).';
  if (missingEnc.includes('libx264')) return 'Your FFmpeg has no H.264 encoder (libx264). Choose another format, or install a full FFmpeg build (Help › FFmpeg Setup).';
  if (missingEnc.includes('aac')) return 'Your FFmpeg has no AAC audio encoder. Mute the sound, or install a full FFmpeg build (Help › FFmpeg Setup).';
  if (missingEnc.length) return `Your FFmpeg has no ${missingEnc.map((x) => CAP_LABELS[x] ?? x).join(', ')}. Install a full FFmpeg build (Help › FFmpeg Setup).`;
  const missingF = needs.filters.filter((x) => !caps.filters.includes(x));
  if (missingF.length) return `Your FFmpeg is missing ${missingF.map((x) => CAP_LABELS[x] ?? x).join(', ')}. Install a full FFmpeg build (Help › FFmpeg Setup).`;
  return null;
}

/** Can the user's FFmpeg make files in this format at all? (for greying out the Format list) */
export function formatReason(format: ExportRequest['format'], caps?: FfmpegCaps): string | null {
  if (!caps?.listsRead) return null;
  if (format === 'h265' && !caps.encoders.includes('libx265')) return 'needs libx265';
  if (format === 'h264' && !caps.encoders.includes('libx264')) return 'needs libx264';
  return null;
}
