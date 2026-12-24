// Release check: stops a release when the folder that will be
// shipped holds
//   - any FFmpeg program or library file (FFmpeg is never shipped: the user installs it), except Electron's own
//     unchanged patent-free ffmpeg.dll (see electronsOwn below); the full, patented one also stops it;
//   - a personal detail of this PC's owner: the Windows user name, the home folder or the project's own folder path,
//     or a personal e-mail address (the rule: people see only the brand name VISAI Studio);
//   - something that looks like a secret: a private key, an API key or an access token.
// The personal details are read from this PC when the check runs, so none is written in this file.
// Usage: node scripts/release-check.mjs [folder ...]   (default: dist, and the unpacked app in release)
import { existsSync, readdirSync, statSync, readFileSync } from 'node:fs';
import { join, basename, dirname, extname, relative, sep } from 'node:path';
import { homedir, userInfo } from 'node:os';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const FORBIDDEN = [
  /^ffmpeg(\.exe)?$/i, /^ffprobe(\.exe)?$/i, /^ffplay(\.exe)?$/i,
  /^(lib)?(avcodec|avformat|avutil|avfilter|avdevice|swscale|swresample|postproc)([-.].*)?\.(dll|so(\..*)?|dylib|a|lib)$/i,
  /^ffmpeg.*\.(dll|so(\..*)?|dylib)$/i,
];
const TEXT = new Set(['.js', '.mjs', '.cjs', '.json', '.html', '.css', '.txt', '.md', '.svg', '.xml', '.yml', '.yaml', '.nsh', '.map']);
const MAX_TEXT = 40 * 1024 * 1024;

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// This PC's own details, in plain and in JSON/JS-escaped spelling.
const personal = [];
const addWord = (w) => { if (w && w.length >= 4) personal.push(new RegExp(`\\b${esc(w)}\\b`, 'i')); };
const addPath = (p) => { if (p && p.length >= 6) for (const v of [p, p.replace(/\\/g, '\\\\'), p.replace(/\\/g, '/')]) personal.push(new RegExp(esc(v), 'i')); };
try { addWord(userInfo().username); } catch { /* no user name on this system */ }
addPath(homedir());
addPath(root);
addWord(basename(dirname(root)));     // the folder that holds the project
// The GitHub account name from this project's git settings: electron-builder can write it into resources/app-update.yml
// on its own; "publish": null in package.json stops that.
try {
  const gitConfig = readFileSync(join(root, '.git', 'config'), 'utf8');
  for (const m of gitConfig.matchAll(/github\.com[:/]([A-Za-z0-9-]+)\//g)) personal.push(new RegExp(esc(m[1]), 'i'));
} catch { /* not a git folder */ }
const EMAIL = /[A-Za-z0-9._%+-]+@(gmail|yahoo|outlook|hotmail|live|icloud|protonmail|rediffmail)\.[a-z.]+/i;
const SECRETS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /\b(sk|pk|rk)_live_[A-Za-z0-9]{10,}/, /\brzp_(live|test)_[A-Za-z0-9]{8,}/,
  /\bAKIA[0-9A-Z]{16}\b/, /\bgh[pousr]_[A-Za-z0-9]{30,}\b/, /\bxox[abps]-[A-Za-z0-9-]{10,}/, /\bAIza[0-9A-Za-z_-]{35}\b/,
];

let targets = process.argv.slice(2);
if (targets.length === 0) {
  targets = ['dist'];
  const rel = 'release';
  if (existsSync(rel)) for (const n of readdirSync(rel)) if (/-unpacked$/.test(n)) targets.push(join(rel, n));
}

const ffmpegHits = [], personalHits = [], secretHits = [];
function scanText(full, isThirdParty) {
  const st = statSync(full);
  if (st.size > MAX_TEXT || !TEXT.has(extname(full).toLowerCase())) return;
  scanString(readFileSync(full, 'utf8'), relative(root, full), isThirdParty);
}
function scanString(text, where, isThirdParty) {
  for (const re of personal) if (re.test(text)) { personalHits.push(where); return; }
  if (!isThirdParty && EMAIL.test(text)) personalHits.push(`${where} (an e-mail address)`);
  for (const re of SECRETS) if (re.test(text)) { secretHits.push(where); return; }
}
// The one FFmpeg-named file allowed: Electron's own PATENT-FREE ffmpeg.dll
// (Chromium's built-in video playback part without H.264, HEVC or AAC), without which the app cannot start. Only
// directly in the unpacked app's folder, and only when it is byte for byte Electron's patent-free file. The full
// (patented) one is the Playback pack, which the user gets from Electron: shipping it stops the release.
const packFile = join(root, 'dist', 'node', 'shared', 'playback-pack.js');
const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
const PACK = existsSync(packFile) ? createRequire(import.meta.url)(packFile) : null;
const fullHits = [];
function electronsOwn(full) {
  if (basename(full).toLowerCase() !== 'ffmpeg.dll' || !PACK) return false;
  const h = sha(full);
  if (h === PACK.PACK_FULL_SHA256) { fullHits.push(full); return true; }
  return /-unpacked$/.test(basename(dirname(full))) && h === PACK.PACK_FREE_SHA256;
}

// The sealed app: every file inside app.asar is checked the same way, read from the archive.
let asarFiles = 0;
function scanAsar(archive) {
  const asar = createRequire(import.meta.url)('@electron/asar');
  for (const inner of asar.listPackage(archive, { isPack: false })) {
    const name = basename(inner), stat = asar.statFile(archive, inner.replace(/^[\\/]/, ''), false);
    if (!stat || 'files' in stat || 'link' in stat) continue;
    asarFiles++;
    const where = `${relative(root, archive)}${inner}`;
    if (FORBIDDEN.some((re) => re.test(name))) ffmpegHits.push(where);
    if (stat.unpacked || stat.size > MAX_TEXT || !TEXT.has(extname(name).toLowerCase())) continue;
    const parts = inner.split(/[\\/]/);
    scanString(asar.extractFile(archive, inner.replace(/^[\\/]/, '')).toString('utf8'), where, parts.includes('node_modules') || parts.includes('licenses') || /^LICENSE/i.test(name));
  }
}

// The app's own small programs: built on this PC, so their text (ASCII and Windows' UTF-16) is checked too,
// e.g. for a build folder path that holds a person's name.
const OWN_BINARIES = new Set(['visaidecode.exe', 'visaithumbs.dll', 'visaishell.exe']);
function scanOwnBinary(full) {
  const b = readFileSync(full);
  scanString(b.toString('latin1'), relative(root, full), false);
  scanString(b.toString('utf16le'), relative(root, full) + ' (UTF-16)', false);
  if (b.length > 1) scanString(b.subarray(1).toString('utf16le'), relative(root, full) + ' (UTF-16)', false);
}

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) { walk(full); continue; }
    if (name.toLowerCase().endsWith('.asar')) { scanAsar(full); continue; }
    if (OWN_BINARIES.has(name.toLowerCase())) scanOwnBinary(full);
    if (FORBIDDEN.some((re) => re.test(basename(full))) && !electronsOwn(full)) ffmpegHits.push(full);
    const parts = full.split(sep);
    scanText(full, parts.includes('node_modules') || parts.includes('licenses') || /^LICENSE/i.test(name));
  }
}

let checked = 0;
for (const t of targets) {
  if (!existsSync(t)) continue;
  checked++;
  walk(t);
}

if (checked === 0) {
  console.log('Release check: nothing to check (no build folders found).');
  process.exit(0);
}
let failed = false;
const report = (title, list) => { if (!list.length) return; failed = true; console.error(title); for (const h of [...new Set(list)]) console.error('  ' + h); };
report('Release check FAILED. FFmpeg files must never be shipped:', ffmpegHits);
report('Release check FAILED. The full (patented) playback file must not be shipped; only the patent-free one (the Playback pack comes from Electron):', fullHits);
report('Release check FAILED. A personal detail is in a shipped file (only the brand name may show):', personalHits);
report('Release check FAILED. Something that looks like a secret is in a shipped file:', secretHits);
if (failed) process.exit(1);
console.log(`Release check passed in ${targets.filter(existsSync).join(', ')}${asarFiles ? ` (with ${asarFiles} files inside the sealed app)` : ''}: no FFmpeg files, personal details or secrets found.`);
