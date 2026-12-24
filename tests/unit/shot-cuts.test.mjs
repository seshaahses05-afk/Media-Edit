// Unit tests for Scene detect: camera cuts found from made-up frames, very short shots too — and
// pans, shakes, flashes, fast action and a cut too soon after another left out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { ShotFinder, shotsOf, nextShot, alignedDiff } = require('../../dist/node/core/scene/shot-cuts.js');

const W = 64, H = 36, FPS = 10;
/** A textured picture (shot `seed`), moved `dx` pixels, with brightness added. */
function frame(seed, dx = 0, add = 0) {
  const data = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const X = x + dx;
    const v = seed === 1 ? 40 + ((X * 7 + y * 3) % 50) + (Math.floor(X / 8) % 2) * 60
      : seed === 2 ? 150 + ((X * 13 + y * 11) % 70) - (y > 18 ? 90 : 0)
      : 20 + ((X * 5 + y * 17) % 200);
    data[y * W + x] = Math.max(0, Math.min(255, v + add));
  }
  return { w: W, h: H, data };
}
function run(frames) {
  const f = new ShotFinder(FPS);
  for (const fr of frames) f.push(fr);
  return f.finish();
}
const repeat = (n, make) => Array.from({ length: n }, (_x, i) => make(i));

test('A cut from one shot to another is found where the new shot starts', () => {
  const cuts = run([...repeat(30, () => frame(1)), ...repeat(30, () => frame(2))]);
  assert.deepEqual(cuts, [3]);
});

test('Several shots: every cut', () => {
  const cuts = run([...repeat(25, () => frame(1)), ...repeat(40, () => frame(2)), ...repeat(30, () => frame(3)), ...repeat(20, () => frame(1))]);
  assert.deepEqual(cuts, [2.5, 6.5, 9.5]);
});

test('A slow pan and a small shake are not cuts', () => {
  assert.deepEqual(run(repeat(60, (i) => frame(1, i % 2 ? 1 : 0))), []);
  assert.deepEqual(run(repeat(60, (i) => frame(3, Math.floor(i / 3)))), []);
});

test('A camera flash (one bright frame, then the same picture) is not a cut', () => {
  const frames = repeat(50, () => frame(1));
  frames[20] = frame(1, 0, 150);
  assert.deepEqual(run(frames), []);
  // Two bright frames, and a flash just before a real cut.
  const two = repeat(50, () => frame(1));
  two[20] = frame(1, 0, 150); two[21] = frame(1, 0, 140);
  assert.deepEqual(run(two), []);
  const then = [...repeat(30, () => frame(1)), frame(1, 0, 150), ...repeat(30, () => frame(2))];
  assert.equal(run(then).length, 1);
});

test('A shot only a few frames long is found', () => {
  assert.deepEqual(run([...repeat(30, () => frame(1)), ...repeat(4, () => frame(2)), ...repeat(30, () => frame(3))]), [3, 3.4]);
});

test('Two jumps closer than the shortest shot keep one cut', () => {
  const cuts = run([...repeat(30, () => frame(1)), ...repeat(2, () => frame(2)), ...repeat(30, () => frame(3))]);
  assert.equal(cuts.length, 1);
});

test('Two shots of the same brightness spread but another picture are a cut', () => {
  const swapped = (seed) => { const f = frame(seed), data = new Uint8Array(f.data.length); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data[y * W + x] = f.data[(H - 1 - y) * W + (W - 1 - x)]; return { w: W, h: H, data }; };
  assert.deepEqual(run([...repeat(30, () => frame(2)), ...repeat(30, () => swapped(2))]), [3]);
});

test('Colour frames: shots of the same brightness but other colours are a cut', () => {
  const col = (r, g, b) => { const data = new Uint8Array(W * H * 3); for (let i = 0; i < W * H; i++) { const t = (i % 7) * 3; data[i * 3] = r + t; data[i * 3 + 1] = g + t; data[i * 3 + 2] = b + t; } return { w: W, h: H, data }; };
  assert.deepEqual(run([...repeat(30, () => col(200, 60, 60)), ...repeat(30, () => col(60, 200, 60))]), [3]);
});

test('Fast action, changing a lot on every frame, is not a cut', () => {
  assert.deepEqual(run(repeat(80, (i) => frame(i % 2 ? 1 : 2))), []);
});

test('The same picture: no difference; another shot: a big one', () => {
  assert.equal(alignedDiff(frame(1), frame(1)), 0);
  assert.equal(alignedDiff(frame(1), frame(1, 1)), 0);
  assert.ok(alignedDiff(frame(1), frame(2)) > 0.2);
});

test('Shots between the cuts, and going shot to shot', () => {
  assert.deepEqual(shotsOf([2.5, 6.5], 10), [{ from: 0, to: 2.5 }, { from: 2.5, to: 6.5 }, { from: 6.5, to: 10 }]);
  assert.deepEqual(shotsOf([], 4), [{ from: 0, to: 4 }]);
  assert.equal(nextShot([2.5, 6.5], 0, 1), 2.5);
  assert.equal(nextShot([2.5, 6.5], 2.5, 1), 6.5);
  assert.equal(nextShot([2.5, 6.5], 7, 1), null);
  assert.equal(nextShot([2.5, 6.5], 6.5, -1), 2.5);
  assert.equal(nextShot([2.5, 6.5], 1, -1), 0);
  assert.equal(nextShot([2.5, 6.5], 0, -1), null);
});
