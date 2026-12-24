// Unit tests for the Audio tool's own frequency maths (FFT and spectrogram).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { FFT } = require('../../dist/node/core/audio/fft.js');
const { SpectrogramBuilder, bandHz, targetColumns, SPEC_FLOOR_DB } = require('../../dist/node/core/audio/spectrogram.js');

test('FFT finds a tone in the right bin', () => {
  const n = 1024, fft = new FFT(n);
  const re = new Float64Array(n), im = new Float64Array(n);
  for (let i = 0; i < n; i++) re[i] = Math.sin((2 * Math.PI * 64 * i) / n);
  fft.transform(re, im);
  const mag = Array.from({ length: n / 2 }, (_x, k) => Math.hypot(re[k], im[k]));
  assert.equal(mag.indexOf(Math.max(...mag)), 64);
  assert.ok(Math.abs(mag[64] - n / 2) < 1e-6);
  assert.throws(() => new FFT(1000));
});

test('spectrogram: a full-scale 1 kHz tone is loudest near 1 kHz at about 0 dB', () => {
  const rate = 44100, seconds = 2;
  const b = new SpectrogramBuilder(rate, seconds, 100);
  const s = new Float32Array(rate * seconds);
  for (let i = 0; i < s.length; i++) s[i] = Math.sin((2 * Math.PI * 1000 * i) / rate);
  b.push(s);
  const r = b.finish();
  assert.ok(Math.abs(r.cols - 100) <= 2, `cols ${r.cols}`);
  const mid = Math.floor(r.cols / 2) * r.bands;
  const col = Array.from(r.data.subarray(mid, mid + r.bands));
  const loud = col.indexOf(Math.max(...col));
  const hz = bandHz(loud + 0.5, r.bands, r.minHz, r.maxHz);
  assert.ok(hz > 900 && hz < 1100, `peak at ${hz} Hz`);
  const db = SPEC_FLOOR_DB + (col[loud] / 255) * -SPEC_FLOOR_DB;
  assert.ok(db > -6 && db <= 0.5, `level ${db} dB`);
  assert.ok(Math.abs(r.peakDb) < 0.1);
  assert.ok(Math.abs(r.rmsDb - -3.0) < 0.2);
});

test('spectrogram: silence stays dark; column count follows the length', () => {
  const b = new SpectrogramBuilder(44100, 1, 50);
  b.push(new Float32Array(44100));
  const r = b.finish();
  assert.ok(r.data.every((v) => v === 0));
  assert.equal(r.peakDb, -Infinity);
  assert.equal(targetColumns(10), 1500);
  assert.equal(targetColumns(3600), 24000);
});

test('stereo analysis keeps left and right apart, with fine waveform peaks', () => {
  const { AudioAnalyser, peakBlock } = require('../../dist/node/core/audio/analysis.js');
  const rate = 44100, n = rate;
  const a = new AudioAnalyser(rate, 2, 1);
  const buf = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { buf[i * 2] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / rate); buf[i * 2 + 1] = 0; }
  a.push(buf);
  const r = a.finish();
  assert.equal(r.channels, 2);
  assert.equal(r.block, 64);
  assert.equal(r.lanes[0].peaks.length, Math.ceil(n / 64) * 2);
  const leftMax = Math.max(...r.lanes[0].peaks), rightMax = Math.max(...r.lanes[1].peaks.map(Math.abs));
  assert.ok(Math.abs(leftMax / 32767 - 0.5) < 0.01);
  assert.equal(rightMax, 0);
  assert.ok(Math.abs(r.peakDb - -6.0) < 0.1);
  assert.equal(peakBlock(3 * 3600, 44100), Math.ceil((3 * 3600 * 44100) / 2_000_000));
});

test('fades: power curves, both ends, kept inside the file', () => {
  const { curveGain, fadeGain, fitFades } = require('../../dist/node/core/audio/fades.js');
  assert.equal(curveGain(0.5, 0), 0.5);
  assert.equal(curveGain(0.5, -1), 0.25);
  assert.ok(Math.abs(curveGain(0.5, 1) - Math.SQRT1_2) < 1e-9);
  const fin = { len: 2, curve: 0 }, fout = { len: 4, curve: -1 };
  assert.equal(fadeGain(1, 10, fin, fout), 0.5);
  assert.equal(fadeGain(5, 10, fin, fout), 1);
  assert.equal(fadeGain(8, 10, fin, fout), 0.25);
  assert.deepEqual(fitFades(10, { len: 8, curve: 5 }, { len: 4, curve: 0 }, 'in'), [{ len: 6, curve: 2 }, { len: 4, curve: 0 }]);
});

test('sharp view: a tone is one thin line at its exact frequency', () => {
  const { buildDetail, DETAIL_FFT } = require('../../dist/node/core/audio/detail.js');
  const sr = 44100, ch = new Float32Array(sr * 2);
  for (let i = 0; i < ch.length; i++) ch[i] = 0.5 * Math.sin((2 * Math.PI * 1000 * i) / sr);
  const d = buildDetail({ channels: [ch], sampleRate: sr, first: 0, start: 0.5, len: 1, cols: 50 });
  assert.equal(d.cols, 50);
  assert.equal(d.bins, DETAIL_FFT / 2 + 1);
  const col = d.lanes[0].subarray(25 * d.bins, 26 * d.bins);
  const top = col.indexOf(Math.max(...col));
  assert.ok(Math.abs(top * (sr / DETAIL_FFT) - 1000) < sr / DETAIL_FFT, `peak at ${top}`);
  // Well away from the tone the level drops to the floor.
  assert.ok(col[top + 20] < col[top] / 3);
});

test('zoomed-in wave line: passes through every sample, smooth between them', () => {
  const { waveAt, minMax } = require('../../dist/node/core/audio/wave-line.js');
  const d = [0, 0.5, 1, 0.5, 0, -0.5, -1];
  for (let i = 0; i < d.length; i++) assert.equal(waveAt(d, i), d[i]);
  // Between 0.5 and 1 on a rising sine-like run: in between, and not a straight jump.
  const v = waveAt(d, 1.5);
  assert.ok(v > 0.75 && v < 0.9, String(v));
  assert.deepEqual(minMax(d, 2, 7), [-1, 1]);
  assert.deepEqual(minMax(d, 10, 12), [0, 0]);
});
