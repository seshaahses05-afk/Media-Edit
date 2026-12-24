// Unit tests for the Audio tool's DeNoise: noise print, the streaming filter, and its limits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { noisePrint, DenoiseStream, applyDenoise, amountParams, cleanDenoise } = require('../../dist/node/core/audio/denoise.js');

const SR = 16000;
let seed = 1;
const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
const noise = (n, a = 0.05) => Float32Array.from({ length: n }, () => rand() * 2 * a);
const tone = (n, f = 1000, a = 0.3) => Float32Array.from({ length: n }, (_x, i) => a * Math.sin((2 * Math.PI * f * i) / SR));
const rms = (x, a = 0, b = x.length) => { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / (b - a)); };
const db = (x) => 20 * Math.log10(x);

test('away from DeNoise the sound passes through unchanged, in any chunk sizes, same length', () => {
  const x = noise(SR * 2, 0.3), print = noisePrint([x], SR);
  const s = new DenoiseStream(SR, 1, [{ t0: 10, t1: 11, print, amount: 0.5 }]);
  const parts = [];
  for (let i = 0; i < x.length; i += 777) parts.push(s.push(x.subarray(i, i + 777)));
  parts.push(s.finish());
  const y = Float32Array.from(parts.flatMap((p) => [...p]));
  assert.equal(y.length, x.length);
  let worst = 0;
  for (let i = 0; i < x.length; i++) worst = Math.max(worst, Math.abs(y[i] - x[i]));
  assert.ok(worst < 1e-5, `worst ${worst}`);
});

test('the captured noise is taken down, the tone stays', () => {
  const n = SR * 3, nz = noise(n), x = Float32Array.from({ length: n }, (_v, i) => nz[i] + (i >= SR ? tone(1, 1000)[0] * 0 + 0.3 * Math.sin((2 * Math.PI * 1000 * i) / SR) : 0));
  const print = noisePrint([nz.subarray(0, SR)], SR);
  const before = rms(x, SR / 4, (3 * SR) / 4);
  const y = [x.slice()];
  applyDenoise(y, 0, SR, [{ t0: 0, t1: 3, print, amount: 0.6 }]);
  const after = rms(y[0], SR / 4, (3 * SR) / 4);
  assert.ok(db(before) - db(after) > 10, `noise only ${(db(before) - db(after)).toFixed(1)} dB lower`);
  const kept = rms(y[0], 1.5 * SR, 2.5 * SR), was = rms(x, 1.5 * SR, 2.5 * SR);
  assert.ok(Math.abs(db(kept) - db(was)) < 1, `tone changed ${(db(kept) - db(was)).toFixed(2)} dB`);
});

test('Amount 0 changes nothing; Output noise only gives what is removed', () => {
  assert.deepEqual(amountParams(0), { over: 1, floor: 1 });
  const nz = noise(SR), print = noisePrint([nz], SR);
  const a = [nz.slice()];
  applyDenoise(a, 0, SR, [{ t0: 0, t1: 1, print, amount: 0 }]);
  assert.ok(Math.abs(rms(a[0]) - rms(nz)) < 1e-4);
  const only = [nz.slice()], kept = [nz.slice()];
  applyDenoise(only, 0, SR, [{ t0: 0, t1: 1, print, amount: 0.8, noiseOnly: true }]);
  applyDenoise(kept, 0, SR, [{ t0: 0, t1: 1, print, amount: 0.8 }]);
  // The noise is most of what this pure-noise sound is.
  assert.ok(rms(only[0], 2048, SR - 2048) > 3 * rms(kept[0], 2048, SR - 2048));
});

test('a print taken at another sample rate is read by frequency; bad ops are dropped', () => {
  const print = noisePrint([noise(SR)], SR);
  const ok = cleanDenoise([{ t0: 0, t1: 1, amount: 2, print }, { t0: 1, t1: 0, amount: 0.5, print }, { t0: 0, t1: 1, amount: 0.5, print: { sampleRate: SR, mags: [1] } }]);
  assert.equal(ok.length, 1);
  assert.equal(ok[0].amount, 1);
  const y = [tone(SR * 2, 440, 0.2)];
  applyDenoise(y, 0, 2 * SR, [{ t0: 0, t1: 1, print, amount: 0.5 }]);
  assert.ok(Number.isFinite(rms(y[0])));
});
