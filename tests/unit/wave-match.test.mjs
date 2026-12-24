// Unit tests for Auto sync by the sound waves: own FFT, phase correlation, exact place and the checks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { fft } = require('../../dist/node/core/sync/fft.js');
const { matchWaves, SYNC_RATE } = require('../../dist/node/core/sync/wave-match.js');

/** A repeatable random number maker. */
function rnd(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 - 0.5; }; }

/** A "voice": noise in bursts (words) with pauses, `sec` long. */
function voice(sec, seed, rate = SYNC_RATE) {
  const r = rnd(seed), out = new Float32Array(Math.round(sec * rate));
  let on = false, left = 0;
  for (let i = 0; i < out.length; i++) {
    if (left-- <= 0) { on = !on; left = Math.round((on ? 0.2 + (r() + 0.5) * 0.6 : 0.1 + (r() + 0.5) * 0.5) * rate); }
    out[i] = on ? r() * 0.6 : 0;
  }
  return out;
}

/** Two mics in one room: each hears its person loud and the other faintly, with its own hiss. */
function room(sec, seed) {
  const a = voice(sec, seed), b = voice(sec, seed + 99), ra = rnd(seed + 7), rb = rnd(seed + 8);
  const micA = a.map((v, i) => v + 0.15 * b[i] + 0.01 * ra()), micB = b.map((v, i) => v + 0.15 * a[i] + 0.01 * rb());
  return { micA, micB };
}

test('the FFT matches a plain DFT and comes back with the inverse', () => {
  const n = 16, re = new Float64Array(n), im = new Float64Array(n), r = rnd(1);
  for (let i = 0; i < n; i++) { re[i] = r(); im[i] = r(); }
  const r0 = Float64Array.from(re), i0 = Float64Array.from(im);
  fft(re, im);
  for (let k = 0; k < n; k++) {
    let sr = 0, si = 0;
    for (let t = 0; t < n; t++) { const a = (-2 * Math.PI * k * t) / n; sr += r0[t] * Math.cos(a) - i0[t] * Math.sin(a); si += r0[t] * Math.sin(a) + i0[t] * Math.cos(a); }
    assert.ok(Math.abs(sr - re[k]) < 1e-9 && Math.abs(si - im[k]) < 1e-9, `bin ${k}`);
  }
  fft(re, im, true);
  for (let i = 0; i < n; i++) assert.ok(Math.abs(re[i] - r0[i]) < 1e-12 && Math.abs(im[i] - i0[i]) < 1e-12);
  assert.throws(() => fft(new Float64Array(12), new Float64Array(12)));
});

test('a podcast: the second mic started 7.3 s later is placed exactly', () => {
  const { micA, micB } = room(90, 3), d = 7.3, cut = Math.round(d * SYNC_RATE);
  // The second camera starts recording 7.3 s after the first: its sound at u is the room at u + 7.3.
  const other = micB.slice(cut);
  const m = matchWaves(micA, other, SYNC_RATE);
  assert.ok(!('error' in m), JSON.stringify(m));
  assert.ok(Math.abs(m.offsetSec - d) < 0.001, `found ${m.offsetSec}`);
  assert.ok(m.sure > 0.8, `sure ${m.sure}`);
  assert.ok(m.checked >= 2 && m.agree === m.checked);
});

test('started earlier: a negative place; the same start: 0', () => {
  const { micA, micB } = room(60, 11);
  const early = new Float32Array(Math.round(4.25 * SYNC_RATE) + micB.length);
  early.set(micB, Math.round(4.25 * SYNC_RATE));
  const m = matchWaves(micA, early, SYNC_RATE);
  assert.ok(Math.abs(m.offsetSec + 4.25) < 0.001, `found ${m.offsetSec}`);
  const same = matchWaves(micA, micB, SYNC_RATE);
  assert.ok(Math.abs(same.offsetSec) < 0.001, `found ${same.offsetSec}`);
});

test('two different recordings: nothing is matched', () => {
  const a = room(40, 21).micA, b = room(40, 500).micB;
  const m = matchWaves(a, b, SYNC_RATE);
  assert.ok('error' in m, `should not match, got ${JSON.stringify(m)}`);
});

test('too short to match', () => {
  assert.deepEqual(matchWaves(new Float32Array(SYNC_RATE), new Float32Array(SYNC_RATE), SYNC_RATE), { error: 'too-short' });
});

test('a sound that repeats (music under the voices) is not placed one repeat off', () => {
  const sec = 80, loop = voice(11.8, 42), { micA, micB } = room(sec, 77);
  // The same music bar every 11.8 s under both mics, louder than the voices.
  for (let i = 0; i < micA.length; i++) { const m = loop[i % loop.length]; micA[i] = 0.4 * micA[i] + m; micB[i] = 0.4 * micB[i] + m; }
  const d = 11.124, other = micB.slice(Math.round(d * SYNC_RATE));
  const m = matchWaves(micA, other, SYNC_RATE);
  assert.ok(!('error' in m), JSON.stringify(m));
  assert.ok(Math.abs(m.offsetSec - d) < 0.001, `found ${m.offsetSec}`);
});
