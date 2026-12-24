// Audio tile waveforms: the user's FFmpeg (a separate program) reads a sound file as 8 kHz mono, only for
// drawing; our own code keeps about 200 peaks. The file is only read. A stuck run is stopped after a while.
import { spawn } from 'node:child_process';
import { PeakBuilder } from '../../core/audio/waveform-peaks.js';

const SAMPLE_RATE = 8000;
const TIME_LIMIT_MS = 10 * 60 * 1000;

/** Peaks 0–1, or null when FFmpeg could not read any sound. */
export function ffmpegPeaks(ffmpegPath: string, file: string): Promise<number[] | null> {
  return new Promise((resolve) => {
    const builder = new PeakBuilder(SAMPLE_RATE);
    let carry: Buffer | null = null;
    const args = ['-hide_banner', '-v', 'error', '-nostdin', '-i', file, '-vn', '-sn', '-dn', '-ac', '1', '-ar', String(SAMPLE_RATE),
      '-f', 's16le', '-acodec', 'pcm_s16le', 'pipe:1'];
    const p = spawn(ffmpegPath, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    const timer = setTimeout(() => p.kill(), TIME_LIMIT_MS);
    p.stdout.on('data', (chunk: Buffer) => {
      const buf: Buffer = carry ? Buffer.concat([carry, chunk]) : chunk;
      const usable = buf.length - (buf.length % 2);
      builder.push(new Int16Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + usable)));
      carry = usable < buf.length ? buf.subarray(usable) : null;
    });
    p.on('error', () => { clearTimeout(timer); resolve(null); });
    p.on('close', (code) => {
      clearTimeout(timer);
      const peaks = builder.finish();
      resolve(code === 0 && peaks.length ? peaks : null);
    });
  });
}
