// Unit tests for the Advanced timeline as a sequence (step 1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { openedVideo, seqFromOld, seqLength, seenAt, linkedIds, piecesIn, followLinks, relink, overlapping, fileTime } = require('../../dist/node/core/edit/sequence.js');

const counter = () => { let n = 0; return () => ++n; };
const photo = (id, start, length, track) => ({ id, path: 'p.jpg', name: 'p.jpg', image: true, start, offset: 0, length, track, fileDur: 86400, x: 50, y: 50, size: 50, opacity: 100, fadeIn: 0, fadeOut: 0 });

test('the opened video is a clip on V1 with its sound on A1, linked, from 0, filling the frame', () => {
  const s = openedVideo('C:/v/a.mp4', 20, counter(), { volume: 80, mute: false, hasSound: true });
  assert.deepEqual([s.video[0].track, s.video[0].start, s.video[0].length, s.video[0].size], [0, 0, 20, 100]);
  assert.deepEqual([s.sound[0].track, s.sound[0].volume, s.sound[0].orig], [0, 80, true]);
  assert.equal(s.video[0].link, s.sound[0].link);
  assert.equal(openedVideo('C:/v/a.mp4', 20, counter(), { volume: 80, mute: true, hasSound: true }).sound[0].volume, 0, 'muted: silent');
  assert.equal(openedVideo('C:/v/a.mp4', 20, counter(), { volume: 100, mute: false, hasSound: false }).sound.length, 0);
  assert.equal(seqLength(s), 20);
});

test('an old edit reads in unchanged: V1 the video, the upper clips and sounds where they were', () => {
  const ids = counter();
  const s = seqFromOld('C:/v/a.mp4', 20, ids, { video: [photo(50, 4, 3, 1)], sound: [], detached: false, volume: 100, mute: false, hasSound: true, hidden: false });
  assert.deepEqual(s.video.map((c) => [c.track, c.start]), [[0, 0], [1, 4]]);
  assert.deepEqual(s.sound.map((c) => [c.track, c.orig]), [[0, true]]);
  // Already detached: that clip is the video's sound; no second one. Still whole and in place: linked with the
  // picture; cut or moved: it stays apart, as it was.
  const orig = { id: 60, path: 'C:/v/a.mp4', name: 'a.mp4', start: 0, offset: 0, length: 20, volume: 90, track: 0, fileDur: 20, orig: true };
  const d = seqFromOld('C:/v/a.mp4', 20, counter(), { video: [], sound: [orig], detached: true, volume: 100, mute: false, hasSound: true, hidden: false });
  assert.equal(d.sound.length, 1);
  assert.equal(d.sound[0].link, d.video[0].link);
  const cut = seqFromOld('C:/v/a.mp4', 20, counter(), { video: [], sound: [{ ...orig, offset: 2, length: 10 }], detached: true, volume: 100, mute: false, hasSound: true, hidden: false });
  assert.equal(cut.sound[0].link, undefined);
  // V1 hidden: no picture, the sound stays.
  const h = seqFromOld('C:/v/a.mp4', 20, counter(), { video: [], sound: [], detached: false, volume: 100, mute: false, hasSound: true, hidden: true });
  assert.deepEqual([h.video.length, h.sound.length], [0, 1]);
});

test('what is seen at a time: bottom track first, with the place in each file; black (nothing) where no clip is', () => {
  const main = { ...openedVideo('C:/v/a.mp4', 20, counter(), { volume: 100, mute: false, hasSound: false }).video[0], start: 5, offset: 2 };
  const seen = seenAt([photo(9, 6, 2, 2), main], () => false, 6.5);
  assert.deepEqual(seen.map((x) => [x.clip.track, x.fileT]), [[0, 3.5], [2, 0]]);
  assert.equal(seenAt([main], () => false, 1).length, 0, 'before the moved video: black');
  assert.equal(seenAt([main], (t) => t === 0, 6).length, 0, 'a hidden track is not seen');
});

test('linked clips move together; parts take the pieces inside them with their place in the file', () => {
  const s = openedVideo('C:/v/a.mp4', 20, counter(), { volume: 100, mute: false, hasSound: true });
  const id = s.video[0].id;
  assert.deepEqual(linkedIds(s, id), { video: [id], sound: [s.sound[0].id] });
  assert.deepEqual(linkedIds({ video: [photo(9, 0, 2, 1)], sound: [] }, 9), { video: [9], sound: [] });
  const pieces = piecesIn([{ ...s.video[0], start: 5, offset: 2, length: 10 }], 8, 20);
  assert.deepEqual(pieces.map((p) => [p.at, p.length, p.fileFrom]), [[0, 7, 5]]);
});

test('a linked sound takes its picture\'s place; a Razor cut on one side cuts the other and pairs the pieces again', () => {
  const s = openedVideo('C:/v/a.mp4', 20, counter(), { volume: 100, mute: false, hasSound: true });
  const moved = [{ ...s.video[0], start: 4, offset: 1, length: 12 }];
  const snd = followLinks(moved, s.sound);
  assert.deepEqual([snd[0].start, snd[0].offset, snd[0].length], [4, 1, 12]);
  assert.equal(followLinks(moved, [{ ...s.sound[0], link: undefined }])[0].start, 0, 'unlinked: stays');
  // V1 cut at 8 (the second piece keeps the link, as splitClip copies it).
  const cutV = [{ ...s.video[0], length: 8 }, { ...s.video[0], id: 50, start: 8, offset: 8, length: 12 }];
  let n = 100;
  const ids = { video: () => ++n, sound: () => ++n, link: () => ++n };
  const r = relink(cutV, s.sound, ids);
  assert.deepEqual(r.sound.map((c) => [c.start, c.offset, c.length]), [[0, 0, 8], [8, 8, 12]]);
  assert.equal(r.video[0].link, r.sound[0].link, 'first pieces keep their link');
  assert.equal(r.video[1].link, r.sound[1].link);
  assert.notEqual(r.video[1].link, r.video[0].link, 'second pieces have a new one');
  // Both cut (Shift + Razor): paired by place.
  const both = relink(cutV, [{ ...s.sound[0], length: 8 }, { ...s.sound[0], id: 70, start: 8, offset: 8, length: 12 }], ids);
  assert.equal(both.video[1].link, both.sound[1].link);
  assert.notEqual(both.video[1].link, both.video[0].link);
});

test('overlaps on a track are found; the place in a clip\'s file', () => {
  assert.equal(overlapping([{ track: 0, start: 0, length: 5 }, { track: 0, start: 4, length: 2 }]), true);
  assert.equal(overlapping([{ track: 0, start: 0, length: 5 }, { track: 1, start: 4, length: 2 }, { track: 0, start: 5, length: 1 }]), false);
  assert.equal(fileTime({ start: 10, offset: 2 }, 13), 5);
  assert.equal(fileTime({ start: 10, offset: 2, image: true }, 13), 0);
});
