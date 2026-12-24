// Tests for the one editor's "Each part as its own file": a part of a reel as a reel of its own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { partSlice } = require('../../dist/node/core/reel/part-slice.js');

const reel = {
  parts: [{ id: 1, start: 10, end: 14, speed: 1, trans: { kind: 'fade', dur: 0.5 } }, { id: 2, start: 30, end: 36, speed: 2, animIn: { kind: 'fade', dur: 0.5 } }],
  look: { preset: 'warm', brightness: 0, contrast: 0, saturation: 0 }, videoVolume: 0.8, cover: 2,
  texts: [{ id: 1, text: 'Hello', start: 1, length: 2 }, { id: 2, text: 'Across', start: 3, length: 2 }, { id: 3, text: 'Late', start: 6, length: 1 }],
  stickers: [{ id: 1, start: 0, length: 10 }],
  music: [{ id: 1, path: 'M', start: 2, offset: 5, length: 10, fileDur: 60, volume: 100, fadeIn: 0, fadeOut: 0 }],
  layers: [{ id: 1, path: 'P', image: false, hasAudio: true, start: 3, offset: 1, length: 4, fileDur: 20, opacity: 100, volume: 100, row: 2 }], mainRow: 0,
};

test('part 1 alone: no transition, items cut to it, the cover left out', () => {
  const s = partSlice(reel, 0);
  assert.deepEqual(s.parts, [{ id: 1, start: 10, end: 14, speed: 1 }]);
  assert.deepEqual(s.texts.map((t) => [t.text, t.start, t.length]), [['Hello', 1, 2], ['Across', 3, 1]]);
  // A layer is cut like music: its place in the file moves by what is cut off.
  assert.deepEqual(s.layers.map((l) => [l.start, l.length, l.offset]), [[3, 1, 1]]);
  assert.deepEqual(s.stickers.map((x) => [x.start, x.length]), [[0, 4]]);
  assert.deepEqual(s.music.map((m) => [m.start, m.offset, m.length]), [[2, 5, 2]]);
  assert.equal(s.cover, null);
  assert.equal(s.look.preset, 'warm');
});

test('part 2 alone: starts at 0 on its own clock (after part 1 minus the transition), keeps its speed and way in', () => {
  const s = partSlice(reel, 1);
  // Part 2 starts at 4 − 0.5 = 3.5 s on the reel and lasts 6 / 2 = 3 s.
  assert.deepEqual(s.parts.map((p) => [p.id, p.speed, !!p.animIn]), [[2, 2, true]]);
  assert.deepEqual(s.texts.map((t) => [t.text, t.start, t.length]), [['Across', 0, 1.5], ['Late', 2.5, 0.5]]);
  assert.deepEqual(s.music.map((m) => [m.start, m.offset, m.length]), [[0, 6.5, 3]]);
  assert.deepEqual(partSlice(reel, 5).parts, []);
});
