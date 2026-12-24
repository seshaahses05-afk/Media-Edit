// Unit tests for the better DeNoise: Full takes the captured noise to (near) nothing, a voice-like tone
// stays, the reduction curve spares frequencies, a swinging (crowd-like) noise is handled, prints can be added to.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { noisePrint, applyDenoise, mergePrints, cleanDenoise, curveAt, CURVE_HZ } = require('../../dist/node/core/audio/denoise.js');

const SR = 16000;
let seed = 7;
const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
const noise = (n, a = 0.05) => Float32Array.from({ length: n }, () => rand() * 2 * a);
const rms = (x, a = 0, b = x.length) => { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / (b - a)); };
const db = (x) => 20 * Math.log10(Math.max(1e-12, x));
const v2 = (print, o = {}) => ({ t0: 0, t1: 100, print, amount: 1, reduceDb: null, ...o });

test('Full: the captured noise goes to (near) nothing', () => {
  const nz = noise(SR * 3), print = noisePrint([nz.subarray(0, SR)], SR);
  const y = [nz.slice()];
  applyDenoise(y, 0, SR, [v2(print)]);
  const drop = db(rms(nz, SR, 2 * SR)) - db(rms(y[0], SR, 2 * SR));
  assert.ok(drop > 30, `only ${drop.toFixed(1)} dB lower`);
});

test('Full: a voice-like tone over the noise stays, the noise between goes', () => {
  const n = SR * 4, nz = noise(n);
  const x = Float32Array.from({ length: n }, (_v, i) => nz[i] + (i >= 2 * SR ? 0.3 * Math.sin((2 * Math.PI * 700 * i) / SR) : 0));
  const print = noisePrint([nz.subarray(0, SR)], SR);
  const y = [x.slice()];
  applyDenoise(y, 0, SR, [v2(print)]);
  const kept = db(rms(y[0], 2.5 * SR, 3.5 * SR)) - db(rms(x, 2.5 * SR, 3.5 * SR));
  assert.ok(Math.abs(kept) < 1.5, `tone changed ${kept.toFixed(2)} dB`);
  assert.ok(db(rms(x, SR, 1.8 * SR)) - db(rms(y[0], SR, 1.8 * SR)) > 25);
});

test('Reduce by limits how far it goes; the curve at 0 spares those frequencies', () => {
  const nz = noise(SR * 3), print = noisePrint([nz.subarray(0, SR)], SR);
  const lim = [nz.slice()];
  applyDenoise(lim, 0, SR, [v2(print, { reduceDb: 12 })]);
  const drop = db(rms(nz, SR, 2 * SR)) - db(rms(lim[0], SR, 2 * SR));
  assert.ok(drop > 9 && drop < 15, `Reduce by 12 dB took ${drop.toFixed(1)} dB`);
  const spared = [nz.slice()];
  applyDenoise(spared, 0, SR, [v2(print, { curve: CURVE_HZ.map(() => 0) })]);
  assert.ok(Math.abs(db(rms(spared[0], SR, 2 * SR)) - db(rms(nz, SR, 2 * SR))) < 0.5);
  assert.equal(curveAt([0, 0, 0, 0, 1, 1, 1, 1, 1], 1000), 1);
  assert.ok(Math.abs(curveAt([0, 0, 0, 0, 0, 1, 1, 1, 1], Math.sqrt(1000 * 2000)) - 0.5) < 1e-9);
});

test('A swinging (crowd-like) noise is taken down further with what the print learnt about its swing', () => {
  const n = SR * 4, base = noise(n, 0.08);
  const nz = Float32Array.from(base, (v, i) => v * (0.35 + 0.65 * Math.abs(Math.sin((2 * Math.PI * 2.3 * i) / SR))));
  const full = noisePrint([nz.subarray(0, 2 * SR)], SR), plain = { sampleRate: SR, mags: full.mags };
  const a = [nz.slice()], b = [nz.slice()];
  applyDenoise(a, 0, SR, [v2(full)]);
  applyDenoise(b, 0, SR, [v2(plain)]);
  assert.ok(rms(a[0], 2 * SR, 4 * SR) < rms(b[0], 2 * SR, 4 * SR), 'the swing should help');
  assert.ok(db(rms(nz, 2 * SR, 4 * SR)) - db(rms(a[0], 2 * SR, 4 * SR)) > 20);
});

test('Add to Noise Print: two stretches make one print, by how much each is', () => {
  const p1 = noisePrint([noise(SR, 0.05)], SR), p2 = noisePrint([noise(SR * 3, 0.05)], SR);
  const m = mergePrints(p1, p2);
  assert.equal(m.frames, p1.frames + p2.frames);
  assert.ok(Math.abs(m.seconds - 4) < 1e-9);
  const k = 100, want = Math.sqrt((p1.frames * p1.mags[k] ** 2 + p2.frames * p2.mags[k] ** 2) / (p1.frames + p2.frames));
  assert.ok(Math.abs(m.mags[k] - want) < 1e-9);
});

test('Saving keeps Full, Reduce by and the curve; old ops stay old', () => {
  const print = noisePrint([noise(SR)], SR);
  const [full, lim, old] = cleanDenoise([v2(print, { curve: CURVE_HZ.map(() => 0.5) }), v2(print, { reduceDb: 18 }), { t0: 0, t1: 1, print, amount: 0.4 }]);
  assert.equal(full.reduceDb, null);
  assert.deepEqual(full.curve, CURVE_HZ.map(() => 0.5));
  assert.ok(Array.isArray(full.print.mean));
  assert.equal(lim.reduceDb, 18);
  assert.equal(old.reduceDb, undefined);
});
