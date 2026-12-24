// Hover sound in the media gallery: videos and sound files resting under the mouse
// play; the speaker button in the gallery's header turns their sound on or off (the picture plays either way).
// Muted every time the app starts: sound only after the speaker is clicked, for this run.
let on = false;
const listeners = new Set<() => void>();

export async function initHoverSound(): Promise<void> {
  on = false;
  for (const fn of listeners) fn();
}

export const hoverSound = () => on;

export function setHoverSound(next: boolean): void {
  if (next === on) return;
  on = next;
  for (const fn of listeners) fn();
}

export function onHoverSound(fn: () => void): void {
  listeners.add(fn);
}
