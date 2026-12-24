// Unit tests for the Audio tool's Copy / Paste stream and the chain of changes used when saving.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { PasteStream, lengthAfter } = require('../../dist/node/core/audio/paste.js');
const { SoundChain } = require('../../dist/node/core/audio/sound-chain.js');

const SR = 10;
const ramp = (n) => Float32Array.from({ length: n }, (_x, i) => i);
const run = (s, x, step = 3) => { const out = []; for (let i = 0; i < x.length; i += step) out.push(...s.push(x.subarray(i, i + step)).flatMap((c) => [...c])); out.push(...s.finish().flatMap((c) => [...c])); return out; };

test('Copy keeps only the stretch', () => {
  assert.deepEqual(run(new PasteStream(SR, 1, { kind: 'range', from: 0.4, to: 0.7 }), ramp(20)), [4, 5, 6]);
});

test('Paste puts the copied sound in at the point, the rest moves later; also at the very end', () => {
  const clip = Float32Array.from([-1, -2]);
  assert.deepEqual(run(new PasteStream(SR, 1, { kind: 'insert', at: 0.5 }, clip), ramp(8)), [0, 1, 2, 3, 4, -1, -2, 5, 6, 7]);
  assert.deepEqual(run(new PasteStream(SR, 1, { kind: 'insert', at: 0.8 }, clip), ramp(8)), [0, 1, 2, 3, 4, 5, 6, 7, -1, -2]);
  assert.equal(lengthAfter({ kind: 'insert', at: 1 }, 10, 2), 12);
});

test('in a video Paste writes over the sound there; Mix Paste adds it at its volume; stereo stays in step', () => {
  const clip = Float32Array.from([10, 20]);
  assert.deepEqual(run(new PasteStream(SR, 1, { kind: 'replace', at: 0.6 }, clip), ramp(8)), [0, 1, 2, 3, 4, 5, 10, 20]);
  assert.deepEqual(run(new PasteStream(SR, 1, { kind: 'mix', at: 0.2, gain: 0.5 }, clip), ramp(5)), [0, 1, 7, 13, 4]);
  const st = Float32Array.from([0, 0, 1, 1, 2, 2, 3, 3]), c2 = Float32Array.from([9, 8]);
  assert.deepEqual(run(new PasteStream(SR, 2, { kind: 'insert', at: 0.1 }, c2), st, 4), [0, 0, 9, 8, 1, 1, 2, 2, 3, 3]);
});

test('the chain: cut-out time first, then the paste on the time after the cuts', () => {
  const chain = new SoundChain(SR, 1, { edits: [], denoise: [], cuts: [[0.2, 0.4]], paste: { op: { kind: 'insert', at: 0.3 }, clip: Float32Array.from([-5]) } });
  assert.deepEqual(run(chain, ramp(8), 2), [0, 1, 4, -5, 5, 6, 7]);
});

test('Reverse plays a stretch backwards; the rest and the length stay; stereo frames keep their channels', () => {
  assert.deepEqual(run(new PasteStream(SR, 1, { kind: 'reverse', from: 0.2, to: 0.6 }), ramp(8)), [0, 1, 5, 4, 3, 2, 6, 7]);
  // A stretch to the end, in any chunk sizes.
  assert.deepEqual(run(new PasteStream(SR, 1, { kind: 'reverse', from: 0.5, to: 5 }), ramp(8), 2), [0, 1, 2, 3, 4, 7, 6, 5]);
  const st = Float32Array.from([0, 10, 1, 11, 2, 12, 3, 13]);
  assert.deepEqual(run(new PasteStream(SR, 2, { kind: 'reverse', from: 0, to: 0.4 }), st, 4), [3, 13, 2, 12, 1, 11, 0, 10]);
  assert.equal(lengthAfter({ kind: 'reverse', from: 0, to: 1 }, 10, 0), 10);
});
