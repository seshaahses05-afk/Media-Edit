// Unit tests for Rotate and apply: the strict rotation-flag reader, the matrices, and the safe in-place writer
// (only 36 bytes change, dates kept, Undo exact, refusals change nothing, a cut-off change is repaired).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, writeFileSync, statSync, utimesSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { findRotationFlag, matrixFor, matrixTurn } = require('../../dist/node/core/media/rotation-flag.js');
const { rotateInPlace, undoRotation, repairRotations, canUndoRotation } = require('../../dist/node/main/jobs/rotate-in-place.js');

const box = (type, ...parts) => {
  const body = Buffer.concat(parts.map((p) => Buffer.from(p)));
  const head = Buffer.alloc(8);
  head.writeUInt32BE(8 + body.length, 0);
  head.write(type, 4, 'latin1');
  return Buffer.concat([head, body]);
};
const tkhd = (matrix = matrixFor(0, 1920, 1080), w = 1920, h = 1080) => {
  const b = Buffer.alloc(84);
  b.writeUInt32BE(3, 0);
  Buffer.from(matrix).copy(b, 40);
  b.writeUInt32BE(w * 65536, 76);
  b.writeUInt32BE(h * 65536, 80);
  return box('tkhd', b);
};
const hdlr = (kind) => { const b = Buffer.alloc(24); b.write(kind, 8, 'latin1'); return box('hdlr', b); };
const trak = (kind, t = tkhd()) => box('trak', t, box('mdia', box('mdhd', Buffer.alloc(24)), hdlr(kind)));
const mp4 = (traks, tail = Buffer.alloc(0)) => Buffer.concat([box('ftyp', Buffer.from('isom0000')), box('mdat', Buffer.alloc(5000, 7)), box('moov', box('mvhd', Buffer.alloc(100)), ...traks), tail]);
const reader = (buf) => ({ size: buf.length, read: async (o, n) => new Uint8Array(buf.subarray(o, Math.min(buf.length, o + n))) });

const dir = mkdtempSync(join(tmpdir(), 'vo-rot-'));
let n = 0;
const fileOf = (buf, ext = '.mp4') => {
  const p = join(dir, `t${++n}${ext}`);
  writeFileSync(p, buf);
  const old = new Date('2024-05-01T10:00:00Z');
  utimesSync(p, old, old);
  return p;
};
const journal = join(dir, 'journal');
const diffBytes = (a, b) => { let d = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d++; return d; };

test('every quarter-turn matrix reads back as its turn; flips and scales are not plain turns', () => {
  for (const cw of [0, 90, 180, 270]) assert.equal(matrixTurn(matrixFor(cw, 1920, 1080)), cw);
  const flip = Buffer.from(matrixFor(0, 1920, 1080));
  flip.writeInt32BE(-65536, 0);
  assert.equal(matrixTurn(flip), null);
});

test('the flag of a normal file is found where it is', async () => {
  const buf = mp4([trak('vide'), trak('soun')]);
  const r = await findRotationFlag(reader(buf));
  assert.equal(r.ok, true);
  assert.equal(r.spot.cw, 0);
  assert.deepEqual([r.spot.width, r.spot.height], [1920, 1080]);
  assert.deepEqual(Buffer.from(buf.subarray(r.spot.offset, r.spot.offset + 36)), Buffer.from(matrixFor(0, 1920, 1080)));
});

test('unusual files are refused: broken length, two videos, no video, flipped, compressed header', async () => {
  for (const buf of [
    Buffer.concat([mp4([trak('vide')]), Buffer.from([1, 2, 3])]),
    mp4([trak('vide'), trak('vide')]),
    mp4([trak('soun')]),
    mp4([trak('vide', tkhd(Buffer.from(matrixFor(0, 1, 1)).fill(0, 0, 4)))]),
    Buffer.concat([box('ftyp', Buffer.from('qt  0000')), box('moov', box('cmov', Buffer.alloc(20)))]),
  ]) assert.equal((await findRotationFlag(reader(buf))).ok, false);
});

test('apply changes only the 36 flag bytes and keeps the dates; Undo gives back the exact original', async () => {
  const orig = mp4([trak('vide'), trak('soun')]), p = fileOf(orig), t0 = statSync(p).mtimeMs;
  const r = await rotateInPlace(journal, p, -90);
  assert.deepEqual(r, { ok: true, cw: 270 });
  const now = readFileSync(p);
  assert.equal(now.length, orig.length);
  assert.ok(diffBytes(orig, now) > 0 && diffBytes(orig, now) <= 36);
  assert.equal(statSync(p).mtimeMs, t0);
  assert.equal((await findRotationFlag(reader(now))).spot.cw, 270);
  assert.equal(await canUndoRotation(journal, p), true);
  // A second turn on top, then two Undos.
  assert.deepEqual(await rotateInPlace(journal, p, 180), { ok: true, cw: 90 });
  assert.equal((await undoRotation(journal, p)).ok, true);
  assert.equal((await findRotationFlag(reader(readFileSync(p)))).spot.cw, 270);
  assert.equal((await undoRotation(journal, p)).ok, true);
  assert.deepEqual(readFileSync(p), orig);
  assert.equal(statSync(p).mtimeMs, t0);
  assert.equal(await canUndoRotation(journal, p), false);
});

test('a refused file is not touched at all', async () => {
  for (const [buf, ext] of [[Buffer.concat([mp4([trak('vide')]), Buffer.from([9])]), '.mp4'], [mp4([trak('vide')]), '.mkv']]) {
    const p = fileOf(buf, ext), t0 = statSync(p).mtimeMs;
    const r = await rotateInPlace(journal, p, 90);
    assert.equal(r.ok, false);
    assert.match(r.error, /Nothing was changed/);
    assert.deepEqual(readFileSync(p), buf);
    assert.equal(statSync(p).mtimeMs, t0);
  }
});

test('when the after-check disagrees, the old flag is put back', async () => {
  const orig = mp4([trak('vide')]), p = fileOf(orig);
  let calls = 0;
  const look = async () => ({ fp: calls++ === 0 ? 'before' : 'something else', cw: 90 });
  const r = await rotateInPlace(journal, p, 90, look);
  assert.equal(r.ok, false);
  assert.deepEqual(readFileSync(p), orig);
  assert.equal(await canUndoRotation(journal, p), false);
});

test('Undo is refused when another program changed the flag since', async () => {
  const p = fileOf(mp4([trak('vide')]));
  await rotateInPlace(journal, p, 90);
  const buf = readFileSync(p), at = (await findRotationFlag(reader(buf))).spot.offset;
  Buffer.from(matrixFor(180, 1920, 1080)).copy(buf, at);
  writeFileSync(p, buf);
  const r = await undoRotation(journal, p);
  assert.equal(r.ok, false);
  assert.deepEqual(readFileSync(p), buf);
});

test('a change cut off half-way (power cut) is put back at start', async () => {
  const jdir = join(dir, 'journal-cut'), orig = mp4([trak('vide')]), p = fileOf(orig);
  await rotateInPlace(jdir, p, 90);
  // Make it look half-written: the journal still says "writing" and the bytes are torn.
  const jf = join(jdir, readdirSync(jdir).find((f) => f.endsWith('.json')));
  const j = JSON.parse(readFileSync(jf, 'utf8'));
  j.steps[0].state = 'writing';
  writeFileSync(jf, JSON.stringify(j));
  const buf = readFileSync(p);
  buf.fill(0xab, j.steps[0].offset, j.steps[0].offset + 10);
  writeFileSync(p, buf);
  assert.deepEqual(await repairRotations(jdir), [p]);
  assert.deepEqual(readFileSync(p), orig);
  assert.equal(existsSync(jf), false);
});
