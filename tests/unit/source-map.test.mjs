// Tests for the editor's two clocks (step 2): video seconds ↔ reel seconds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { reelSpans, sourceAt } = require('../../dist/node/core/reel/source-map.js');

// Video 20–30 s at 2×, then a photo for 3 s, then video 0–5 s at normal speed (parts reordered).
const parts = [{ id: 1, start: 20, end: 30, speed: 2 }, { id: 2, start: 0, end: 3, speed: 1, src: 'P.jpg', image: true }, { id: 3, start: 0, end: 5, speed: 1 }];

test('a stretch of the video shows where its parts are in the reel', () => {
  // Video 22–26 s is in part 1: reel (22−20)/2 = 1 s, lasting 2 s, at 2×.
  assert.deepEqual(reelSpans(parts, 22, 26), [{ at: 1, len: 2, src: 22, speed: 2, part: 0 }]);
  // Video 3–25 s: the start of part 1, and the end of part 3 (which starts at reel 5 + 3 = 8 s; video 3 s is 3 s in).
  assert.deepEqual(reelSpans(parts, 3, 25).map((s) => [s.part, s.at, s.len]), [[0, 0, 2.5], [2, 11, 2]]);
  assert.deepEqual(reelSpans(parts, 10, 15), [], 'not in the reel');
});

test('reel time back to video time; nothing inside an added photo', () => {
  assert.deepEqual(sourceAt(parts, 1), { t: 22, speed: 2 });
  assert.equal(sourceAt(parts, 6), null);
  assert.deepEqual(sourceAt(parts, 9), { t: 1, speed: 1 });
  assert.equal(sourceAt(parts, 20), null);
});
