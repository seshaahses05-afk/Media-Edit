// Remove silence by speech: reads a file's sound with the user's FFmpeg (separate program) as 16 kHz
// mono and finds where people speak with our own code (core/audio/speech.ts). Streams, so files of any length work,
// and works through the sound in small steps so the app stays responsive; can be stopped. Nothing is written.
import { spawn } from 'node:child_process';
import { SPEECH_SR, SpeechFinder, type SpeechTrack } from '../../core/audio/speech.js';

export interface SpeechScanResult { ok: boolean; cancelled: boolean; track: SpeechTrack | null; error?: string }

export function ffmpegSpeechScan(ffmpegPath: string, file: string, expectedSeconds: number,
  onProgress: (fraction: number) => void, signal: AbortSignal): Promise<SpeechScanResult> {
  return new Promise((resolve) => {
    const finder = new SpeechFinder();
    let rest: Buffer = Buffer.alloc(0), errText = '', lastReport = 0, frames = 0;
    const p = spawn(ffmpegPath, ['-hide_banner', '-v', 'error', '-nostdin', '-i', file, '-vn', '-sn', '-dn',
      '-ac', '1', '-ar', String(SPEECH_SR), '-f', 'f32le', 'pipe:1'], { windowsHide: true });
    const stop = () => p.kill();
    if (signal.aborted) stop(); else signal.addEventListener('abort', stop, { once: true });
    p.stdout.on('data', (chunk: Buffer) => {
      const buf = rest.length ? Buffer.concat([rest, chunk]) : chunk, usable = buf.length - (buf.length % 4);
      const samples = new Float32Array(usable / 4);
      for (let i = 0; i < samples.length; i++) samples[i] = buf.readFloatLE(i * 4);
      rest = buf.subarray(usable);
      finder.push(samples);
      frames += samples.length;
      const sec = frames / SPEECH_SR;
      if (expectedSeconds > 0 && sec - lastReport >= 2) { lastReport = sec; onProgress(Math.min(0.99, sec / expectedSeconds)); }
    });
    p.stderr.on('data', (chunk: Buffer) => { errText = (errText + chunk.toString('utf8')).slice(-2000); });
    p.on('error', (err) => { signal.removeEventListener('abort', stop); resolve({ ok: false, cancelled: false, track: null, error: err.message }); });
    p.on('close', (code) => {
      signal.removeEventListener('abort', stop);
      if (signal.aborted) { resolve({ ok: false, cancelled: true, track: null }); return; }
      if (!frames) {
        // No sound in the file (or none FFmpeg can read).
        resolve({ ok: code === 0, cancelled: false, track: null, error: code === 0 ? undefined : errText.trim().split('\n').pop() || 'FFmpeg could not read the sound.' });
        return;
      }
      onProgress(1);
      resolve({ ok: true, cancelled: false, track: finder.finish() });
    });
  });
}
