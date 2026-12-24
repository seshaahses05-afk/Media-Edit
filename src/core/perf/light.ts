// Light mode: on a weak PC the app works lighter behind the scenes — smaller
// pictures while editing, a faster export setting, one heavy job at a time — and removes no feature. It turns on by
// itself with 4 GB of memory or less, or 4 processor threads or fewer; the user's own choice always wins. Pure.

/** A "4 GB" PC reports a little under 4 GB (some is kept by the hardware), so the line is a bit above it. */
export const WEAK_RAM = 4.5 * 1024 ** 3;
export const WEAK_THREADS = 4;

export type LightChoice = 'auto' | 'on' | 'off';

export interface PerfInfo {
  /** Light mode is on now. */
  light: boolean;
  choice: LightChoice;
  /** The PC counts as weak (what Auto follows). */
  weak: boolean;
  ramGB: number;
  threads: number;
}

/**
 * Is a Whisper model file too big for this PC's memory? While it listens it needs about 1.8 × its file size
 * (Small: about 850 MB), beside Windows and the app; more than about a third of the memory slows the PC to a stop.
 */
export const modelTooBig = (modelBytes: number, ramBytes: number): boolean => modelBytes * 1.8 > ramBytes * 0.35;

export const isWeakPc = (ramBytes: number, threads: number): boolean => ramBytes <= WEAK_RAM || threads <= WEAK_THREADS;

/** What the app does on this PC: the saved choice (none = Auto) and the PC's memory and processor threads. */
export function perfInfo(saved: unknown, ramBytes: number, threads: number): PerfInfo {
  const choice: LightChoice = saved === 'on' || saved === 'off' ? saved : 'auto';
  const weak = isWeakPc(ramBytes, threads);
  return { light: choice === 'on' || (choice === 'auto' && weak), choice, weak, ramGB: Math.round((ramBytes / 1024 ** 3) * 10) / 10, threads };
}
