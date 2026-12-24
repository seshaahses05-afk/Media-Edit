// Background checks: how background FFmpeg work (the problem / shake check) shares the
// PC with the person using the app. Balanced (default): full speed, stepping back to below-normal priority only while
// someone scrolls, drags or plays, and back two seconds after. Fastest: never steps back. Gentle (very weak PCs): always
// below normal and, on 4 threads or fewer, 2 decoding threads. Exports and live playback are never touched.
import { constants, cpus, setPriority } from 'node:os';
import { loadSettings, saveSettings } from '../settings.js';

export type BackgroundMode = 'fastest' | 'balanced' | 'gentle';
const QUIET_MS = 2000;

let mode: BackgroundMode | null = null;
const running = new Set<number>();
let active = false;
let timer: ReturnType<typeof setTimeout> | null = null;

export function backgroundMode(): BackgroundMode {
  if (!mode) { const m = loadSettings().backgroundChecks; mode = m === 'fastest' || m === 'gentle' ? m : 'balanced'; }
  return mode;
}

export function setBackgroundMode(m: unknown): BackgroundMode {
  mode = m === 'fastest' || m === 'gentle' ? m : 'balanced';
  saveSettings({ backgroundChecks: mode });
  for (const pid of running) apply(pid);
  return mode;
}

function low(): boolean {
  const m = backgroundMode();
  return m === 'gentle' || (m === 'balanced' && active);
}

function apply(pid: number): void {
  try { setPriority(pid, low() ? constants.priority.PRIORITY_BELOW_NORMAL : constants.priority.PRIORITY_NORMAL); } catch { /* it has ended */ }
}

/** A background FFmpeg started: it follows the mode; call the returned function when it ends. */
export function trackBackground(pid: number | undefined): () => void {
  if (!pid) return () => undefined;
  running.add(pid);
  apply(pid);
  return () => { running.delete(pid); };
}

/** Extra FFmpeg options for background reading: Gentle on a weak PC decodes with 2 threads. */
export function backgroundThreads(): string[] {
  return backgroundMode() === 'gentle' && cpus().length <= 4 ? ['-threads', '2'] : [];
}

/** Someone is scrolling, dragging or playing (a window says so, at most twice a second). */
export function userActive(): void {
  if (backgroundMode() !== 'balanced') return;
  if (!active) { active = true; for (const pid of running) apply(pid); }
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { active = false; timer = null; for (const pid of running) apply(pid); }, QUIET_MS);
}
