// The code that goes into the installer: a copy of dist
// in pack/dist with every comment taken out and the code made short and dense (esbuild's minify: local names
// shortened, spaces gone). Function and class names are kept so the app behaves exactly the same. dist itself is not
// changed (development and the tests use it as it is). Usage: node scripts/pack-dist.mjs
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const from = join(root, 'dist'), to = join(root, 'pack', 'dist');
if (!existsSync(from)) { console.error('pack-dist: build first (npm run build).'); process.exit(1); }
rmSync(join(root, 'pack'), { recursive: true, force: true });
cpSync(from, to, { recursive: true, filter: (p) => !p.endsWith('.map') });

let files = 0, before = 0, after = 0;
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) { walk(full); continue; }
    const ext = extname(name).toLowerCase();
    if (ext !== '.js' && ext !== '.mjs' && ext !== '.css') continue;
    const code = readFileSync(full, 'utf8');
    // The app's own code: no licence notes of others are in it (third-party code stays in node_modules, untouched).
    const out = transformSync(code, {
      loader: ext === '.css' ? 'css' : 'js', minify: true, keepNames: true, legalComments: 'none', charset: 'utf8',
      target: ext === '.css' ? 'chrome130' : 'es2022',
    }).code;
    writeFileSync(full, out);
    files++; before += code.length; after += out.length;
  }
}
walk(to);
console.log(`pack-dist: ${files} files made short (${(before / 1e6).toFixed(1)} MB → ${(after / 1e6).toFixed(1)} MB) in pack/dist`);
