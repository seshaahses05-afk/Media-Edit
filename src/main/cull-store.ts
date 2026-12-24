// Culling marks and check results: one small file per video in the app's own data
// folder (`culling/`). Nothing is written next to the footage. All files are read once, at first use.
import { app } from 'electron';
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { writeSafe } from './safe-json.js';
import { join } from 'node:path';
import type { CullInfo, CullIssue, CullPart } from '../shared/types.js';

const MAX_BYTES = 2_000_000;
const KINDS = new Set(['black', 'dark', 'bright', 'blur', 'shaky', 'frozen']);

const keyOf = (path: string) => (process.platform === 'win32' ? path.toLowerCase() : path);
const dir = () => join(app.getPath('userData'), 'culling');
const fileFor = (path: string) => join(dir(), createHash('sha1').update(keyOf(path)).digest('hex') + '.json');

const num = (n: unknown) => typeof n === 'number' && Number.isFinite(n);

/** Keeps only well-formed values (the files, and anything sent by a window). */
export function cleanCull(raw: unknown): CullInfo {
  const r = (raw ?? {}) as Partial<CullInfo>;
  const parts: CullPart[] = Array.isArray(r.parts)
    ? r.parts.filter((p) => num(p?.from) && num(p?.to) && p.to > p.from && (p.state === 'keep' || p.state === 'reject')).slice(0, 2000)
      .map((p) => ({ from: p.from, to: p.to, state: p.state }))
    : [];
  const info: CullInfo = { state: r.state === 'keep' || r.state === 'reject' ? r.state : null, parts };
  const s = r.scan;
  if (s && Array.isArray(s.issues) && num(s.duration)) {
    const issues: CullIssue[] = s.issues.filter((i) => KINDS.has(i?.kind) && num(i.from) && num(i.to)).slice(0, 5000)
      .map((i) => ({ kind: i.kind, from: i.from, to: i.to }));
    info.scan = { issues, duration: s.duration, checked: num(s.checked) ? s.checked : 0, size: num(s.size) ? s.size : 0, modified: num(s.modified) ? s.modified : 0 };
    // The shake curve: whole numbers, −1 or more; up to about 2¾ hours of video.
    if (Array.isArray(s.shake) && s.shake.length <= 20000 && s.shake.every((v) => Number.isInteger(v) && v >= -1)) info.scan.shake = s.shake.slice();
    if (s.shakeBy === 'vidstab') info.scan.shakeBy = 'vidstab';
  }
  return info;
}

export class CullStore {
  private map: Map<string, { path: string; info: CullInfo }> | null = null;

  private all(): Map<string, { path: string; info: CullInfo }> {
    if (this.map) return this.map;
    this.map = new Map();
    let names: string[] = [];
    try { names = readdirSync(dir()).filter((n) => n.endsWith('.json')); } catch { /* none yet */ }
    for (const n of names) {
      try {
        const data = JSON.parse(readFileSync(join(dir(), n), 'utf8')) as { path?: unknown; info?: unknown };
        if (typeof data.path === 'string') this.map.set(keyOf(data.path), { path: data.path, info: cleanCull(data.info) });
      } catch { /* skip a damaged file */ }
    }
    return this.map;
  }

  /** Every video with marks or check results: path → info. */
  snapshot(): Record<string, CullInfo> {
    const out: Record<string, CullInfo> = {};
    for (const { path, info } of this.all().values()) out[path] = info;
    return out;
  }

  get(path: string): CullInfo | undefined {
    return this.all().get(keyOf(path))?.info;
  }

  /** Saves (or, when empty, removes) the info for one video. */
  set(path: string, info: CullInfo): void {
    const empty = !info.state && !info.parts.length && !info.scan;
    const map = this.all();
    if (empty) { map.delete(keyOf(path)); rmSync(fileFor(path), { force: true }); return; }
    map.set(keyOf(path), { path, info });
    const text = JSON.stringify({ path, saved: Date.now(), info });
    if (text.length > MAX_BYTES) return;
    mkdirSync(dir(), { recursive: true });
    // A new file first, swapped in when complete.
    writeSafe(fileFor(path), text);
  }
}
