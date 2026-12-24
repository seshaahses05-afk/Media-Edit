// When a Video tool save must re-encode (VIDEO_TAB_SPEC §4, §6, §7). Pure; used by the window
// (to grey out Fast and show the reason) and by the app process (which re-checks every job).
import type { ExportRequest } from '../../shared/types.js';

/** Video codec of the source in FFmpeg's words: 'h264', 'hevc', or something else. */
export type SourceCodec = 'h264' | 'hevc' | 'other';

export function sourceCodec(code?: string): SourceCodec {
  const c = (code ?? '').toLowerCase();
  if (/^(avc[13]|h\.?264)$/.test(c)) return 'h264';
  if (/^(hvc1|hev1|hevc|h\.?265)$/.test(c)) return 'hevc';
  return 'other';
}

/** Why Fast (stream copy) cannot be used, or null when it can. */
export function exactReason(r: Pick<ExportRequest, 'kind' | 'fadeIn' | 'fadeOut' | 'volume' | 'mute' | 'format'> & Partial<Pick<ExportRequest, 'rotate' | 'sounds' | 'overlays' | 'hideMain' | 'seq' | 'reframe'>>,
  codec: SourceCodec, caps?: { displayRotation: boolean }): string | null {
  if (r.kind === 'reframe' || r.reframe) return 'Reframe always re-encodes, so Exact is used.';
  if (r.fadeIn > 0 || r.fadeOut > 0 || (!r.mute && Math.abs(r.volume - 1) > 1e-6)) {
    return 'Fade or volume change needs Exact, so it is selected for you.';
  }
  // The sequence: its picture is built from its clips.
  if (r.seq) return 'Video tracks need Exact, so it is selected for you.';
  if (r.sounds?.length) return 'Added sound needs Exact, so it is selected for you.';
  if (r.overlays?.length || r.hideMain) return 'Video tracks need Exact, so it is selected for you.';
  if ((r.format === 'h264' && codec !== 'h264') || (r.format === 'h265' && codec !== 'hevc')) {
    return 'Changing the video format needs Exact, so it is selected for you.';
  }
  // Fast joins copy each part without its turn (the turn applies to the joined video too).
  if (r.kind === 'join' && (r.rotate ?? 0) % 360 !== 0) return 'Turning a joined video needs Exact, so it is selected for you.';
  if ((r.rotate ?? 0) % 360 !== 0 && caps && !caps.displayRotation) {
    return 'Lossless rotation needs FFmpeg 7 or newer, so Exact is used (the picture itself is turned).';
  }
  return null;
}
