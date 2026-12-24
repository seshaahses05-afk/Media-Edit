// Snapping on / off in Video edit's timeline: when off, dragged clips and
// their ends do not catch on the playhead, In / Out and other clips' ends. Alt while dragging still turns it off for
// that drag. On by default, for this session.
let on = true;
const listeners = new Set<(on: boolean) => void>();

export const snapOn = (): boolean => on;

export function toggleSnap(): boolean {
  on = !on;
  for (const l of listeners) l(on);
  return on;
}

export function onSnap(cb: (on: boolean) => void): void {
  listeners.add(cb);
}
