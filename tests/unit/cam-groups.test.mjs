// Unit tests for Split screen in Video edit: the selected clips grouped into cameras.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { camGroups } = require('../../dist/node/core/multicam/cam-groups.js');

const clip = (id, path, track, start, offset, extra = {}) => ({ id, path, name: path, image: false, start, offset, length: 5, track, fileDur: 60, x: 50, y: 50, size: 100, opacity: 100, fadeIn: 0, fadeOut: 0, ...extra });

test('Ordered by track, then start; each file one camera', () => {
  const g = camGroups([clip(1, 'b.mp4', 1, 0, 0), clip(2, 'a.mp4', 0, 3, 0)]);
  assert.deepEqual(g.map((x) => x.path), ['a.mp4', 'b.mp4']);
  assert.equal(g[0].offset, 3);
});

test('Cut pieces of one file that play in step are one camera', () => {
  const g = camGroups([clip(1, 'a.mp4', 0, 0, 0), clip(2, 'a.mp4', 0, 10, 10), clip(3, 'b.mp4', 1, 0, 0)]);
  assert.equal(g.length, 2);
  assert.deepEqual(g[0].clips.map((c) => c.id), [1, 2]);
});

test('The same file out of step is a second camera; photos are left out', () => {
  const g = camGroups([clip(1, 'a.mp4', 0, 0, 0), clip(2, 'a.mp4', 1, 0, 4), clip(3, 'p.jpg', 2, 0, 0, { image: true })]);
  assert.deepEqual(g.map((x) => x.id), ['a.mp4', 'a.mp4#2']);
  assert.equal(g[1].offset, -4);
});
