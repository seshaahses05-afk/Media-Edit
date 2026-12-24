// Unit tests for Auto Reframe · follow person: reading the detector's output, and turning the
// people found into a smooth path of keyframes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { anchors, decode, letterbox, toSource, toInput, ANCHOR_COUNT, DETECT_SIZE } = require('../../dist/node/core/reframe/auto-person/detect.js');
const { buildAutoPath, simplify, smoothPath } = require('../../dist/node/core/reframe/auto-person/path.js');

test('detector anchors: 2254 spots, centres inside the picture', () => {
  const a = anchors();
  assert.equal(a.length, ANCHOR_COUNT * 2);
  assert.ok(a.every((v) => v > 0 && v < 1));
  assert.ok(Math.abs(a[0] - 0.5 / 28) < 1e-6 && Math.abs(a[1] - 0.5 / 28) < 1e-6);
});

test('decode: a confident spot gives a person around the shoulders; weak spots and repeats are dropped', () => {
  const scores = new Float32Array(ANCHOR_COUNT).fill(-10);
  const raw = new Float32Array(ANCHOR_COUNT * 12);
  const a = anchors();
  const put = (i, score, shoulder, edge) => {
    scores[i] = score;
    raw.set([0, -20, 44.8, 44.8, 0, 60, 0, -60, shoulder[0], shoulder[1], edge[0], edge[1]], i * 12);
  };
  put(800, 3, [0, 0], [0, -30]);
  put(801, 2, [1, 0], [0, -30]);   // same person, a little less sure: removed
  put(100, -3, [0, 0], [0, -30]);  // too unsure
  const found = decode(scores, raw);
  assert.equal(found.length, 1);
  const p = found[0];
  assert.ok(Math.abs(p.w - 60 / DETECT_SIZE) < 1e-6 && Math.abs(p.x + p.w / 2 - a[1600]) < 1e-6);
  assert.ok(p.fy < p.y + p.h / 2, 'face above the shoulders');
});

test('letterbox: a wide picture sits in the middle of the square, and boxes map back to it', () => {
  assert.deepEqual(letterbox(224, 126), { scale: 1, left: 0, top: 49 });
  const b = toSource({ x: 0.25, y: (49 + 63 - 10) / 224, w: 0.5, h: 20 / 224, fx: 0.5, fy: (49 + 63) / 224, score: 1 }, 224, 126);
  assert.ok(Math.abs(b.x - 0.25) < 1e-6 && Math.abs(b.fy - 0.5) < 1e-6 && Math.abs(b.h - 20 / 126) < 1e-6);
  const input = toInput(new Uint8Array(224 * 126 * 3).fill(255), 224, 126);
  assert.equal(input[0], -1);
  assert.equal(input[60 * 224], 1);
});

const person = (cx, size = 0.3) => ({ x: cx - size / 2, y: 0.2, w: size, h: size * 1.7, fx: cx, fy: 0.3, score: 0.9 });
const opts = { vw: 1920, vh: 1080, W: 1080, H: 1920, zoom: 100, keepBoth: true, smooth: 50 };

test('one person walking across: the frame follows smoothly, with few keyframes', () => {
  const samples = Array.from({ length: 31 }, (_x, i) => ({ t: i / 3, people: [person(0.2 + (0.6 * i) / 30)] }));
  const { keys, gaps } = buildAutoPath(samples, opts);
  assert.equal(gaps.length, 0);
  assert.ok(keys.length >= 2 && keys.length < 12, `${keys.length} keys`);
  assert.ok(keys[0].x < keys[keys.length - 1].x);
  for (let i = 1; i < keys.length; i++) assert.ok(keys[i].x >= keys[i - 1].x - 0.01, 'never moves backwards');
});

test('two people close together are both kept; far apart, the main person is followed', () => {
  const close = buildAutoPath([{ t: 0, people: [person(0.45, 0.12), person(0.6, 0.1)] }, { t: 1, people: [person(0.45, 0.12), person(0.6, 0.1)] }], opts);
  const main = buildAutoPath([{ t: 0, people: [person(0.45, 0.12)] }, { t: 1, people: [person(0.45, 0.12)] }], opts);
  assert.ok(close.keys[0].x > main.keys[0].x, 'moved towards the second person');
  const far = buildAutoPath([{ t: 0, people: [person(0.1, 0.2), person(0.9, 0.12)] }, { t: 1, people: [person(0.1, 0.2), person(0.9, 0.12)] }], opts);
  assert.ok(far.keys[0].x < 20, `follows the bigger person on the left (${far.keys[0].x})`);
  const only = buildAutoPath([{ t: 0, people: [person(0.45, 0.12), person(0.6, 0.1)] }], { ...opts, keepBoth: false });
  assert.ok(Math.abs(only.keys[0].x - main.keys[0].x) < 0.01);
});

test('nobody found: the frame holds its place and the part is marked', () => {
  const samples = Array.from({ length: 30 }, (_x, i) => ({ t: i / 3, people: i >= 9 && i < 18 ? [] : [person(0.7)] }));
  const { keys, gaps } = buildAutoPath(samples, opts);
  assert.deepEqual(gaps, [{ from: 3, to: 6 }]);
  assert.ok(keys.every((k) => Math.abs(k.x - keys[0].x) < 0.01));
});

test('smoothing ignores small shakes; simplify keeps only real bends', () => {
  const shaky = Array.from({ length: 40 }, (_x, i) => 50 + (i % 2 ? 1.5 : -1.5));
  assert.ok(smoothPath(shaky, 50, 3).every((v) => Math.abs(v - 48.5) < 1e-9));
  const pts = [{ t: 0, x: 0, y: 50 }, { t: 1, x: 10, y: 50 }, { t: 2, x: 20, y: 50 }, { t: 3, x: 20, y: 50 }];
  assert.deepEqual(simplify(pts, 1).map((p) => p.t), [0, 2, 3]);
});
