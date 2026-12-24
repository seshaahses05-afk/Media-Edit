// Turn copies: which videos are taken, the copies' names (never over an existing file), and FFmpeg's
// settings for formats without a rotation flag (no re-encoding; the turn as FFmpeg's anticlockwise flag).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { freeName, cleanItems } = require('../../dist/node/main/ipc/turn-copies.js');
const { turnCopyArgs } = require('../../dist/node/services/ffmpeg/turn-copy.js');

test('only videos with a quarter turn, each once', () => {
  const r = cleanItems([
    { path: 'D:\\a.mp4', cw: 90 }, { path: 'D:\\A.MP4', cw: 180 }, { path: 'D:\\b.mkv', cw: 270 },
    { path: 'D:\\c.jpg', cw: 90 }, { path: 'D:\\d.mov', cw: 45 }, { path: 'D:\\e.mov', cw: 0 }, null, { cw: 90 },
  ]);
  assert.deepEqual(r, [{ path: 'D:\\a.mp4', cw: 90 }, { path: 'D:\\b.mkv', cw: 270 }]);
  assert.deepEqual(cleanItems('nope'), []);
});

test('a copy never takes an existing name', () => {
  const taken = new Set(['X\\clip.mp4', 'X\\clip (2).mp4'].map((p) => p.replace(/\\/g, '/')));
  const has = (p) => taken.has(p.replace(/\\/g, '/'));
  assert.match(freeName('X', 'clip', '.mp4', has), /clip \(3\)\.mp4$/);
  assert.match(freeName('X', 'other', '.mov', has), /other\.mov$/);
});

test('FFmpeg copies picture and sound unchanged, never overwrites, and sets the turn anticlockwise', () => {
  const a = turnCopyArgs('in.mkv', 'out.mp4', 90);
  assert.ok(a.includes('-n'), 'an existing file is never overwritten');
  assert.deepEqual(a.slice(a.indexOf('-c'), a.indexOf('-c') + 2), ['-c', 'copy']);
  assert.ok(!a.some((x) => /libx26|-crf|-b:v/.test(x)), 'no re-encoding');
  assert.equal(a[a.indexOf('-display_rotation:v:0') + 1], '270', 'a right turn is 270 anticlockwise');
  assert.ok(a.indexOf('-display_rotation:v:0') < a.indexOf('-i'), 'given for the input');
  assert.equal(turnCopyArgs('i', 'o', 270)[turnCopyArgs('i', 'o', 270).indexOf('-display_rotation:v:0') + 1], '90');
  assert.equal(turnCopyArgs('i', 'o', 180)[turnCopyArgs('i', 'o', 180).indexOf('-display_rotation:v:0') + 1], '180');
});
