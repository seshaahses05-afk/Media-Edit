// The Playback pack: one file read out of a zip, and the full playback file installed from Electron's
// package and taken out again (Undo), in a test folder that stands in for the app's own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync, copyFileSync } from 'node:fs';
import { deflateRawSync, crc32 } from 'node:zlib';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const require = createRequire(import.meta.url);
const { readZipEntry } = require('../../dist/node/main/zip-one.js');
const pack = require('../../dist/node/main/playback-pack.js');
const { PACK_FULL_SHA256, PACK_FREE_SHA256 } = require('../../dist/node/shared/playback-pack.js');

const dir = mkdtempSync(join(tmpdir(), 'visai-pack-'));
test.after(() => { pack.setPackFolderForTest(null); rmSync(dir, { recursive: true, force: true }); });
const sha = (b) => createHash('sha256').update(b).digest('hex');

/** A small zip: entries stored (method 0) or deflated (8). */
function zip(entries) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const { name, data, deflate = true } of entries) {
    const body = deflate ? deflateRawSync(data) : data, nm = Buffer.from(name), crc = crc32(data) >>> 0;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(deflate ? 8 : 0, 8);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nm.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(deflate ? 8 : 0, 10);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nm.length, 28); ch.writeUInt32LE(offset, 42);
    locals.push(lh, nm, body); centrals.push(ch, nm);
    offset += 30 + nm.length + body.length;
  }
  const cd = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

test('one file is read out of a zip, stored or packed, its name without letter case, only at the top', async () => {
  const a = Buffer.from('hello player'.repeat(500)), b = Buffer.from('other');
  const f = join(dir, 'a.zip');
  writeFileSync(f, zip([{ name: 'LICENSE', data: b, deflate: false }, { name: 'FFmpeg.DLL', data: a }, { name: 'sub/ffmpeg.dll', data: b }]));
  assert.deepEqual(await readZipEntry(f, 'ffmpeg.dll', { maxBytes: 1e6 }), a);
  assert.deepEqual(await readZipEntry(f, 'license', { maxBytes: 1e6 }), b);
  assert.equal(await readZipEntry(f, 'missing.dll', { maxBytes: 1e6 }), 'missing.dll is not in this zip');
  assert.equal(await readZipEntry(f, 'ffmpeg.dll', { maxBytes: 100 }), 'the file in the zip is too big');
});

test('a damaged or a non-zip file gives a reason, never a half file', async () => {
  const good = zip([{ name: 'ffmpeg.dll', data: Buffer.from('x'.repeat(2000)) }]);
  const bad = Buffer.from(good); bad[40] ^= 0xff;     // inside the packed data
  writeFileSync(join(dir, 'bad.zip'), bad);
  assert.equal(await readZipEntry(join(dir, 'bad.zip'), 'ffmpeg.dll', { maxBytes: 1e6 }), 'the zip file is damaged');
  writeFileSync(join(dir, 'not.zip'), 'just text, not a zip at all');
  assert.equal(await readZipEntry(join(dir, 'not.zip'), 'ffmpeg.dll', { maxBytes: 1e6 }), 'not a zip file');
});

const fullDll = join('node_modules', 'electron', 'dist', 'ffmpeg.dll'), freeDll = join('build', 'free-ffmpeg', 'ffmpeg.dll');
const haveBoth = existsSync(fullDll) && existsSync(freeDll) && sha(readFileSync(fullDll)) === PACK_FULL_SHA256 && sha(readFileSync(freeDll)) === PACK_FREE_SHA256;

test('the pack goes in from Electron\'s package, is used from the next start, and comes out again (Undo)', { skip: haveBoth ? false : 'needs Electron\'s two playback files (run scripts/free-ffmpeg.mjs)' }, async () => {
  const app = join(dir, 'app');
  rmSync(app, { recursive: true, force: true });
  require('node:fs').mkdirSync(app);
  copyFileSync(freeDll, join(app, 'ffmpeg.dll'));
  pack.setPackFolderForTest(app);
  let s = pack.packStatus();
  assert.deepEqual([s.state, s.dev, s.canRemove, s.restartNeeded], ['free', false, false, false]);

  // A wrong file is refused and nothing changes.
  writeFileSync(join(dir, 'wrong.zip'), zip([{ name: 'ffmpeg.dll', data: Buffer.from('not the playback file') }]));
  let r = await pack.installPack(join(dir, 'wrong.zip'));
  assert.equal(r.ok, false);
  assert.match(r.error, /not the playback file of Electron/);
  r = await pack.installPack(freeDll);
  assert.match(r.error, /patent-free file/);
  assert.equal(sha(readFileSync(join(app, 'ffmpeg.dll'))), PACK_FREE_SHA256);
  assert.deepEqual(readdirSync(app), ['ffmpeg.dll']);

  // Electron's package (here a zip with the full file inside, among others).
  writeFileSync(join(dir, 'electron.zip'), zip([{ name: 'LICENSE', data: Buffer.from('MIT') }, { name: 'ffmpeg.dll', data: readFileSync(fullDll) }]));
  r = await pack.installPack(join(dir, 'electron.zip'));
  assert.equal(r.ok, true, r.error);
  assert.equal(sha(readFileSync(join(app, 'ffmpeg.dll'))), PACK_FULL_SHA256);
  assert.equal(sha(readFileSync(join(app, 'ffmpeg.dll.free'))), PACK_FREE_SHA256, 'the patent-free file kept for Undo');
  assert.deepEqual([r.status.state, r.status.restartNeeded, r.status.canRemove], ['free', true, true], 'this run still has the old file');

  // Next start: everything plays.
  pack.setPackFolderForTest(app);
  s = pack.packStatus();
  assert.deepEqual([s.state, s.restartNeeded, s.canRemove], ['full', false, true]);

  // Undo.
  r = await pack.removePack();
  assert.equal(r.ok, true, r.error);
  assert.equal(sha(readFileSync(join(app, 'ffmpeg.dll'))), PACK_FREE_SHA256);
  assert.ok(readdirSync(app).some((n) => /^ffmpeg\.dll\.old-\d+$/.test(n)), 'the file in use is set aside');
  pack.setPackFolderForTest(app);
  s = pack.packStatus();
  assert.deepEqual([s.state, s.canRemove], ['free', false]);
  assert.deepEqual(readdirSync(app), ['ffmpeg.dll'], 'the set-aside file is removed at the next start');

  // The full file itself (already unpacked) is accepted too.
  r = await pack.installPack(fullDll);
  assert.equal(r.ok, true, r.error);
});

// The step run with the administrator's OK (all-users installs): the script itself, run here in a test folder
// without elevation (it only needs rights to that folder), so its checks and its swap are tried for real.
const { execFileSync } = await import('node:child_process');
const runPs = (script) => {
  const ps = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  try { execFileSync(ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { stdio: 'ignore' }); return 0; } catch (e) { return e.status; }
};

test('the administrator step checks the file where it lands, swaps, and Undo puts the patent-free file back', { skip: process.platform === 'win32' && haveBoth ? false : 'Windows with both playback files only' }, () => {
  const app = join(dir, "Program Files (x86)'s Visai");      // an apostrophe and spaces in the folder name
  rmSync(app, { recursive: true, force: true });
  require('node:fs').mkdirSync(app, { recursive: true });
  copyFileSync(freeDll, join(app, 'ffmpeg.dll'));
  writeFileSync(join(app, 'ffmpeg.dll.old-1'), 'left from before');
  // A wrong file is refused: exit 2, nothing changed.
  writeFileSync(join(dir, 'wrong.dll'), 'not the playback file');
  assert.equal(runPs(pack.elevatedScript('install', app, join(dir, 'wrong.dll'))), 2);
  assert.equal(sha(readFileSync(join(app, 'ffmpeg.dll'))), PACK_FREE_SHA256);
  assert.equal(existsSync(join(app, 'ffmpeg.dll.new')), false, 'the refused copy is removed');
  // The right one goes in; the patent-free file is kept; old set-aside files are cleared.
  assert.equal(runPs(pack.elevatedScript('install', app, fullDll)), 0);
  assert.equal(sha(readFileSync(join(app, 'ffmpeg.dll'))), PACK_FULL_SHA256);
  assert.equal(sha(readFileSync(join(app, 'ffmpeg.dll.free'))), PACK_FREE_SHA256);
  assert.equal(existsSync(join(app, 'ffmpeg.dll.old-1')), false);
  // Undo.
  assert.equal(runPs(pack.elevatedScript('remove', app, null)), 0);
  assert.equal(sha(readFileSync(join(app, 'ffmpeg.dll'))), PACK_FREE_SHA256);
  assert.equal(existsSync(join(app, 'ffmpeg.dll.free')), false);
});
