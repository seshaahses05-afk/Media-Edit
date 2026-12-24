// Unit tests for Split screen's Speaker layout: one person full screen, whoever is talking.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { speakerCuts } = require('../../dist/node/core/multicam/speaker-cuts.js');

// Moments are 0.1 s each. A = person 0, B = person 1, AB = both, _ = nobody.
const seq = (...parts) => parts.flatMap(([who, sec]) => Array.from({ length: Math.round(sec * 10) }, () => who));
const A = [0], B = [1], AB = [0, 1], _ = [];
const view = (shots) => shots.map((s) => `${s.cams[0]}:${s.from}-${s.to}`);

test('Whoever talks is full screen; the shot changes when the other one talks', () => {
  const shots = speakerCuts(seq([A, 5], [B, 4], [A, 3]), 0, [10, 20]);
  assert.deepEqual(view(shots), ['10:0-5', '20:5-9', '10:9-12']);
});

test('Both talking: the one on screen stays', () => {
  const shots = speakerCuts(seq([A, 4], [AB, 3], [B, 4]), 0, [10, 20]);
  assert.deepEqual(view(shots), ['10:0-7', '20:7-11']);
});

test('A pause keeps the last speaker; silence at the start shows the first speaker', () => {
  const shots = speakerCuts(seq([_, 2], [B, 3], [_, 3], [B, 2], [A, 4]), 0, [10, 20]);
  assert.deepEqual(view(shots), ['20:0-10', '10:10-14']);
});

test('A quick "yes" from the other person (under 2 s) does not switch', () => {
  const shots = speakerCuts(seq([A, 6], [B, 0.6], [A, 6]), 0, [10, 20]);
  assert.deepEqual(view(shots), ['10:0-12.6']);
});

test('Nobody talks: the first person the whole time; times start at the In', () => {
  assert.deepEqual(view(speakerCuts(seq([_, 5]), 100, [10, 20])), ['10:100-105']);
  assert.deepEqual(speakerCuts([], 0, [10, 20]), []);
});

test('Three people work the same way', () => {
  const shots = speakerCuts(seq([A, 3], [B, 3], [[2], 3]), 0, [10, 20, 30]);
  assert.deepEqual(view(shots), ['10:0-3', '20:3-6', '30:6-9']);
});
