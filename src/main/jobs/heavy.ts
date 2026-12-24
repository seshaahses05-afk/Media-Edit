// One heavy job at a time: exports and Auto captions say when they run, and in
// Light mode the background work (the culling check, editing copies) waits until they are done.
type Listener = (busy: boolean) => void;

let running = 0;
const listeners = new Set<Listener>();

export function onHeavyChange(fn: Listener): void {
  listeners.add(fn);
}

/** A heavy job starts; call the returned function (once) when it ends, however it ends. */
export function heavyStart(): () => void {
  running++;
  if (running === 1) for (const fn of listeners) fn(true);
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    running--;
    if (running === 0) for (const fn of listeners) fn(false);
  };
}
