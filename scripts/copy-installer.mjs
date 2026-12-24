// After the installer is built and the release check has passed: copies only the installer
// (Media Edit Setup <version>.exe) from release/ into "Media Edit out", the folder to share or copy to another PC
//. The build's working files stay in release/. The copy is checked byte for byte.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const name = `Media Edit Setup ${version}.exe`;
const from = join(root, 'release', name), outDir = join(root, 'Media Edit out'), to = join(outDir, name);
if (!existsSync(from)) { console.error(`copy-installer: ${name} not found in release/`); process.exit(1); }
mkdirSync(outDir, { recursive: true });
// Only older version-numbered installers are replaced ("Media Edit Setup 0.1.0.exe"); kept copies such as
// "Media Edit Setup 0.1.0 (before Split).exe" and anything else in the folder are not touched.
for (const n of readdirSync(outDir)) if (/^Media Edit Setup \d+(\.\d+)*\.exe$/.test(n) && n !== name) rmSync(join(outDir, n));
copyFileSync(from, to);
const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
if (sha(from) !== sha(to)) { rmSync(to, { force: true }); console.error('copy-installer: the copy differs; removed.'); process.exit(1); }
console.log(`copy-installer: ${name} is in "Media Edit out".`);
