// Crash-safe small files in the app's data folder. Settings, In / Out
// marks and culling marks were written in place: a crash or power cut mid-write left a broken file, which then read as
// empty and was overwritten by the next save — linked projects, shortcuts, clips gone. Now each save goes to a new
// file first and replaces the old one only when complete, the last good copy is kept as name.bak, and a file that
// cannot be read is set aside as name.damaged-<time> (never overwritten) with the .bak used in its place.
import { copyFileSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';

let n = 0;

/** Writes `text` to `path` safely: a new file first, then swapped in; the previous good one kept as `path.bak`. */
export function writeSafe(path: string, text: string): void {
  const tmp = `${path}.tmp-${process.pid}-${++n}`;
  writeFileSync(tmp, text);
  try {
    if (existsSync(path) && readable(path)) copyFileSync(path, `${path}.bak`);
    renameSync(tmp, path);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

function readable(path: string): boolean {
  try { JSON.parse(readFileSync(path, 'utf8')); return true; } catch { return false; }
}

export type ReadProblem = 'restored' | 'damaged' | null;

/**
 * Reads a JSON file; `ok` says whether the value has the right shape. A file that is there but cannot be read (or has
 * the wrong shape) is set aside, and its `.bak` used (and put back in its place) when that one is good. `problem`:
 * 'restored' (the .bak was used), 'damaged' (nothing good: `fallback`), or null.
 */
export function readSafe<T>(path: string, ok: (v: unknown) => v is T, fallback: T): { value: T; problem: ReadProblem; setAside?: string } {
  const read = (p: string): T | undefined => {
    try { const v = JSON.parse(readFileSync(p, 'utf8')) as unknown; return ok(v) ? v : undefined; } catch { return undefined; }
  };
  if (!existsSync(path)) {
    const b = existsSync(`${path}.bak`) ? read(`${path}.bak`) : undefined;
    return { value: b ?? fallback, problem: null };
  }
  const v = read(path);
  if (v !== undefined) return { value: v, problem: null };
  // Damaged: kept aside (never overwritten), the last good copy used.
  const aside = `${path}.damaged-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  try { renameSync(path, aside); } catch { /* still in use: it is read again next time */ }
  const b = existsSync(`${path}.bak`) ? read(`${path}.bak`) : undefined;
  if (b !== undefined) {
    try { writeSafe(path, readFileSync(`${path}.bak`, 'utf8')); } catch { /* used from memory this time */ }
    return { value: b, problem: 'restored', setAside: aside };
  }
  return { value: fallback, problem: 'damaged', setAside: aside };
}

/** A plain object (not null, not a list). */
export const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
