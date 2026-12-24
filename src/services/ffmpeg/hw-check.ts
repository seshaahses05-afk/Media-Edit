// Hardware encoding: which graphics-card H.264 encoders really work on this PC. An FFmpeg build may
// list NVIDIA, Intel and AMD encoders that this PC's graphics cannot run, so each is tried on a tiny made-up
// picture once per FFmpeg (a fraction of a second). Nothing is written to disk.
import { execFile } from 'node:child_process';
import { HW_NAMES, type HwEncoder } from '../../core/encode/formats.js';

const cache = new Map<string, Promise<HwEncoder[]>>();

function works(ffmpeg: string, encoder: string): Promise<boolean> {
  const args = ['-hide_banner', '-v', 'error', '-nostdin', '-f', 'lavfi', '-i', 'color=c=black:s=256x144:d=0.2', '-c:v', encoder, '-f', 'null', '-'];
  return new Promise((resolve) => execFile(ffmpeg, args, { timeout: 15000, windowsHide: true }, (err) => resolve(!err)));
}

/** The hardware encoders that work here (tried once per FFmpeg path). */
export function workingHwEncoders(ffmpeg: string): Promise<HwEncoder[]> {
  let p = cache.get(ffmpeg);
  if (!p) {
    const all = Object.keys(HW_NAMES) as Array<Exclude<HwEncoder, 'software'>>;
    p = Promise.all(all.map((k) => works(ffmpeg, HW_NAMES[k].h264))).then((ok) => all.filter((_k, i) => ok[i]));
    cache.set(ffmpeg, p);
  }
  return p;
}
