// Unit tests for audio tracks in live playback: live conversion mixes every track by default, or plays
// one chosen track; a file with one track plays as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { liveArgs } = require('../../dist/node/services/ffmpeg/live.js');

const after = (args, flag) => args[args.indexOf(flag) + 1];

test('one audio track: exactly the arguments as before', () => {
  const old = liveArgs('C:\\a.mkv', 8.5, false);
  assert.deepEqual(liveArgs('C:\\a.mkv', 8.5, false, { count: 1, track: 'all' }), old);
  assert.deepEqual(liveArgs('C:\\a.mkv', 8.5, false, { count: 0, track: 'all' }), old, 'no tracks known: as before');
  assert.ok(!old.includes('-filter_complex'));
  assert.equal(old.filter((a) => a === '-map').length, 2);
  assert.ok(old.includes('0:a:0?'));
  assert.deepEqual(liveArgs('C:\\a.wma', 0, true, { count: 1, track: 'all' }), liveArgs('C:\\a.wma', 0, true));
});

test('two tracks: mixed together at their own level, picture kept', () => {
  const a = liveArgs('C:\\rec.mkv', 30, false, { count: 2, track: 'all' });
  const graph = after(a, '-filter_complex');
  assert.match(graph, /\[0:a:0\]aformat=sample_fmts=fltp:channel_layouts=stereo\[a0\]/);
  assert.match(graph, /\[0:a:1\]aformat=sample_fmts=fltp:channel_layouts=stereo\[a1\]/);
  assert.match(graph, /\[a0\]\[a1\]amix=inputs=2:duration=longest:normalize=0\[aout\]/);
  assert.ok(a.includes('[aout]'));
  assert.equal(after(a, '-ss'), '30', 'seeks before the input, so picture and sound start together');
  assert.ok(a.indexOf('-ss') < a.indexOf('-i'));
  assert.ok(a.includes('0:v:0'));
  assert.ok(!a.some((x) => /^0:a:\d/.test(x)), 'no single track mapped as well');
  assert.equal(after(a, '-ac'), '2');
});

test('three tracks mixed; sound files mixed without picture', () => {
  assert.match(after(liveArgs('x.mkv', 0, false, { count: 3, track: 'all' }), '-filter_complex'), /\[a0\]\[a1\]\[a2\]amix=inputs=3:/);
  const s = liveArgs('x.mka', 0, true, { count: 2, track: 'all' });
  assert.ok(s.includes('-filter_complex') && s.includes('-vn') && !s.includes('0:v:0'));
});

test('one chosen track', () => {
  const a = liveArgs('C:\\rec.mkv', 0, false, { count: 2, track: 1 });
  assert.ok(!a.includes('-filter_complex'));
  assert.ok(a.includes('0:a:1?'));
  assert.ok(liveArgs('x.mka', 0, true, { count: 3, track: 2 }).includes('0:a:2'));
  assert.ok(liveArgs('x.mkv', 0, false, { count: 2, track: 0 }).includes('0:a:0?'));
  assert.ok(liveArgs('x.mkv', 0, false, { count: 2, track: 7 }).includes('0:a:0?'), 'a track that is not there: the first');
});
