// Runs the user's FFmpeg as a separate program for one step of an export, reporting progress
// (from `-progress pipe:1`) and stopping it when asked.
import { spawn } from 'node:child_process';
import { constants, setPriority } from 'node:os';

export interface RunResult {
  ok: boolean;
  cancelled: boolean;
  /** Last lines FFmpeg wrote about a problem. */
  error?: string;
}

/** `low`: below normal priority (Light mode), so a weak PC stays usable while it runs. */
export function runFfmpeg(ffmpegPath: string, args: string[], seconds: number, onProgress: (fraction: number) => void, signal: AbortSignal, low = false): Promise<RunResult> {
  return new Promise((resolve) => {
    if (signal.aborted) { resolve({ ok: false, cancelled: true }); return; }
    const p = spawn(ffmpegPath, args, { windowsHide: true });
    if (low) { try { if (p.pid) setPriority(p.pid, constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* not allowed: normal priority */ } }
    let errText = '';
    let carry = '';
    const stop = () => { p.kill(); };
    signal.addEventListener('abort', stop, { once: true });
    p.stdout.on('data', (chunk: Buffer) => {
      const lines = (carry + chunk.toString('utf8')).split(/\r?\n/);
      carry = lines.pop() ?? '';
      for (const line of lines) {
        const m = /^out_time_(?:us|ms)=(\d+)/.exec(line);
        if (m && seconds > 0) onProgress(Math.min(1, Number(m[1]) / 1e6 / seconds));
      }
    });
    p.stderr.on('data', (chunk: Buffer) => { errText = (errText + chunk.toString('utf8')).slice(-4000); });
    p.on('error', (err) => { signal.removeEventListener('abort', stop); resolve({ ok: false, cancelled: false, error: err.message }); });
    p.on('close', (code) => {
      signal.removeEventListener('abort', stop);
      if (signal.aborted) resolve({ ok: false, cancelled: true });
      else if (code === 0) { onProgress(1); resolve({ ok: true, cancelled: false }); }
      else resolve({ ok: false, cancelled: false, error: errText.trim().split(/\r?\n/).slice(-3).join(' · ') || `FFmpeg stopped (code ${code})` });
    });
  });
}
