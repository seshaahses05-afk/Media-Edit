// Reads any file's sound with the user's FFmpeg (separate program) and analyses it for the Audio tool:
// spectrogram and fine waveform peaks for each channel (mono, or left + right). Streams, so files of
// any length work; reports progress; can be stopped.
import { spawn } from 'node:child_process';
import { AudioAnalyser, type AudioAnalysis } from '../../core/audio/analysis.js';

const RATE = 44100;

export function ffmpegAudioAnalysis(ffmpegPath: string, file: string, expectedSeconds: number, channels: 1 | 2,
  onProgress: (fraction: number) => void, signal?: AbortSignal): Promise<AudioAnalysis | null> {
  return new Promise((resolve) => {
    const seconds = expectedSeconds > 0 ? expectedSeconds : 600;
    const analyser = new AudioAnalyser(RATE, channels, seconds);
    const frameBytes = 2 * channels;
    const total = seconds * RATE;
    let carry: Buffer | null = null;
    let frames = 0;
    let lastReport = 0;
    const p = spawn(ffmpegPath, ['-hide_banner', '-v', 'error', '-nostdin', '-i', file, '-vn', '-ac', String(channels), '-ar', String(RATE),
      '-f', 's16le', '-acodec', 'pcm_s16le', 'pipe:1'], { windowsHide: true });
    const stop = () => p.kill();
    signal?.addEventListener('abort', stop, { once: true });
    p.stdout.on('data', (chunk: Buffer) => {
      const buf: Buffer = carry ? Buffer.concat([carry, chunk]) : chunk;
      const usable = buf.length - (buf.length % frameBytes);
      const ints = new Int16Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + usable));
      const floats = new Float32Array(ints.length);
      for (let i = 0; i < ints.length; i++) floats[i] = ints[i] / 32768;
      analyser.push(floats);
      carry = usable < buf.length ? buf.subarray(usable) : null;
      frames += ints.length / channels;
      if (frames - lastReport > RATE * 5) { lastReport = frames; onProgress(Math.min(0.99, frames / total)); }
    });
    p.on('error', () => { signal?.removeEventListener('abort', stop); resolve(null); });
    p.on('close', (code) => {
      signal?.removeEventListener('abort', stop);
      if (signal?.aborted || (code !== 0 && frames === 0)) { resolve(null); return; }
      onProgress(1);
      resolve(frames > 0 ? analyser.finish() : null);
    });
  });
}
