// Full metadata (right panel) and quick camera values (Details columns), each read once per file.
import type { FullMetadata, QuickCamera } from '../../shared/types.js';
import { api } from '../api.js';

const PARALLEL = 4;

const full = new Map<string, Promise<FullMetadata | null>>();
const quick = new Map<string, QuickCamera | null>();
const waiting = new Map<string, Array<(q: QuickCamera | null) => void>>();
const queue: string[] = [];
let running = 0;

export function getMetadata(path: string): Promise<FullMetadata | null> {
  let p = full.get(path);
  if (!p) {
    p = api.metadata(path).catch(() => null);
    full.set(path, p);
    // The full read also gives the quick values.
    void p.then((m) => { if (m && !quick.has(path)) quick.set(path, m.quick); });
  }
  return p;
}

export function cachedQuick(path: string): QuickCamera | null | undefined {
  return quick.get(path);
}

/** Asks for a file's quick camera values (several at a time, in the background). */
export function requestQuick(path: string, cb: (q: QuickCamera | null) => void): void {
  if (quick.has(path)) { cb(quick.get(path) ?? null); return; }
  const list = waiting.get(path);
  if (list) { list.push(cb); return; }
  waiting.set(path, [cb]);
  queue.push(path);
  pump();
}

function pump(): void {
  while (running < PARALLEL && queue.length) {
    const path = queue.shift()!;
    running++;
    api.cameraQuick(path).catch(() => null).then((q) => {
      quick.set(path, q);
      for (const cb of waiting.get(path) ?? []) cb(q);
      waiting.delete(path);
    }).finally(() => { running--; pump(); });
  }
}

const resolved = new Map<string, FullMetadata | null>();

/** Full metadata if already read (for drawing without waiting). */
export function cachedFull(path: string): FullMetadata | null | undefined {
  return resolved.get(path);
}

/** Reads full metadata, then calls back (immediately if already read). */
export function loadFull(path: string, cb: (m: FullMetadata | null) => void): void {
  if (resolved.has(path)) { cb(resolved.get(path) ?? null); return; }
  void getMetadata(path).then((m) => { resolved.set(path, m); cb(m); });
}
