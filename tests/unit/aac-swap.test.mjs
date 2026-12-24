// Videos with AAC sound play with sound without the Playback pack: the swapped stream's plan, and that the
// original's picture bytes are given unchanged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { planSwap, readAacFile, readConfig } = require('../../dist/node/core/media/aac-swap.js');

const u32 = (...n) => { const b = Buffer.alloc(n.length * 4); n.forEach((x, i) => b.writeUInt32BE(x >>> 0, i * 4)); return b; };
const box = (t, ...p) => { const b = Buffer.concat(p); return Buffer.concat([u32(b.length + 8), Buffer.from(t, 'latin1'), b]); };
const hdlr = (t) => box('hdlr', u32(0, 0), Buffer.from(t), u32(0, 0, 0, 0));
const mdhd = (scale, dur) => box('mdhd', u32(0, 0, 0, scale, dur, 0x55c40000));
const table = (stsd, stts, perChunk, sizes, at) => box('stbl', box('stsd', u32(0, 1), stsd), box('stts', u32(0, stts.length / 2, ...stts)),
  box('stsc', u32(0, 1, 1, perChunk, 1)), box('stsz', u32(0, 0, sizes.length, ...sizes)), box('stco', u32(0, at.length, ...at)));
const esds = box('esds', u32(0), Buffer.from([3, 25, 0, 1, 0, 4, 17, 0x40, 0x15, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5, 2, 0x11, 0x90]));
const mp4a = box('mp4a', Buffer.concat([u32(0, 1, 0, 0, (2 << 16) | 16, 0, (48000 << 16) >>> 0)]).subarray(0, 28), esds);

/** ftyp, mdat (picture, sound, picture, sound), moov: 4 pictures and `stts` AAC pieces. */
function sample({ stts = [4, 1024], cut = 1024, extra = [] } = {}) {
  const ftyp = box('ftyp', Buffer.from('isom'), u32(512), Buffer.from('isom'));
  const bytes = (n, v) => Buffer.alloc(n, v), chunks = [bytes(30, 1), bytes(20, 2), bytes(70, 3), bytes(24, 4)];
  const at = []; let p = ftyp.length + 8;
  for (const c of chunks) { at.push(p); p += c.length; }
  const moov = box('moov', box('mvhd', u32(0, 0, 0, 1000, 80), bytes(80, 0)),
    box('trak', box('mdia', mdhd(1000, 80), hdlr('vide'), box('minf', table(box('avc1', bytes(78, 0)), [4, 20], 2, [10, 20, 30, 40], [at[0], at[2]])))),
    box('trak', box('edts', box('elst', u32(0, 1, 64, cut, 0x10000))),
      box('mdia', mdhd(48000, 4096), hdlr('soun'), box('minf', table(mp4a, stts, 2, [8, 12, 11, 13], [at[1], at[3]])))), ...extra);
  return Buffer.concat([ftyp, box('mdat', ...chunks), moov]);
}
const reader = (b) => ({ size: b.length, read: async (at, n) => new Uint8Array(b.subarray(at, at + n)) });
const walk = (plan) => { const parts = []; for (let p = 0; p < plan.size;) { const x = plan.partAt(p); assert.ok(x && x.size > 0); parts.push(x); p += x.size; } return parts; };

test('AAC config: plain AAC-LC is known at once, anything else is tried with the decoder', () => {
  assert.deepEqual(readConfig(Uint8Array.from([0x11, 0x90])), { rate: 48000, channels: 2, format: { rate: 48000, channels: 2, samples: 1024 } });
  assert.equal(readConfig(Uint8Array.from([0x13, 0x10])).format, null);      // 24 kHz: SBR may be hidden in it
  assert.equal(readConfig(Uint8Array.from([0x2b, 0x11, 0x88, 0])).format, null); // HE-AAC
});

test('the stream keeps the picture bytes and gives the sound its full length', async () => {
  const b = sample(), f = await readAacFile(reader(b));
  assert.equal(typeof f, 'object');
  assert.deepEqual([...f.track.len], [8, 12, 11, 13]);
  const plan = planSwap(f, f.track.format);
  // Four pieces, less the 1024 samples the edit list cuts off.
  assert.equal(plan.total, 3 * 1024);
  const parts = walk(plan), files = parts.filter((x) => x.file >= 0), sound = parts.filter((x) => x.pcm >= 0);
  assert.deepEqual(files.map((x) => x.size), [30, 70]);
  assert.ok(files[0].file >= 0 && b[files[0].file] === 1 && b[files[1].file] === 3 && b[files[1].file + 69] === 3);
  assert.equal(sound.reduce((n, x) => n + x.size, 0), 3 * 1024 * 4);
  assert.deepEqual(sound.map((x) => x.pcm), [0, 1024 * 4]);
  // The new header is a whole one: PCM sound, picture places that point at the picture.
  const head = Buffer.from(plan.head), avc = head.indexOf('stco', head.indexOf('avc1'));
  assert.ok(head.includes('sowt') && !head.includes('mp4a'));
  assert.equal(head.readUInt32BE(avc + 12), files[0].at);
  assert.equal(head.readUInt32BE(avc + 16), files[1].at);
});

test('a gap in the file\'s own times becomes silence, so sound and picture stay in step', async () => {
  const f = await readAacFile(reader(sample({ cut: 0, stts: [1, 1024, 1, 1024 + 9600, 2, 1024] })));
  const plan = planSwap(f, f.track.format);
  assert.deepEqual([0, 1, 2, 3].map((i) => plan.start(i)), [0, 1024, 2048 + 9600, 3072 + 9600]);
  assert.equal(plan.pieceAt(5000), 1);
});

test('recordings written in fragments are not swapped; no header, no plan', async () => {
  assert.equal(await readAacFile(reader(sample({ extra: [box('mvex', u32(0))] }))), 'cannot');
  assert.equal(await readAacFile(reader(Buffer.alloc(100))), 'no-aac');
});

test('hours of sound in hundreds of thousands of uneven chunks', () => {
  const n = 600_000, chunks = 250_000, each = n / chunks;
  const first = Uint32Array.from({ length: chunks + 1 }, (_, i) => Math.round(i * each)), moov = sample().subarray(sample().indexOf('moov') - 4);
  const track = { config: new Uint8Array(2), rate: 48000, channels: 2, format: null, at: Float64Array.from({ length: n }, (_, i) => 1000 + i * 400),
    len: new Uint32Array(n).fill(400), chunkFirst: first, chunkAt: Float64Array.from({ length: chunks }, (_, i) => 1000 + first[i] * 400) };
  const plan = planSwap({ ftyp: new Uint8Array(0), moov: new Uint8Array(moov), track }, { rate: 48000, channels: 2, samples: 1024 });
  assert.equal(plan.total, n * 1024 - 1024);
  const end = plan.partAt(plan.size - 1);
  assert.ok(end && end.size === 1);
});

test('damaged files give no plan or a whole one, and never hang', async () => {
  const good = sample();
  let seed = 7;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (let i = 0; i < 1500; i++) {
    const b = Buffer.from(good);
    for (let k = 0; k <= rnd(4); k++) b[40 + rnd(b.length - 40)] = rnd(256);
    try {
      const f = await readAacFile(reader(b));
      if (typeof f === 'object') { const p = planSwap(f, { rate: 48000, channels: 2, samples: 1024 }); if (p && p.size < 1e7) walk(p); }
    } catch (e) { assert.ok(e instanceof RangeError || e instanceof TypeError, String(e)); }
  }
});

test('the decoder goes into the installer and through the release check; converted sound needs no pack', () => {
  const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.build.extraFiles.some((x) => x.to === 'VisaiDecode.exe'));
  assert.match(pkg.scripts['dist:win'], /build-decode\.mjs/);
  assert.match(read('scripts/release-check.mjs'), /visaidecode\.exe/);
  assert.match(read('src/services/ffmpeg/live.ts'), /'-c:a', 'flac'/);
  // The original is opened for reading only.
  const opens = read('src/main/aac-sound.ts').match(/\bopen\(.*?\)/g);
  assert.ok(opens.length >= 2 && opens.every((x) => x === "open(path, 'r')"), String(opens));
});
