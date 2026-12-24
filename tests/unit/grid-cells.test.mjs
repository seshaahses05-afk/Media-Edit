// Unit tests for Split screen as a grid on the clips and "Cut by who talks".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { cellFromSaved, cellPixels, cutByShots } = require('../../dist/node/core/edit/grid-cells.js');
const { vClipsFromSaved } = require('../../dist/node/core/edit/video-tracks.js');
const { plainRange, seqOutClips } = require('../../dist/node/core/edit/seq-out.js');
const { seqGraph } = require('../../dist/node/services/ffmpeg/seq-graph.js');
const { frameFromSaved } = require('../../dist/node/core/edit/clip-frame.js');

test('a saved box is checked; pixels are whole and even', () => {
  assert.deepEqual(cellFromSaved({ x: 50, y: 0, w: 50, h: 100 }), { x: 50, y: 0, w: 50, h: 100 });
  assert.deepEqual(cellFromSaved({ x: 90, y: 0, w: 50, h: 100 }), { x: 90, y: 0, w: 10, h: 100 }, 'kept inside the frame');
  assert.equal(cellFromSaved({ x: 'a', y: 0, w: 50, h: 50 }), undefined);
  assert.equal(cellFromSaved({ x: 0, y: 0, w: 0.2, h: 50 }), undefined, 'too small');
  assert.equal(cellFromSaved(null), undefined);
  assert.deepEqual(cellPixels({ x: 50, y: 0, w: 50, h: 100 }, 1920, 1080), { x: 960, y: 0, w: 960, h: 1080 });
  const third = cellPixels({ x: 33.333, y: 0, w: 33.333, h: 100 }, 1920, 1080);
  assert.equal(third.w % 2, 0);
});

const clip = (id, track, start, length, more = {}) => ({ id, path: `C:\\v\\cam${track}.mp4`, name: 'c', image: false, start, offset: 0, length, track, fileDur: 100, x: 50, y: 50, size: 100, opacity: 100, fadeIn: 0, fadeOut: 0, ...more });

test('clips keep their box when saved and read back', () => {
  let n = 1;
  const back = vClipsFromSaved([{ ...clip(1, 1, 0, 10), cell: { x: 50, y: 0, w: 50, h: 100 } }, clip(2, 2, 0, 10)], 3, () => n++, 0);
  assert.deepEqual(back[0].cell, { x: 50, y: 0, w: 50, h: 100 });
  assert.equal(back[1].cell, undefined);
});

test('cut by who talks: the speaker fills the frame, the other camera is taken off there, outside stays', () => {
  const left = { x: 0, y: 0, w: 50, h: 100 }, right = { x: 50, y: 0, w: 50, h: 100 };
  const clips = [clip(1, 0, 0, 20, { cell: left, link: 1 }), clip(2, 1, 0, 20, { cell: right, offset: 5, link: 2 }), clip(3, 2, 0, 20)];
  const camOf = (c) => (c.id === 1 || c.id <= -1 ? 'A' : c.id === 2 ? 'B' : null);
  const shots = [{ from: 2, to: 8, ids: ['A'] }, { from: 8, to: 12, ids: ['B'] }, { from: 12, to: 18, ids: ['A', 'B'] }];
  let next = 100;
  const out = cutByShots(clips, (c) => (c.track === 0 ? 'A' : c.track === 1 ? 'B' : null), shots, () => next++);
  const a = out.filter((c) => c.track === 0).sort((x, y) => x.start - y.start);
  const b = out.filter((c) => c.track === 1).sort((x, y) => x.start - y.start);
  // Camera A: before the shots (kept, box and link kept), 2–8 alone (full frame), 12–18 with B (box), after 18 (kept).
  assert.deepEqual(a.map((c) => [c.start, c.length, !!c.cell]), [[0, 2, true], [2, 6, false], [12, 6, true], [18, 2, true]]);
  assert.equal(a[0].id, 1, 'the first piece keeps the clip id');
  assert.equal(a[0].link, 1, 'outside the shots the link stays');
  assert.equal(a[1].link, undefined, 'cut pieces lose the link: the sound is not cut');
  assert.equal(a[2].offset, 12, 'its place in the file follows');
  // Camera B: 8–12 alone, from file time 13.
  assert.deepEqual(b.map((c) => [c.start, c.length, !!c.cell]), [[0, 2, true], [8, 4, false], [12, 6, true], [18, 2, true]]);
  assert.equal(b[1].offset, 13);
  assert.ok(out.some((c) => c.id === 3 && c.length === 20), 'other clips stay');
  assert.equal(new Set(out.map((c) => c.id)).size, out.length, 'ids are unique');
  assert.deepEqual(cutByShots(clips, camOf, [], () => 0), clips, 'no shots: nothing changes');
});

test('a clip at another speed is cut at the right file places', () => {
  const out = cutByShots([clip(1, 0, 10, 10, { speed: 2, offset: 4 })], () => 'A', [{ from: 12, to: 15, ids: ['A'] }, { from: 15, to: 20, ids: ['B'] }], () => 50);
  assert.deepEqual(out.map((c) => [c.start, c.length, c.offset]), [[10, 2, 4], [12, 3, 8]]);
});

test('a clip in a box is never a plain part; its box goes to the export, framed inside it', () => {
  const P = 'C:\\v\\cam0.mp4';
  const tracks = [{ hidden: false, locked: false, thumbs: false }, { hidden: false, locked: false, thumbs: false }];
  const src = { path: P, video: [clip(1, 0, 0, 10, { cell: { x: 0, y: 0, w: 50, h: 100 } })], vtracks: tracks, sound: [], stracks: [] };
  assert.equal(plainRange(src, 1, 3), null);
  const out = seqOutClips(src);
  assert.deepEqual(out[0].cell, { x: 0, y: 0, w: 50, h: 100 });
  const req = { rotate: 0, fadeIn: 0, fadeOut: 0, seq: { width: 1920, height: 1080, fps: 25, fill: 'black', color: '#000000', clips: out } };
  const g = seqGraph(req, 0, { start: 0, end: 4 }, 1).graph.join(';');
  assert.match(g, /color=c=black@0:s=960x1080/, 'a see-through box the size of the cell');
  assert.match(g, /max\(960\/iw,1080\/ih\)/, 'the picture covers the cell');
  assert.match(g, /overlay=x=0:y=0/, 'laid at the cell');
});

test('Auto offset is read back within limits', () => {
  const f = frameFromSaved({ mode: 'auto', pose: { x: 50, y: 50, z: 100, r: 0 }, motion: {}, shift: { x: 80, y: -10 } });
  assert.deepEqual(f.shift, { x: 50, y: -10 });
  assert.equal(frameFromSaved({ mode: 'auto', pose: {}, motion: {}, shift: { x: 0, y: 0 } }).shift, undefined);
});

test('the sound follows the picture: sound pieces are cut like the pictures, with a short fade at each cut', () => {
  const { cutFade, CUT_FADE } = require('../../dist/node/core/edit/grid-cells.js');
  const snd = (id, track, start, length, more = {}) => ({ id, path: `C:\v\cam${track}.mp4`, name: 'c', start, offset: 0, length, volume: 100, track, fileDur: 100, ...more });
  const shots = [{ from: 2, to: 8, ids: ['A'] }, { from: 8, to: 12, ids: ['B'] }];
  let next = 500;
  const out = cutByShots([snd(1, 0, 0, 20, { link: 1 }), snd(2, 1, 0, 20, { link: 2 })], (s) => (s.track === 0 ? 'A' : 'B'), shots, () => next++, true);
  const a = out.filter((s) => s.track === 0).sort((x, y) => x.start - y.start), b = out.filter((s) => s.track === 1).sort((x, y) => x.start - y.start);
  assert.deepEqual(a.map((s) => [s.start, s.length]), [[0, 2], [2, 6], [12, 8]], 'mic A is off while B is on screen');
  assert.deepEqual(b.map((s) => [s.start, s.length]), [[0, 2], [8, 4], [12, 8]]);
  assert.deepEqual(a[1].pts, [{ t: 2, v: 0 }, { t: 2 + CUT_FADE, v: 100 }, { t: 8 - CUT_FADE, v: 100 }, { t: 8, v: 0 }], 'a fade at each end, in file time');
  assert.equal(a[0].pts, undefined, 'outside the shots: untouched');
  assert.equal(cutFade(snd(9, 0, 0, 0.1)).pts, undefined, 'too short for a fade');
  assert.deepEqual(cutFade(snd(9, 0, 0, 5, { pts: [{ t: 1, v: 50 }] })).pts, [{ t: 1, v: 50 }], 'own points stay');
});
