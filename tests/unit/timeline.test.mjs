// Unit tests for cutting time out of a sound: screen ↔ file times and dropping cut samples.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { mergeCuts, cutTotal, toOrig, toCur, cutAt, CutFilter } = require('../../dist/node/core/audio/timeline.js');

test('cuts join, and times map both ways', () => {
  const cuts = mergeCuts([[5, 6], [2, 3], [2.5, 3.5]]);
  assert.deepEqual(cuts, [[2, 3.5], [5, 6]]);
  assert.equal(cutTotal(cuts), 2.5);
  assert.equal(toOrig(1, cuts), 1);
  assert.equal(toOrig(2, cuts), 3.5);
  assert.equal(toOrig(3, cuts), 4.5);
  assert.equal(toOrig(3.5, cuts), 6);
  for (const o of [0, 1.9, 3.5, 4.2, 6, 9]) assert.ok(Math.abs(toOrig(toCur(o, cuts), cuts) - o) < 1e-9, String(o));
  assert.equal(toCur(2.7, cuts), 2);
  assert.deepEqual(cutAt(5.5, cuts), [5, 6]);
  assert.equal(cutAt(6, cuts), null);
});

test('saving drops exactly the cut samples, across chunk edges', () => {
  const f = new CutFilter([[0.002, 0.004], [0.009, 0.01]], 1000, 2);
  const all = Float32Array.from({ length: 24 }, (_x, i) => Math.floor(i / 2));
  const out = [...f.push(all.subarray(0, 6)), ...f.push(all.subarray(6, 14)), ...f.push(all.subarray(14))];
  assert.deepEqual(out.filter((_x, i) => i % 2 === 0), [0, 1, 4, 5, 6, 7, 8, 10, 11]);
});
