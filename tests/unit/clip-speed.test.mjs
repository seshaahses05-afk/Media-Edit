// Unit tests for clip speed on the Video edit timeline: the time maths, the tools, and the export pieces.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { fileAt, fileSpan, withSpeed } = require('../../dist/node/core/edit/clip-speed.js');
const { splitClip, rippleTrim, slipClip } = require('../../dist/node/core/edit/timeline-edits.js');
const { trimmedClip } = require('../../dist/node/core/edit/sound-tracks.js');
const { cutClips } = require('../../dist/node/core/edit/cut-time.js');
const { seqGraph } = require('../../dist/node/services/ffmpeg/seq-graph.js');

const clip = (extra = {}) => ({ id: 1, start: 10, offset: 4, length: 6, track: 0, fileDur: 40, ...extra });

test('at 200 % a clip shows twice as much of its file, in half the time', () => {
  const c = withSpeed(clip(), 2);
  assert.equal(c.length, 3);
  assert.equal(fileSpan(c), 6);
  assert.equal(fileAt(c, 11), 6);
  assert.equal(withSpeed(c, 1).speed, undefined);
  assert.equal(withSpeed(c, 1).length, 6);
});

test('Razor, Ripple, Slip, trim and cut-out time keep to the file at the clip’s speed', () => {
  const c = withSpeed(clip(), 2);
  const [a, b] = splitClip([c], 1, 11, 2);
  assert.deepEqual([a.length, b.start, b.length, b.offset], [1, 11, 2, 6]);
  assert.equal(rippleTrim([c], 1, 'end', 100)[0].length, 18);
  assert.equal(slipClip(c, 1).offset, 2);
  const t = trimmedClip(c, 'start', 1, 100);
  assert.deepEqual([t.start, t.offset, t.length], [11, 6, 2]);
  const pieces = cutClips([c], [{ start: 11, end: 12 }], () => 9);
  assert.deepEqual(pieces.map((p) => [p.start, p.length, p.offset]), [[10, 1, 4], [11, 1, 8]]);
});

test('the export reads speed × as much of the file and plays it in the piece’s time', () => {
  const req = { rotate: 0, fadeIn: 0, fadeOut: 0, seq: { width: 1920, height: 1080, fps: 25, fill: 'black', color: '#000000',
    clips: [{ path: 'a.mp4', image: false, track: 0, start: 0, offset: 5, length: 4, x: 50, y: 50, size: 100, opacity: 1, fadeIn: 0, fadeOut: 0, speed: 2 }] } };
  const g = seqGraph(req, 0, { start: 0, end: 4 }, 1);
  assert.deepEqual(g.inputs.slice(0, 4), ['-ss', '5', '-t', '8']);
  assert.match(g.graph.join(';'), /setpts=\(PTS-STARTPTS\)\/2\+0\/TB/);
});
