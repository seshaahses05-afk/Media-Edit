// Unit tests: cutting time out of a video in the Audio tool cuts its picture too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { keptRanges } = require('../../dist/node/core/audio/timeline.js');
const { pictureArgs } = require('../../dist/node/services/ffmpeg/spectral-save.js');
const { exportNeeds } = require('../../dist/node/services/ffmpeg/needs.js');

test('kept parts are the time between the cuts', () => {
  assert.deepEqual(keptRanges([[2, 4], [10, 12]], 24), [[0, 2], [4, 10], [12, 24]]);
  assert.deepEqual(keptRanges([[0, 3], [20, 30]], 24), [[3, 20]]);
  assert.deepEqual(keptRanges([], 5), [[0, 5]]);
});

test('a video with cuts has its picture cut at the same points and re-encoded; without cuts it is copied', () => {
  assert.deepEqual(pictureArgs(true, [], 24), ['-map', '1:v:0', '-c:v', 'copy']);
  assert.deepEqual(pictureArgs(false, [[2, 4]], 24), []);
  const a = pictureArgs(true, [[2, 4]], 24);
  const graph = a[a.indexOf('-filter_complex') + 1];
  assert.equal(graph, '[1:v:0]trim=start=0:end=2,setpts=PTS-STARTPTS[k0];[1:v:0]trim=start=4:end=24,setpts=PTS-STARTPTS[k1];[k0][k1]concat=n=2:v=1:a=0,format=yuv420p[pic]');
  assert.ok(a.includes('libx264'));
});

test('a cut video needs the H.264 encoder and the trim filter', () => {
  const r = { kind: 'audioFade', segments: [{ start: 0, end: 22 }], format: 'same', fadeIn: 0, fadeOut: 0, volume: 1, mute: false, rotate: 0, cuts: [[2, 4]] };
  const n = exportNeeds(r, true, false, true, '.mp4', true);
  assert.deepEqual(n.encoders, ['aac', 'libx264']);
  assert.deepEqual(n.filters, ['trim', 'concat']);
  assert.deepEqual(exportNeeds(r, true, false, true, '.wav', false), { encoders: [], filters: [] });
});
