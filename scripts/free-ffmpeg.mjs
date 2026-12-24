// Build step for the Windows installer: gets Electron's own patent-free ffmpeg.dll into
// build/free-ffmpeg/, which scripts/after-pack.cjs puts in the app in place of the full one. The download is Electron's
// official file, checked against the fingerprint written here; the dll inside is checked against the app's own
// (src/shared/playback-pack.ts). Stops the build when Electron's version or files are not the ones expected.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, copyFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const pack = require(join(root, 'dist', 'node', 'shared', 'playback-pack.js'));
const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
const fail = (m) => { console.error(`free-ffmpeg: ${m}`); process.exit(1); };

// Electron's published fingerprint of ffmpeg-v45.0.0-win32-x64.zip (SHASUMS256.txt of the release).
const ZIP_SHA = { '45.0.0': '501d9f30126ea8d9e3f46c4053e61052b23bb59eb73e15a79683c43dbfa8ac7c' };

const electron = require(join(root, 'node_modules', 'electron', 'package.json')).version;
if (electron !== pack.PACK_ELECTRON) fail(`Electron is ${electron} but the Playback pack is set for ${pack.PACK_ELECTRON}. Update src/shared/playback-pack.ts (both fingerprints) and ZIP_SHA here.`);
if (sha(join(root, 'node_modules', 'electron', 'dist', 'ffmpeg.dll')) !== pack.PACK_FULL_SHA256) fail('Electron\'s full ffmpeg.dll is not the one expected.');
if (!ZIP_SHA[electron]) fail(`no fingerprint for the patent-free file of Electron ${electron}.`);

const dir = join(root, 'build', 'free-ffmpeg'), dll = join(dir, 'ffmpeg.dll');
if (existsSync(dll) && sha(dll) === pack.PACK_FREE_SHA256) { console.log('free-ffmpeg: patent-free ffmpeg.dll ready.'); process.exit(0); }

mkdirSync(dir, { recursive: true });
const zip = join(dir, `ffmpeg-v${electron}-win32-x64.zip`), url = `https://github.com/electron/electron/releases/download/v${electron}/ffmpeg-v${electron}-win32-x64.zip`;
const res = await fetch(url);
if (!res.ok) fail(`download failed (${res.status}) from ${url}`);
writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
if (sha(zip) !== ZIP_SHA[electron]) { rmSync(zip, { force: true }); fail('the download is not Electron\'s official file (fingerprint differs).'); }
const out = join(dir, 'unzipped');
rmSync(out, { recursive: true, force: true });
mkdirSync(out);
execFileSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', zip, '-C', out]);
if (sha(join(out, 'ffmpeg.dll')) !== pack.PACK_FREE_SHA256) fail('the patent-free ffmpeg.dll is not the one expected.');
copyFileSync(join(out, 'ffmpeg.dll'), dll);
rmSync(out, { recursive: true, force: true });
rmSync(zip, { force: true });
console.log('free-ffmpeg: patent-free ffmpeg.dll downloaded and checked.');
