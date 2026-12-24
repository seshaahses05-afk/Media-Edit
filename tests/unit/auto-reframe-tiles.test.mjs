// Unit tests for Auto Reframe looking at each frame whole and in squares.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { tilesFor, cropShrink, regionToFrame, plausible, joinFound } = require('../../dist/node/core/reframe/auto-person/tiles.js');

test('the whole frame, then 3 overlapping full-height squares for 16:9 (along the height for a phone video)', () => {
  const t = tilesFor(672, 378);
  assert.equal(t.length, 4);
  assert.deepEqual(t[0], { x: 0, y: 0, w: 672, h: 378 });
  assert.deepEqual(t.slice(1).map((r) => [r.x, r.w, r.h]), [[0, 378, 378], [147, 378, 378], [294, 378, 378]]);
  const v = tilesFor(378, 672);
  assert.deepEqual(v.slice(1).map((r) => [r.y, r.h]), [[0, 378], [147, 378], [294, 378]]);
  assert.equal(tilesFor(500, 480).length, 1, 'nearly square: whole only');
});

test('a square is cut out and shrunk to 224 by averaging', () => {
  const w = 672, h = 378, rgb = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rgb.set(x < 336 ? [200, 0, 0] : [0, 0, 200], (y * w + x) * 3);
  const s = cropShrink(rgb, w, { x: 294, y: 0, w: 378, h: 378 }, 224);
  assert.equal(s.w, 224); assert.equal(s.h, 224);
  assert.deepEqual([...s.rgb.slice(0, 3)], [200, 0, 0], 'left edge of the square is still red');
  assert.deepEqual([...s.rgb.slice((223) * 3, 224 * 3)], [0, 0, 200], 'right edge is blue');
});

test('a person found in a square lands in the right place of the whole frame', () => {
  const b = regionToFrame({ x: 0.5, y: 0.25, w: 0.1, h: 0.1, fx: 0.55, fy: 0.3, score: 0.9 }, { x: 294, y: 0, w: 378, h: 378 }, 672, 378);
  assert.ok(Math.abs(b.x - (294 + 189) / 672) < 1e-9);
  assert.ok(Math.abs(b.w - 37.8 / 672) < 1e-9);
  assert.ok(Math.abs(b.fy - 0.3) < 1e-9);
});

test('a "person" whose face is outside their body (a pole) is left out; one person found twice is kept once', () => {
  assert.equal(plausible({ x: 0.4572, y: 0.161, w: 0.0276, h: 0.049, fx: 0.3982, fy: 0.2, score: 1 }), false);
  assert.equal(plausible({ x: 0.5292, y: 0.139, w: 0.3272, h: 0.5818, fx: 0.6916, fy: 0.3949, score: 0.84 }), true);
  const a = { x: 0.40, y: 0.2, w: 0.1, h: 0.17, fx: 0.45, fy: 0.25, score: 0.8 };
  const again = { x: 0.405, y: 0.21, w: 0.09, h: 0.16, fx: 0.452, fy: 0.255, score: 0.95 };
  const other = { x: 0.7, y: 0.2, w: 0.1, h: 0.17, fx: 0.75, fy: 0.25, score: 0.7 };
  const j = joinFound([a, again, other]);
  assert.equal(j.length, 2);
  assert.equal(j[0].score, 0.95, 'the surer one kept');
});
