// Copies the non-TypeScript UI files (HTML, CSS, pictures) next to the compiled renderer code.
import { cpSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'src', 'renderer');
const out = join(root, 'dist', 'web', 'renderer');
const STATIC = new Set(['.html', '.css', '.svg', '.jpg', '.png', '.webp', '.ico']);

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) { walk(full); continue; }
    if (!STATIC.has(extname(name))) continue;
    const target = join(out, full.slice(src.length));
    mkdirSync(dirname(target), { recursive: true });
    cpSync(full, target);
  }
}

walk(src);
