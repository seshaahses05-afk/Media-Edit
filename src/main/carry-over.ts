// The app keeps its data in a folder named after it (Windows: AppData\Roaming\<name>). When the name
// changes, the data is still in the old folder: on the first start under the new name it is copied over, so settings,
// culling and marks stay. The old folder is left as
// it was (copy, never move); the window's own caches are not copied, they are rebuilt.
import { app } from 'electron';
import { cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';

const OLD_NAMES = ['Visai Media'];
/** The window's own caches, and the lock files an open old copy holds. */
const REBUILT = new Set(['Cache', 'Code Cache', 'GPUCache', 'GPUPersistentCache', 'GrShaderCache', 'ShaderCache', 'DawnGraphiteCache', 'DawnWebGPUCache',
  'blob_storage', 'Network', 'Session Storage', 'Shared Dictionary', 'shared_proto_db', 'lockfile', 'LOCK']);

/** Copies `old` into `now`, each item on its own: one file in use does not keep the others from coming over. */
export function copyData(old: string, now: string): void {
  mkdirSync(now, { recursive: true });
  // settings.json last: while it is missing, the next start tries again.
  const items = readdirSync(old).filter((n) => !REBUILT.has(n)).sort((a, b) => Number(a === 'settings.json') - Number(b === 'settings.json'));
  for (const n of items) {
    try {
      cpSync(join(old, n), join(now, n), { recursive: true, force: false, filter: (src) => !REBUILT.has(basename(src)) });
    } catch { /* this one starts fresh */ }
  }
}

export function carryOverData(): void {
  const now = app.getPath('userData');
  if (existsSync(join(now, 'settings.json'))) return;
  for (const name of OLD_NAMES) {
    const old = join(app.getPath('appData'), name);
    if (old === now || !existsSync(join(old, 'settings.json'))) continue;
    try { copyData(old, now); } catch { /* the app starts with fresh settings rather than not at all */ }
    return;
  }
}
