// Unit tests for cutting time out of the Video edit timeline: clips, links' pieces, ranges.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { cutClips, cutRange, timeAfter, mergeSpans } = require('../../dist/node/core/edit/cut-time.js');

const clip = (id, start, length, offset = 0, extra = {}) => ({ id, start, length, offset, track: 0, ...extra });
const view = (cs) => cs.map((c) => `${c.id}:${c.start}+${c.length}@${c.offset}`);

test('a clip spanning two cuts becomes three pieces, closed up; its fades stay at its ends', () => {
  let n = 100;
  const out = cutClips([clip(1, 0, 10, 0, { fadeIn: 1, fadeOut: 2 })], [{ start: 2, end: 3 }, { start: 6, end: 8 }], () => ++n);
  assert.deepEqual(view(out), ['1:0+2@0', '101:2+3@3', '102:5+2@8']);
  assert.deepEqual(out.map((c) => [c.fadeIn, c.fadeOut]), [[1, 0], [0, 0], [0, 2]]);
});

test('clips after a cut move earlier; a clip wholly inside a cut goes; a photo keeps its place in itself', () => {
  const out = cutClips([clip(1, 12, 3), clip(2, 4, 1), clip(3, 0, 6, 0, { image: true })], [{ start: 3, end: 6 }], () => 9);
  assert.deepEqual(view(out), ['1:9+3@0', '3:0+3@0']);
});

test('times and ranges after the cuts', () => {
  const cuts = mergeSpans([{ start: 6, end: 8 }, { start: 2, end: 3 }, { start: 7.5, end: 9 }]);
  assert.deepEqual(cuts, [{ start: 2, end: 3 }, { start: 6, end: 9 }]);
  assert.equal(timeAfter(10, cuts), 6);
  assert.equal(timeAfter(2.5, cuts), 2);
  assert.deepEqual(cutRange(1, 10, cuts), [1, 6]);
  assert.equal(cutRange(6.5, 8.5, cuts), null);
});
