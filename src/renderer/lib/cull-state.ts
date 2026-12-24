// Culling marks and check results as the windows see them. The app process keeps
// and saves them; the window gets each change.
import { cullStatus, EMPTY_CULL } from '../../core/cull/parts.js';
import type { CullInfo, CullScanStatus, CullState } from '../../shared/types.js';
import { api } from '../api.js';

const key = (p: string) => p.toLowerCase();
const map = new Map<string, CullInfo>();
const listeners = new Set<(path: string | null) => void>();
let scan: CullScanStatus = { current: null, fraction: 0, waiting: [] };
let started: Promise<void> | null = null;

function emit(path: string | null): void {
  for (const fn of listeners) fn(path);
}

export function initCull(): Promise<void> {
  started ??= (async () => {
    api.onCullChanged((path, info) => { map.set(key(path), info); emit(path); });
    api.onCullStatus((s) => { scan = s; emit(null); });
    const [all, st] = await Promise.all([api.cullSnapshot(), api.cullStatus()]);
    for (const [p, info] of Object.entries(all)) map.set(key(p), info);
    scan = st;
    emit(null);
  })();
  return started;
}

/** Called with the changed path, or null for the check status / everything. */
export function onCullChange(fn: (path: string | null) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function cullFor(path: string): CullInfo {
  return map.get(key(path)) ?? EMPTY_CULL;
}

export function cullOf(path: string): CullState | null {
  return cullStatus(map.get(key(path)));
}

export function cullScan(): CullScanStatus {
  return scan;
}

/** True while `path` is being checked or waits to be. */
export function isChecking(path: string): boolean {
  const k = key(path);
  return (!!scan.current && key(scan.current) === k) || scan.waiting.some((w) => key(w) === k);
}

/** Saves new marks for one video (shown at once; the app process confirms to every window). */
export function saveCull(path: string, next: { state: CullState | null; parts: CullInfo['parts'] }): void {
  const info: CullInfo = { ...cullFor(path), state: next.state, parts: next.parts };
  map.set(key(path), info);
  emit(path);
  void api.cullSave(path, info);
}

/** Marks the whole clip; the same mark again clears it. */
export function markClip(paths: string[], state: CullState | null): void {
  for (const p of paths) saveCull(p, { state, parts: cullFor(p).parts });
}
