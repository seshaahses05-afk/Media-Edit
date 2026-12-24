// Tests for moving, scaling and turning pictures: Reframe's 20–400 % scale, an added clip's place in
// the reel (kept when saved, carried to the export), and the export filter that lays a placed clip.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const dist = '../../dist/node';
const { placePicture, poseForPlace, clampPose, ZOOM_MIN } = require(`${dist}/core/edit/reframe.js`);
const { clipRect, placeFor, placeFromSaved } = require(`${dist}/core/reel/clip-place.js`);
const { partsFromSaved } = require(`${dist}/core/reel/reel.js`);
const { reelFields } = require(`${dist}/core/reel/part-edit.js`);
const { clipPart } = require(`${dist}/services/ffmpeg/reel-graph.js`);

const near = (a, b, eps = 0.01) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

test('Reframe scales down to 20 %: the picture leaves a gap and can still be placed', () => {
  assert.equal(ZOOM_MIN, 20);
  assert.equal(clampPose({ x: 50, y: 50, z: 5, r: 0 }).z, 20);
  // A 16:9 picture covering a 9:16 frame at 50 %: half the frame's height, centred.
  const p = placePicture(1920, 1080, 1080, 1920, false, { x: 50, y: 50, z: 50 });
  near(p.h, 960); near(p.top, 480);
  // Put back from its corner, the same pose comes out.
  const pose = poseForPlace(1920, 1080, 1080, 1920, false, 50, p.left, 0, { x: 50, y: 50, z: 50, r: 0 });
  near(pose.x, 50); near(pose.y, 0); near(pose.z, 50);
});

test('an added clip: filled and centred without a place; moved, scaled and turned with one', () => {
  const fill = clipRect(undefined, 3000, 2000, 1080, 1920);
  near(fill.cx, 540); near(fill.cy, 960); near(fill.h, 1920); near(fill.w, 2880);
  const pl = placeFor(3000, 2000, 1080, 1920, 540, 960, 50, 30);
  assert.deepEqual([pl.x, pl.y, pl.z, pl.r, pl.w, pl.h], [50, 50, 50, 30, 3000, 2000]);
  const r = clipRect(pl, 3000, 2000, 1080, 1920);
  near(r.cx, 540); near(r.cy, 960); near(r.w, 1440); near(r.r, 30);
  // Its centre goes where the box puts it (inside the frame's room to move).
  const low = clipRect(placeFor(3000, 2000, 1080, 1920, 540, 1500, 30, 0), 3000, 2000, 1080, 1920);
  near(low.cy, 1500, 0.5);
  assert.equal(placeFor(3000, 2000, 1080, 1920, 0, 0, 999, 500).z, 400, 'scale and turn are kept in range');
});

test('a place is kept when the reel is saved and read back, and goes to the export', () => {
  const place = { x: 30, y: 70, z: 80, r: -15, w: 1920, h: 1080 };
  assert.deepEqual(placeFromSaved(place), place);
  assert.equal(placeFromSaved({ x: 1 }), undefined, 'half a place is dropped');
  const parts = partsFromSaved([{ start: 0, end: 4, speed: 1 }, { start: 0, end: 3, speed: 1, src: 'D:/b.mp4', fileDur: 10, place }], 60);
  assert.deepEqual(parts[1].place, place);
  assert.equal(parts[0].place, undefined, 'the video being reframed uses Reframe, not a place');
  const f = reelFields({ parts, look: { preset: 'none', brightness: 0, contrast: 0, saturation: 0 }, music: [], texts: [], stickers: [], layers: [], mainRow: 0, videoVolume: 1, cover: null });
  assert.equal(f.reel.clips[0], null);
  assert.deepEqual(f.reel.clips[1].place, place);
});

test('export: a placed clip is scaled, turned and laid at its centre over Reframe\'s fill; an unplaced one fills the frame', () => {
  const clip = (place) => ({ reframe: { width: 1080, height: 1920, fill: 'blur', color: '#000000' }, reel: { clips: [{ path: 'D:/b.jpg', image: true, hasAudio: false, ...(place ? { place } : {}) }] } });
  const g = clipPart(clip({ x: 50, y: 50, z: 50, r: 30, w: 3000, h: 2000 }), 0, { start: 0, end: 2 }, false).graph[0];
  assert.match(g, /scale=1440:960/);
  assert.match(g, /rotate=a=0\.5235\d*/);
  assert.match(g, /boxblur/);
  assert.match(g, /overlay=x='540-w\/2':y='960-h\/2'/);
  const plain = clipPart(clip(null), 0, { start: 0, end: 2 }, false).graph[0];
  assert.match(plain, /force_original_aspect_ratio=increase,crop=1080:1920/);
  assert.doesNotMatch(plain, /overlay/);
});
