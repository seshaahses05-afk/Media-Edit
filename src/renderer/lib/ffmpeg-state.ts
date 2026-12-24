// Whether the user's FFmpeg was found. Screens listen to show or hide FFmpeg features.
import type { FfmpegStatus } from '../../shared/types.js';
import { api } from '../api.js';

let status: FfmpegStatus = { found: false };
const listeners = new Set<(s: FfmpegStatus) => void>();

export function ffmpeg(): FfmpegStatus {
  return status;
}

export function onFfmpegChange(fn: (s: FfmpegStatus) => void): void {
  listeners.add(fn);
}

export async function refreshFfmpeg(how: 'status' | 'recheck' | 'locate' = 'status'): Promise<FfmpegStatus> {
  status = how === 'locate' ? await api.ffmpegLocate() : how === 'recheck' ? await api.ffmpegRecheck() : await api.ffmpegStatus();
  for (const fn of listeners) fn(status);
  return status;
}
