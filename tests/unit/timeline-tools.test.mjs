// Unit tests for the Advanced timeline's tools: Razor, Slip, Ripple edit, Track select.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { splitClip, clipsAt, slipClip, rippleTrim, clipsFrom, moveTogether } = require('../../dist/node/core/edit/timeline-edits.js');

const clip = (id, start, length, track = 1, offset = 0, more = {}) => ({ id, start, length, track, offset, fileDur: 30, ...more });

test('Razor: split where clicked; the second half carries on in the file; fades stay at the outer ends', () => {
  const v = clip(1, 4, 6, 1, 2, { fadeIn: 1, fadeOut: 1 });
  const [a, b] = splitClip([v], 1, 7, 9);
  assert.deepEqual([a.start, a.length, a.offset, a.fadeIn, a.fadeOut], [4, 3, 2, 1, 0]);
  assert.deepEqual([b.id, b.start, b.length, b.offset, b.fadeIn, b.fadeOut], [9, 7, 3, 5, 0, 1]);
  assert.equal(splitClip([v], 1, 4.01, 9).length, 1, 'too close to an end: no split');
  const photo = splitClip([clip(2, 0, 4, 1, 0, { image: true })], 2, 1, 9);
  assert.deepEqual(photo.map((p) => p.offset), [0, 0], 'a photo has no place in a file');
  assert.deepEqual(clipsAt([clip(1, 0, 5), clip(2, 6, 5), clip(3, 2, 2, 2)], 3).map((c) => c.id), [1, 3]);
});

test('Slip: another part of the file shows, the clip stays where it is and as long', () => {
  const c = clip(1, 10, 5, 1, 8);
  assert.deepEqual([slipClip(c, 3).offset, slipClip(c, 3).start, slipClip(c, 3).length], [5, 10, 5], 'dragged right: an earlier part');
  assert.equal(slipClip(c, -100).offset, 25, 'not past the end of the file');
  assert.equal(slipClip(c, 100).offset, 0, 'not before its start');
  assert.equal(slipClip(clip(2, 0, 3, 1, 0, { image: true }), 5).offset, 0);
});

test('Ripple edit: trimming an end moves the clips after it on that track; other tracks stay', () => {
  const clips = [clip(1, 0, 5, 1, 0), clip(2, 5, 4, 1), clip(3, 12, 2, 1), clip(4, 6, 3, 2)];
  const shorter = rippleTrim(clips, 1, 'end', -2);
  assert.deepEqual(shorter.map((c) => [c.id, c.start, c.length]), [[1, 0, 3], [2, 3, 4], [3, 10, 2], [4, 6, 3]]);
  const longer = rippleTrim(clips, 1, 'end', 1);
  assert.deepEqual(longer.slice(0, 3).map((c) => c.start), [0, 6, 13], 'longer: the rest move later, no overlap');
  const head = rippleTrim([clip(1, 2, 6, 1, 1), clip(2, 8, 2, 1)], 1, 'start', 2);
  assert.deepEqual(head.map((c) => [c.start, c.length, c.offset]), [[2, 4, 3], [6, 2, 0]], 'the start trimmed: it stays put, the next closes up');
  assert.equal(rippleTrim([clip(1, 0, 5, 1, 1)], 1, 'start', -5)[0].offset, 0, 'not before the file starts');
});

test('Track select: the clip and those after it move together, never over the clips left behind', () => {
  const clips = [clip(1, 0, 3), clip(2, 5, 2), clip(3, 9, 2), clip(4, 6, 2, 2)];
  assert.deepEqual(clipsFrom(clips, 2, false), [2, 3]);
  assert.deepEqual(clipsFrom(clips, 2, true), [2, 3, 4]);
  assert.deepEqual(moveTogether(clips, [2, 3], 2).map((c) => c.start), [0, 7, 11, 6]);
  assert.deepEqual(moveTogether(clips, [2, 3], -4).map((c) => c.start), [0, 3, 7, 6], 'stops at the clip before');
  assert.deepEqual(moveTogether([clip(1, 1, 2)], [1], -5).map((c) => c.start), [0], 'not before 0');
});

const { valueAt, addPt, movePt, removePt, rampExpr, ptsFromSaved } = require('../../dist/node/core/edit/pen-points.js');

test('Pen points: straight changes between points, flat outside them; points stay between their neighbours', () => {
  const pts = [{ t: 2, v: 100 }, { t: 4, v: 0 }];
  assert.deepEqual([valueAt(pts, 0, 50), valueAt(pts, 3, 50), valueAt(pts, 9, 50), valueAt(undefined, 3, 50)], [100, 50, 0, 50]);
  const a = addPt(pts, 3, 300, 200);
  assert.deepEqual([a.index, a.pts[1].v], [1, 200], 'in order, value kept within its range');
  assert.deepEqual(movePt(a.pts, 1, 10, 20, 200)[1], { t: 3.99, v: 20 }, 'not past the next point');
  assert.equal(removePt(a.pts, 0).length, 2);
  assert.equal(ptsFromSaved([{ t: 5, v: 1 }, { t: 1, v: 999 }, { x: 1 }], 100).map((p) => p.t).join(), '1,5');
  assert.equal(ptsFromSaved('nope', 100), undefined);
});

test('Pen points in FFmpeg: one piece per pair of points (as a tree), in file time; the export uses volume=eval=frame and a fading alpha', () => {
  const e = rampExpr([{ t: 2, v: 100 }, { t: 4, v: 0 }], '(t+1)', 0.01);
  assert.equal(e, 'if(lt((t+1),4),if(lt((t+1),2),1,1+-1*((t+1)-2)/2),0)');
  // Same values as valueAt at file times 2.5 and 3.5.
  const at = (ft) => Function('t', `const lt=(a,b)=>a<b?1:0; const _if=(c,a,b)=>c?a:b; return ${e.replaceAll('if(', '_if(')}`)(ft - 1);
  assert.equal(at(3), 0.5);
  const { buildEditPlan } = require('../../dist/node/services/ffmpeg/edit.js');
  const req = {
    source: 'C:/v/a.mp4', kind: 'trim', segments: [{ start: 0, end: 10 }], name: 'x', save: 'exact', format: 'h264', fadeIn: 0, fadeOut: 0, volume: 1, mute: false, rotate: 0,
    sounds: [{ path: 'C:/v/m.m4a', start: 1, offset: 5, length: 6, volume: 1, pts: [{ t: 6, v: 1 }, { t: 8, v: 0 }] }],
    overlays: [{ path: 'C:/v/p.jpg', image: true, start: 2, offset: 0, length: 4, x: 50, y: 50, size: 50, opacity: 1, fadeIn: 0, fadeOut: 0, pts: [{ t: 0, v: 0 }, { t: 2, v: 1 }] }],
  };
  const a = buildEditPlan(req, { codec: 'h264', hasAudio: true, hasVideo: true, rotationCw: 0, ext: '.mp4' }, 'C:/v/o.mp4', 'C:/t').steps[0].args;
  const g = a[a.indexOf('-filter_complex') + 1];
  assert.match(g, /volume=eval=frame:volume='1\*\(if\(lt\(\(t\+5\),8\),if\(lt\(\(t\+5\),6\)/, 'the sound piece starts 5 s into its file');
  assert.match(g, /geq=r='r\(X,Y\)':g='g\(X,Y\)':b='b\(X,Y\)':a='alpha\(X,Y\)\*\(if\(lt\(\(T\+0\),2\),if\(lt\(\(T\+0\),0\)/);
});
