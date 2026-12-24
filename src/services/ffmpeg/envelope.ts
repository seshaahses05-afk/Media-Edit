// Uses the user's FFmpeg (as a separate program) to read any file's sound as a
// loudness envelope. Works for every format and for files of any length.
import { spawn } from 'node:child_process';
import { EnvelopeBuilder } from '../../core/sync/envelope.js';
import type { Envelope } from '../../shared/types.js';

const SAMPLE_RATE = 8000;

export function ffmpegEnvelope(ffmpegPath: string, file: string, rate: number, highpassHz?: number): Promise<Envelope | null> {
  return new Promise((resolve) => {
    const builder = new EnvelopeBuilder(SAMPLE_RATE, rate);
    let carry: Buffer | null = null;
    const filter = highpassHz && Number.isFinite(highpassHz) ? ['-af', `highpass=f=${Math.round(highpassHz)}`] : [];
    const args = ['-hide_banner', '-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', String(SAMPLE_RATE), ...filter,
      '-f', 's16le', '-acodec', 'pcm_s16le', 'pipe:1'];
    const p = spawn(ffmpegPath, args, { windowsHide: true });
    p.stdout.on('data', (chunk: Buffer) => {
      const buf: Buffer = carry ? Buffer.concat([carry, chunk]) : chunk;
      const usable = buf.length - (buf.length % 2);
      const samples = new Int16Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + usable));
      builder.push(samples);
      carry = usable < buf.length ? buf.subarray(usable) : null;
    });
    p.on('error', () => resolve(null));
    p.on('close', (code) => {
      const values = builder.finish();
      resolve(code === 0 || values.length > 0 ? { rate, values } : null);
    });
  });
}
