// Live conversion for the built-in playback: formats the window cannot play
// (MKV, AVI, MTS, MXF, WMV, MPG…) are converted by the user's FFmpeg while they play, from `start` seconds,
// into a stream the window can play (fragmented MP4: H.264 up to 1080p + FLAC sound). Nothing is written to disk.
// FFmpeg only converts as fast as the player reads, and stops when the player lets go of the stream.
import { spawn } from 'node:child_process';

const AHEAD_BYTES = 4 * 1024 * 1024;

/**
 * Which sound the stream carries: `count` audio tracks in the file, and `track`
 * 'all' (every track mixed together at its own level, as it sounded when recorded) or one track (0-based). A file with
 * one track (or none known) plays its first track, as before.
 */
export interface LiveAudio { count: number; track: number | 'all' }

export function liveArgs(file: string, start: number, audioOnly: boolean, audio: LiveAudio = { count: 1, track: 'all' }): string[] {
  const mix = audio.track === 'all' && audio.count >= 2;
  const one = typeof audio.track === 'number' && audio.track > 0 && audio.track < audio.count ? audio.track : 0;
  // Every track as stereo float, then added together (normalize=0: each keeps its own level, nothing is turned down).
  const mixGraph = mix
    ? `${Array.from({ length: audio.count }, (_, i) => `[0:a:${i}]aformat=sample_fmts=fltp:channel_layouts=stereo[a${i}]`).join(';')};`
      + `${Array.from({ length: audio.count }, (_, i) => `[a${i}]`).join('')}amix=inputs=${audio.count}:duration=longest:normalize=0[aout]`
    : '';
  const sound = mix ? ['-filter_complex', mixGraph, '-map', '[aout]'] : ['-map', `0:a:${one}${audioOnly ? '' : '?'}`];
  return ['-hide_banner', '-v', 'error', '-nostdin', '-ss', String(Math.max(0, start)), '-i', file,
    ...(audioOnly
      ? [...sound, '-vn']
      : ['-map', '0:v:0', ...sound, '-vf', "scale='min(1920,iw)':-2:flags=bilinear,format=yuv420p",
        '-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'zerolatency', '-crf', '21', '-g', '30']),
    // FLAC, not AAC: the app's patent-free playback file plays it without the Playback pack.
    '-c:a', 'flac', '-strict', '-2', '-sample_fmt', 's16', '-ac', '2',
    '-f', 'mp4', '-movflags', 'frag_keyframe+empty_moov+default_base_moof', 'pipe:1'];
}

export function ffmpegLiveStream(ffmpegPath: string, file: string, start: number, audioOnly: boolean, audio?: LiveAudio): ReadableStream<Uint8Array> {
  const p = spawn(ffmpegPath, liveArgs(file, start, audioOnly, audio), { windowsHide: true });
  p.stderr.resume();
  let closed = false;
  return new ReadableStream<Uint8Array>({
    start(ctrl) {
      p.stdout.on('data', (c: Buffer) => {
        if (closed) return;
        ctrl.enqueue(new Uint8Array(c.buffer, c.byteOffset, c.byteLength));
        // Keep only a few megabytes ready: FFmpeg waits until the player has read them.
        if ((ctrl.desiredSize ?? 1) <= 0) p.stdout.pause();
      });
      p.stdout.on('end', () => { if (!closed) { closed = true; ctrl.close(); } });
      p.on('error', (e) => { if (!closed) { closed = true; ctrl.error(e); } });
    },
    pull() { p.stdout.resume(); },
    cancel() { closed = true; p.kill(); },
  }, { highWaterMark: AHEAD_BYTES, size: (c) => c.byteLength });
}
