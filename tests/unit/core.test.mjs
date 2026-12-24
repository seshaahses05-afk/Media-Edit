// Unit tests for pure logic in src/core (run with `npm test`, which builds first).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { timecode, shortDuration, signedSeconds } = require('../../dist/node/core/time/timecode.js');
const { frameRateFromStts, probeIsoMedia } = require('../../dist/node/core/media/mp4.js');
const { findOffset } = require('../../dist/node/core/sync/correlate.js');
const { findSpikes } = require('../../dist/node/core/sync/spikes.js');

test('timecode formats hours, minutes, seconds and frames', () => {
  assert.equal(timecode(0, 25), '00:00:00:00');
  assert.equal(timecode(3661.48, 25), '01:01:01:12');
  assert.equal(shortDuration(330), '05:30');
  assert.equal(shortDuration(3723), '1:02:03');
  assert.equal(signedSeconds(1.72), '+1.72 s');
  assert.equal(signedSeconds(-0.5), '−0.50 s');
});

test('frame rate and variable frame rate from stts', () => {
  assert.deepEqual(frameRateFromStts(25000, [{ count: 500, delta: 1000 }]), { fps: 25, vfr: false });
  const ntsc = frameRateFromStts(30000, [{ count: 900, delta: 1001 }, { count: 1, delta: 1002 }]);
  assert.equal(ntsc.fps, 29.97);
  assert.equal(ntsc.vfr, false);
  const phone = frameRateFromStts(600, [{ count: 50, delta: 20 }, { count: 30, delta: 21 }, { count: 20, delta: 19 }]);
  assert.equal(phone.vfr, true);
});

// --- A tiny MP4 header built by hand ---------------------------------------------
function u32(n) { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; }
function box(type, ...parts) {
  const body = Buffer.concat(parts);
  return Buffer.concat([u32(body.length + 8), Buffer.from(type, 'ascii'), body]);
}
function fixed(n) { const b = Buffer.alloc(4); b.writeInt32BE(Math.round(n * 65536)); return b; }

function sampleMp4({ rotate90 = false } = {}) {
  const created = 2082844800 + 1767225600; // 2026-01-01 in QuickTime seconds
  const mvhd = box('mvhd', u32(0), u32(created), u32(created), u32(1000), u32(12000), Buffer.alloc(80));
  const matrix = rotate90
    ? [fixed(0), fixed(1), fixed(0), fixed(-1), fixed(0), fixed(0), fixed(0), fixed(0), u32(0x40000000)]
    : [fixed(1), fixed(0), fixed(0), fixed(0), fixed(1), fixed(0), fixed(0), fixed(0), u32(0x40000000)];
  const tkhd = box('tkhd', u32(0), u32(0), u32(0), u32(1), u32(0), u32(12000), Buffer.alloc(16), ...matrix, fixed(1920), fixed(1080));
  const mdhd = box('mdhd', u32(0), u32(0), u32(0), u32(25000), u32(300000), u32(0));
  const hdlr = box('hdlr', u32(0), u32(0), Buffer.from('vide'), Buffer.alloc(12), Buffer.from([0]));
  const stsd = box('stsd', u32(0), u32(1), u32(16), Buffer.from('avc1'), Buffer.alloc(8));
  const stts = box('stts', u32(0), u32(1), u32(300), u32(1000));
  const trak = box('trak', tkhd, box('mdia', mdhd, hdlr, box('minf', box('stbl', stsd, stts))));
  const ftyp = box('ftyp', Buffer.from('isom'), u32(0));
  const mdat = box('mdat', Buffer.alloc(1000));
  return Buffer.concat([ftyp, mdat, box('moov', mvhd, trak)]);
}

function reader(buf) {
  return { size: buf.length, read: async (o, l) => new Uint8Array(buf.subarray(o, o + l)) };
}

test('MP4 header reader finds duration, size, fps, codec and creation time', async () => {
  const p = await probeIsoMedia(reader(sampleMp4()));
  assert.equal(p.durationSec, 12);
  assert.equal(p.width, 1920);
  assert.equal(p.height, 1080);
  assert.equal(p.fps, 25);
  assert.equal(p.variableFrameRate, false);
  assert.equal(p.videoCodec, 'avc1');
  assert.equal(p.rotation, 0);
  assert.equal(new Date(p.creationTime).toISOString(), '2026-01-01T00:00:00.000Z');
});

test('MP4 header reader reads the rotation flag', async () => {
  const p = await probeIsoMedia(reader(sampleMp4({ rotate90: true })));
  assert.equal(p.rotation, 90);
});

test('MP4 header reader returns null for non-MP4 data', async () => {
  assert.equal(await probeIsoMedia(reader(Buffer.from('not a video file at all'))), null);
});

// --- Audio sync -------------------------------------------------------------------
const RATE = 200;

/** A loudness envelope of a "scene": random speech bursts plus a clap. */
function scene(seconds, seed) {
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const e = new Float32Array(seconds * RATE);
  let level = 0;
  for (let i = 0; i < e.length; i++) {
    if (i % 37 === 0) level = rnd() < 0.5 ? 0.05 : 0.2 + 0.5 * rnd();
    e[i] = level * (0.8 + 0.4 * rnd());
  }
  const clap = 12 * RATE;
  for (let i = 0; i < 6; i++) e[clap + i] = 1 - i * 0.12;
  return e;
}

test('audio auto-sync finds a known offset', () => {
  const full = scene(120, 7);
  const ref = full.subarray(0, 100 * RATE);
  const startLate = Math.round(3.45 * RATE); // camera 2 started 3.45 s later
  const other = full.subarray(startLate, startLate + 90 * RATE);
  const r = findOffset(ref, other, RATE, { maxLagSec: 30 });
  assert.ok(Math.abs(r.offsetSec - 3.45) < 0.01, `offset ${r.offsetSec}`);
  assert.ok(r.confidence > 0.5, `confidence ${r.confidence}`);
});

test('audio auto-sync works when the other camera started earlier', () => {
  const full = scene(120, 3);
  const startEarly = Math.round(5 * RATE);
  const ref = full.subarray(startEarly, startEarly + 100 * RATE);
  const other = full.subarray(0, 100 * RATE);
  const r = findOffset(ref, other, RATE, { maxLagSec: 30 });
  assert.ok(Math.abs(r.offsetSec + 5) < 0.01, `offset ${r.offsetSec}`);
});

test('spike finder finds the clap', () => {
  const spikes = findSpikes(scene(30, 11), RATE, 0.5);
  assert.ok(spikes.some((t) => Math.abs(t - 12) < 0.05), `spikes ${spikes}`);
});

// Sound with the picture: QuickTime-style files (editor exports, many cameras and phones) have a
// second handler in minf ('dhlr' / 'alis', the data reference); the track's kind is the media's own handler.
test('MP4 header reader sees the sound track when minf has its own data handler', async () => {
  const hd = (kind) => box('hdlr', u32(0), Buffer.from('mhlr'), Buffer.from(kind), Buffer.alloc(12), Buffer.from([0]));
  const dataHd = box('hdlr', u32(0), Buffer.from('dhlr'), Buffer.from('alis'), Buffer.alloc(12), Buffer.from([0]));
  const mvhd = box('mvhd', u32(0), u32(0), u32(0), u32(1000), u32(5000), Buffer.alloc(80));
  const tkhd = box('tkhd', u32(0), u32(0), u32(0), u32(1), u32(0), u32(5000), Buffer.alloc(16), fixed(1), fixed(0), fixed(0), fixed(0), fixed(1), fixed(0), fixed(0), fixed(0), u32(0x40000000), fixed(1280), fixed(720));
  const mdhd = (scale) => box('mdhd', u32(0), u32(0), u32(0), u32(scale), u32(scale * 5), u32(0));
  const vtrak = box('trak', tkhd, box('mdia', mdhd(25000), hd('vide'), box('minf', dataHd, box('stbl', box('stsd', u32(0), u32(1), u32(16), Buffer.from('avc1'), Buffer.alloc(8)), box('stts', u32(0), u32(1), u32(125), u32(1000))))));
  const atrak = box('trak', tkhd, box('mdia', mdhd(48000), hd('soun'), box('minf', dataHd, box('stbl', box('stsd', u32(0), u32(1), u32(16), Buffer.from('mp4a'), Buffer.alloc(8))))));
  const p = await probeIsoMedia(reader(Buffer.concat([box('ftyp', Buffer.from('qt  '), u32(0)), box('moov', mvhd, vtrak, atrak)])));
  assert.equal(p.hasAudio, true);
  assert.equal(p.audioCodec, 'mp4a');
  assert.equal(p.width, 1280);
  assert.equal(p.fps, 25);
});
