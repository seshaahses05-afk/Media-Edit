// Unit tests for Light mode: when it turns on, and what it changes in an export.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { perfInfo, isWeakPc } = require('../../dist/node/core/perf/light.js');
const { buildEditPlan } = require('../../dist/node/services/ffmpeg/edit.js');

const GB = 1024 ** 3;

test('a weak PC: 4 GB of memory or less, or 4 processor threads or fewer', () => {
  assert.equal(isWeakPc(3.9 * GB, 8), true, 'a "4 GB" PC reports a little under 4 GB');
  assert.equal(isWeakPc(2 * GB, 2), true);
  assert.equal(isWeakPc(8 * GB, 4), true, 'an old 4-thread processor');
  assert.equal(isWeakPc(8 * GB, 8), false);
  assert.equal(isWeakPc(128 * GB, 32), false);
});

test('Auto follows the PC; the user\'s On or Off always wins', () => {
  assert.equal(perfInfo(undefined, 4 * GB, 4).light, true);
  assert.equal(perfInfo(undefined, 16 * GB, 12).light, false);
  assert.equal(perfInfo('off', 2 * GB, 2).light, false);
  assert.equal(perfInfo('on', 64 * GB, 32).light, true);
  assert.equal(perfInfo('nonsense', 64 * GB, 32).choice, 'auto');
  assert.deepEqual([perfInfo(undefined, 3.9 * GB, 4).ramGB, perfInfo(undefined, 3.9 * GB, 4).threads], [3.9, 4]);
});

test('export: Light mode uses the faster encoder setting; nothing else in the plan changes', () => {
  const req = {
    source: 'C:/v/a.mp4', kind: 'trim', segments: [{ start: 0, end: 4 }], name: 'x', save: 'exact', format: 'h264',
    fadeIn: 0, fadeOut: 0, volume: 1, mute: false, rotate: 0, sounds: [],
  };
  const info = { codec: 'h264', hasAudio: true, hasVideo: true, rotationCw: 0, ext: '.mp4' };
  const args = (r) => buildEditPlan(r, info, 'C:/v/o.mp4', 'C:/t').steps[0].args.join(' ');
  const normal = args(req), fast = args({ ...req, fast: true });
  assert.match(normal, /-preset slow/);
  assert.match(fast, /-preset fast/);
  assert.equal(fast.replace('-preset fast', '-preset slow'), normal);
});

const { needsCopy, copiesToDrop, realSize, copyArgs } = require('../../dist/node/core/perf/copies.js');
const { modelTooBig } = require('../../dist/node/core/perf/light.js');

test('editing copies: for videos bigger than 1080p, heavy codecs, or formats the window cannot play', () => {
  assert.equal(needsCopy({ width: 3840, height: 2160, codec: 'h264' }, true), true);
  assert.equal(needsCopy({ width: 1920, height: 1080, codec: 'hevc' }, true), true);
  assert.equal(needsCopy({ width: 1920, height: 1080, codec: 'prores' }, true), true);
  assert.equal(needsCopy({ width: 1920, height: 1080, codec: 'h264' }, false), true, 'an MKV / AVI / MTS');
  assert.equal(needsCopy({ width: 1920, height: 1080, codec: 'h264' }, true), false);
  assert.equal(needsCopy({ width: 1080, height: 1920, codec: 'h264' }, true), false, 'an upright phone video');
  assert.equal(needsCopy({}, true), false, 'no picture (sound only)');
  const a = copyArgs('C:/v/in.mov', 'C:/c/x.part.mp4').join(' ');
  assert.match(a, /scale=960:960:force_original_aspect_ratio=decrease:force_divisible_by=2/);
  assert.match(a, /-g 12 /, 'quick to jump around in');
  assert.ok(!/-r /.test(a), 'the same frame rate');
});

test('copies past the limit: the least used go first', () => {
  const GBc = 1024 ** 3, list = [{ key: 'a', file: 'a', bytes: 4 * GBc, lastUsed: 3 }, { key: 'b', file: 'b', bytes: 4 * GBc, lastUsed: 1 }, { key: 'c', file: 'c', bytes: 1 * GBc, lastUsed: 2 }];
  assert.deepEqual(copiesToDrop(list).map((c) => c.key), []);
  assert.deepEqual(copiesToDrop(list, undefined, 2 * GBc).map((c) => c.key), ['b']);
  assert.deepEqual(copiesToDrop(list, 2 * GBc).map((c) => c.key), ['b', 'c', 'a']);
});

test('the real size: the file\'s own when the player shows a smaller copy; otherwise the player\'s, as before', () => {
  const file = { width: 3840, height: 2160, rotation: 0 };
  assert.deepEqual(realSize({ w: 960, h: 540 }, file), { w: 3840, h: 2160 }, 'an editing copy plays');
  assert.deepEqual(realSize({ w: 3840, h: 2160 }, file), { w: 3840, h: 2160 });
  assert.deepEqual(realSize({ w: 540, h: 960 }, { width: 3840, height: 2160, rotation: 90 }), { w: 2160, h: 3840 }, 'a phone video filmed upright');
  assert.deepEqual(realSize({ w: 1440, h: 1080 }, { width: 1920, height: 1080 }), { w: 1440, h: 1080 }, 'another shape: the player is right');
  assert.deepEqual(realSize({ w: 0, h: 0 }, file), { w: 3840, h: 2160 }, 'before it has loaded');
  assert.equal(realSize({ w: 0, h: 0 }, null), null);
});

test('a captions model too big for the PC\'s memory', () => {
  assert.equal(modelTooBig(1.6 * GB, 3.9 * GB), true, 'Large-v3-turbo on 4 GB');
  assert.equal(modelTooBig(0.47 * GB, 3.9 * GB), false, 'Small on 4 GB');
  assert.equal(modelTooBig(0.47 * GB, 2 * GB), true, 'Small on 2 GB');
  assert.equal(modelTooBig(0.15 * GB, 2 * GB), false, 'Base on 2 GB');
});
