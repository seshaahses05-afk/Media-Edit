// Unit tests for Snapshot all and markers: which frames, in what order, and their names.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { snapshotPoints, snapshotNames, seekTimeOf, onFrame, toggleMarker } = require('../../dist/node/core/edit/snapshot-plan.js');

const FPS = 25;
const whole = [{ start: 0, offset: 0, length: 100 }];
const spans = [{ from: 0, to: 10 }, { from: 10, to: 20 }];
const pick = (o) => ({ clips: true, markers: true, which: 'in', ...o });
const frames = (r) => r.points.map((p) => p.frame);

test('First frame of each clip', () => {
  assert.deepEqual(frames(snapshotPoints(spans, [], whole, FPS, pick())), [0, 250]);
});

test('First and last: the last is the frame before the clip ends', () => {
  assert.deepEqual(frames(snapshotPoints(spans, [], whole, FPS, pick({ which: 'both' }))), [0, 249, 250, 499]);
});

test('Middle of each clip', () => {
  assert.deepEqual(frames(snapshotPoints([{ from: 0, to: 10 }], [], whole, FPS, pick({ which: 'middle' }))), [125]);
});

test('Clips and markers come out together in time order', () => {
  const r = snapshotPoints(spans, [5, 15], whole, FPS, pick());
  assert.deepEqual(frames(r), [0, 125, 250, 375]);
  assert.deepEqual(r.points.map((p) => p.kind), ['in', 'marker', 'in', 'marker']);
});

test('A marker on the same frame as a clip start gives one picture', () => {
  assert.deepEqual(frames(snapshotPoints(spans, [10], whole, FPS, pick())), [0, 250]);
});

test('Only clips, or only markers', () => {
  assert.deepEqual(frames(snapshotPoints(spans, [5], whole, FPS, pick({ markers: false }))), [0, 250]);
  assert.deepEqual(frames(snapshotPoints(spans, [5], whole, FPS, pick({ clips: false }))), [125]);
});

test('Frame numbers are the video file\'s, wherever the piece sits on the timeline', () => {
  const pieces = [{ start: 3, offset: 40, length: 10 }];
  const r = snapshotPoints([{ from: 3, to: 13 }], [45], pieces, FPS, pick());
  assert.deepEqual(frames(r), [1000, 1125]);
  assert.deepEqual(r.points.map((p) => p.at), [3, 8]);
});

test('Places not on the opened video are left out and counted', () => {
  const pieces = [{ start: 0, offset: 0, length: 5 }];
  const r = snapshotPoints([{ from: 0, to: 5 }, { from: 8, to: 9 }], [50], pieces, FPS, pick());
  assert.deepEqual(frames(r), [0]);
  assert.equal(r.left, 2);
});

test('Names: order, then frame number; wider only when needed', () => {
  const p = (frame) => ({ at: 0, file: 0, frame, kind: 'in' });
  assert.deepEqual(snapshotNames('6K5A8818', [p(0), p(1880)]), ['6K5A8818_001_F000000.jpg', '6K5A8818_002_F001880.jpg']);
  const many = Array.from({ length: 1200 }, (_x, i) => p(i * 1000));
  const n = snapshotNames('a', many);
  assert.equal(n[0], 'a_0001_F0000000.jpg');
  assert.equal(n[1199], 'a_1200_F1199000.jpg');
});

test('Names sort in order and never repeat', () => {
  const pts = Array.from({ length: 300 }, (_x, i) => ({ at: i, file: i, frame: i * 7, kind: 'in' }));
  const n = snapshotNames('v', pts);
  assert.equal(new Set(n).size, 300);
  assert.deepEqual([...n].sort(), n);
});

test('Asking for a frame lands just before it, and the first frame at 0', () => {
  assert.equal(seekTimeOf(0, 25), 0);
  const t = seekTimeOf(100, 25);
  assert.ok(t < 4 && t > 99 / 25);
});

test('Markers: added on a frame, sorted; again on that frame removes it', () => {
  let r = toggleMarker([], onFrame(5.013, FPS), FPS);
  assert.deepEqual(r, { markers: [5], added: true });
  r = toggleMarker(r.markers, 2, FPS);
  assert.deepEqual(r.markers, [2, 5]);
  r = toggleMarker(r.markers, onFrame(5.004, FPS), FPS);
  assert.deepEqual(r, { markers: [2], added: false });
});

test('Two markers on neighbouring frames both stay', () => {
  const a = toggleMarker([], 1, FPS).markers;
  assert.deepEqual(toggleMarker(a, 1 + 1 / FPS, FPS).markers, [1, 1.04]);
});
