// Unit tests for Reframe per clip (step 5).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { clipClock, framePoseAt, layerPose, frameFromSaved, newFrame } = require('../../dist/node/core/edit/clip-frame.js');
const { placePicture } = require('../../dist/node/core/edit/reframe.js');
const { overlayBox, vClipsFromSaved } = require('../../dist/node/core/edit/video-tracks.js');

test('a clip\'s keyframes are on its own clock: moving the clip moves them with it', () => {
  const f = newFrame('manual', { x: 50, y: 50, z: 100, r: 0 }, { pos: [{ id: 1, t: 1, x: 0, y: 50 }, { id: 2, t: 3, x: 100, y: 50 }], scale: [], rot: [] });
  const at = (clip, t) => framePoseAt(f, clipClock(clip, t), 0, null).x;
  assert.equal(at({ start: 2, offset: 0 }, 3), 0);
  assert.equal(at({ start: 4, offset: 0 }, 5), 0, 'moved 2 s later: the same pose 2 s later');
  assert.equal(at({ start: 4, offset: 0 }, 7), 100);
  assert.equal(at({ start: 4, offset: 2 }, 5), 100, 'trimmed at its start: its file time');
  assert.deepEqual(framePoseAt(newFrame(), 9, 50, null), { x: 50, y: 50, z: 100, r: 0 }, 'Centre');
});

test('a clip without its own framing gets the pose of where its place and size put it', () => {
  const c = { x: 80, y: 25, size: 30 };
  for (const fit of [false, true]) {
    const pose = layerPose(c, 1920, 1080, 1080, 1920, fit), p = placePicture(1920, 1080, 1080, 1920, fit, pose), b = overlayBox(c, 1920, 1080, 1080, 1920);
    assert.ok(Math.abs(p.w - b.w) < 1e-6 && Math.abs(p.left - b.left) < 1e-6 && Math.abs(p.top - b.top) < 1e-6, `same box (${fit ? 'Fit' : 'Crop'})`);
  }
});

test('framings are saved with their clips and read back', () => {
  const f = frameFromSaved({ mode: 'auto', pose: { x: 10, y: 20, z: 150, r: 5 }, motion: { pos: [{ t: 1, x: 2, y: 3 }] } });
  assert.deepEqual([f.mode, f.pose.z, f.motion.pos.length], ['auto', 150, 1]);
  assert.equal(frameFromSaved(null), undefined);
  const clips = vClipsFromSaved([{ path: 'a.mp4', image: false, start: 0, offset: 0, length: 5, track: 0, fileDur: 5, frame: { mode: 'manual', pose: { x: 1, y: 2, z: 100, r: 0 } } }], 2, () => 1, 0);
  assert.equal(clips[0].frame.mode, 'manual');
});
