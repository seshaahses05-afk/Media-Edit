// What an export output needs from the user's FFmpeg: its encoders and filters, checked before it is
// queued. Pure (also used by the Export page in the window).
import { AUDIO_CODECS, formatDef, videoEncoder } from '../../core/encode/formats.js';
import type { EncodeSettings } from '../../core/encode/settings.js';

/** Encoders this output needs from the user's FFmpeg. */
export function encodeNeeds(s: EncodeSettings, hasAudio: boolean, hasVideo: boolean): { encoders: string[]; filters: string[] } {
  const f = formatDef(s.format), enc: string[] = [], filters: string[] = [];
  if (f.kind !== 'audio' && s.exportVideo && hasVideo) {
    enc.push(videoEncoder(s.video.codec, s.video.hw));
    if (s.video.width || s.video.height) filters.push('scale');
    if (s.video.width && s.video.height && s.video.codec !== 'gif') filters.push('pad');
    if (s.video.fps) filters.push('fps');
    if (s.video.codec === 'gif') filters.push('palettegen', 'paletteuse', 'split');
  }
  if (f.audio.length && s.exportAudio && hasAudio && f.kind !== 'sequence') enc.push(AUDIO_CODECS[s.audio.codec].encoder);
  return { encoders: enc, filters };
}
