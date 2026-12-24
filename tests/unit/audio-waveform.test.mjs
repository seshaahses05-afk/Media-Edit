// Unit tests for the audio tile waveforms: peaks from samples, cutting to 200, the small record
// kept per file (a changed file is not used), and — when FFmpeg is on this PC — a real read of a made-up sound file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, writeFileSync, statSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';

const require = createRequire(import.meta.url);
const W = require('../../dist/node/core/audio/waveform-peaks.js');
const { ffmpegPeaks } = require('../../dist/node/services/ffmpeg/waveform.js');

/** Mono 16-bit samples: `parts` of [seconds, level 0–1] at 8 kHz (a 440 Hz tone). */
function tone(parts, rate = 8000) {
  const out = [];
  for (const [sec, level] of parts) for (let i = 0; i < sec * rate; i++) out.push(Math.round(Math.sin((2 * Math.PI * 440 * out.length) / rate) * level * 32767));
  return Int16Array.from(out);
}

test('peaks: 200 values 0–1, scaled so the loudest is 1, quiet parts lower', () => {
  const b = new W.PeakBuilder(8000);
  const s = tone([[5, 0.1], [5, 0.5]]);
  // Pushed in odd-sized pieces, as FFmpeg sends them.
  for (let i = 0; i < s.length; i += 777) b.push(s.subarray(i, i + 777));
  const p = b.finish();
  assert.equal(p.length, 200);
  assert.ok(p.every((v) => v >= 0 && v <= 1));
  assert.equal(Math.max(...p), 1);
  assert.ok(Math.abs(p[50] - 0.2) < 0.03, `quiet half ${p[50]}`);
  assert.ok(p[150] > 0.95);
});

test('peaks: silence gives a flat line; nothing gives nothing; short sounds still get bars', () => {
  const b = new W.PeakBuilder(8000);
  b.push(new Int16Array(8000));
  assert.ok(b.finish().every((v) => v === 0));
  assert.deepEqual(new W.PeakBuilder(8000).finish(), []);
  const short = new W.PeakBuilder(8000);
  short.push(tone([[0.5, 0.8]]));
  assert.equal(short.finish().length, 50);
});

test('peaks: an hour is cut to 200 without keeping the samples', () => {
  // 100 blocks a second for an hour, the loud moment in the last minute.
  const blocks = new Float32Array(360000).fill(1000);
  blocks[359000] = 30000;
  const p = W.reducePeaks(blocks, 200);
  assert.equal(p.length, 200);
  assert.equal(p[199], 1);
  assert.ok(p[0] < 0.04);
});

test('kept record: under 1 KB, used only while size and modified time are the same', () => {
  const peaks = Array.from({ length: 200 }, (_, i) => (i % 10) / 9);
  const rec = W.toRecord('E:\\Sound\\Toast.mp3', 1234, 1730700000123.4, peaks);
  const json = JSON.stringify(rec);
  assert.ok(Buffer.byteLength(json) < 1024, `${Buffer.byteLength(json)} bytes`);
  const back = W.peaksFromRecord(JSON.parse(json), 1234, 1730700000123.4);
  assert.equal(back.length, 200);
  assert.ok(back.every((v, i) => Math.abs(v - peaks[i]) <= 0.005));
  // The file was edited or replaced: made again.
  assert.equal(W.peaksFromRecord(JSON.parse(json), 1235, 1730700000123.4), null);
  assert.equal(W.peaksFromRecord(JSON.parse(json), 1234, 1730700099999), null);
  // Damaged records are never used.
  for (const bad of [null, 'x', { ...rec, peaks: [] }, { ...rec, peaks: [101] }, { ...rec, peaks: ['a'] }, { ...rec, peaks: new Array(201).fill(1) }]) {
    assert.equal(W.peaksFromRecord(bad, 1234, 1730700000123.4), null);
  }
});

function findFfmpeg() {
  try {
    const cmd = process.platform === 'win32' ? 'where' : 'which';
    return execFileSync(cmd, ['ffmpeg'], { encoding: 'utf8' }).split(/\r?\n/)[0].trim() || null;
  } catch { return null; }
}

const FF = findFfmpeg();

test('FFmpeg: reads a WAV file read-only and gives its waveform; a broken file gives null', { skip: !FF && 'FFmpeg not on this PC' }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vo-wave-'));
  try {
    const s = tone([[2, 0.1], [2, 0.9]], 8000);
    const head = Buffer.alloc(44);
    head.write('RIFF', 0); head.writeUInt32LE(36 + s.length * 2, 4); head.write('WAVEfmt ', 8);
    head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(8000, 24);
    head.writeUInt32LE(16000, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(s.length * 2, 40);
    const file = join(dir, 'tone.wav');
    writeFileSync(file, Buffer.concat([head, Buffer.from(s.buffer)]));
    const before = statSync(file);
    const p = await ffmpegPeaks(FF, file);
    assert.equal(p.length, 200);
    assert.ok(p[40] < 0.2 && p[160] > 0.9);
    const after = statSync(file);
    assert.equal(after.mtimeMs, before.mtimeMs);
    assert.equal(after.size, before.size);
    const broken = join(dir, 'broken.mp3');
    writeFileSync(broken, 'not sound');
    assert.equal(await ffmpegPeaks(FF, broken), null);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
