// Unit tests for Scene detect's cuts on the timeline: only the opened video's pieces are cut, at the
// right frames, nothing moves, each picture stays paired with its own sound; and Replace.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { splitAtShots, wholeVideo, shotMarks } = require('../../dist/node/core/scene/apply-shots.js');
const { relink } = require('../../dist/node/core/edit/sequence.js');

let next = 100;
const newId = () => ++next;
const ids = { video: newId, sound: newId, link: newId };
const pic = (o = {}) => ({ id: 1, path: 'a.mp4', name: 'a', image: false, start: 0, offset: 0, length: 60, track: 0, fileDur: 60, x: 50, y: 50, size: 100, opacity: 100, fadeIn: 0, fadeOut: 0, link: 1, ...o });
const snd = (o = {}) => ({ id: 2, path: 'a.mp4', name: 'a', start: 0, offset: 0, length: 60, volume: 100, track: 0, fileDur: 60, orig: true, link: 1, ...o });
const mine = (c) => c.track === 0 && c.path === 'a.mp4';
const spans = (l) => l.map((c) => [c.start, c.offset, c.length]);

test('The whole video is cut at every shot, end to end', () => {
  assert.deepEqual(spans(splitAtShots([pic()], mine, [10, 25.5], newId)), [[0, 0, 10], [10, 10, 15.5], [25.5, 25.5, 34.5]]);
});

test('Cuts out of order, on the ends or outside the piece are handled', () => {
  assert.deepEqual(spans(splitAtShots([pic({ offset: 20, length: 20 })], mine, [50, 30, 20, 40, 5], newId)), [[0, 20, 10], [10, 30, 10]]);
});

test('A trimmed piece further along the timeline is cut where the shot is in its file', () => {
  assert.deepEqual(spans(splitAtShots([pic({ start: 100, offset: 20, length: 20 })], mine, [30], newId)), [[100, 20, 10], [110, 30, 10]]);
});

test('A sped-up piece: the cut lands on the same place in the file', () => {
  const [a, b] = splitAtShots([pic({ length: 30, speed: 2 })], mine, [20], newId);
  assert.equal(a.length, 10);
  assert.equal(b.start, 10);
  assert.equal(b.offset, 20);
});

test('Other tracks and other files are left alone, and running it twice adds nothing', () => {
  const list = [pic(), pic({ id: 3, track: 1, link: undefined }), pic({ id: 4, path: 'b.mp4', start: 60, link: undefined })];
  const once = splitAtShots(list, mine, [10], newId);
  assert.equal(once.length, 4);
  assert.deepEqual(once.filter((c) => c.id === 3 || c.id === 4).map((c) => c.length), [60, 60]);
  assert.equal(splitAtShots(once, mine, [10], newId).length, 4);
});

test('Each picture piece keeps its own sound piece', () => {
  const r = relink(splitAtShots([pic()], mine, [10, 25], newId), [snd()], ids);
  assert.equal(r.video.length, 3);
  assert.equal(r.sound.length, 3);
  for (const v of r.video) {
    const s = r.sound.filter((x) => x.link === v.link);
    assert.equal(s.length, 1);
    assert.deepEqual([s[0].start, s[0].offset, s[0].length], [v.start, v.offset, v.length]);
  }
  assert.equal(new Set(r.video.map((c) => c.link)).size, 3);
});

test('Markers: on a cut timeline every shot still has its marker; outside the pieces none', () => {
  const pieces = splitAtShots([pic()], mine, [10, 25], newId);
  assert.deepEqual(shotMarks(pieces, [10, 25]), [10, 25]);
  assert.deepEqual(shotMarks([pic()], [10, 25]), [10, 25]);
  assert.deepEqual(shotMarks([pic({ start: 100, offset: 20, length: 10 })], [10, 25, 40]), [105]);
  assert.deepEqual(shotMarks([pic({ length: 30, speed: 2 })], [20]), [10]);
});

test('A thousand shots are cut quickly', () => {
  const cuts = Array.from({ length: 1000 }, (_x, i) => (i + 1) * 3);
  const t = Date.now();
  const r = relink(splitAtShots([pic({ length: 3100, fileDur: 3100 })], mine, cuts, newId), [snd({ length: 3100, fileDur: 3100 })], ids);
  assert.equal(r.video.length, 1001);
  assert.equal(r.sound.length, 1001);
  assert.ok(Date.now() - t < 3000);
});

test('Replace: the pieces become the whole video again, with its sound', () => {
  const v = [pic({ length: 10 }), pic({ id: 3, start: 10, offset: 30, length: 5, link: 2, fadeOut: 1 })];
  const s = [snd({ length: 10 }), snd({ id: 4, start: 10, offset: 30, length: 5, link: 2 })];
  const r = wholeVideo(v, s, mine);
  assert.deepEqual(spans(r.video), [[0, 0, 60]]);
  assert.equal(r.video[0].fadeOut, 1);
  assert.deepEqual(spans(r.sound), [[0, 0, 60]]);
});

test('Replace keeps music and upper tracks, and is refused when it would touch other work', () => {
  const music = snd({ id: 9, track: 1, link: undefined, path: 'm.mp3', orig: false });
  const top = pic({ id: 5, track: 1, link: undefined });
  const r = wholeVideo([pic({ length: 10 }), top], [snd({ length: 10 }), music], mine);
  assert.equal(r.video.length, 2);
  assert.equal(r.sound.length, 2);
  assert.equal(wholeVideo([pic({ length: 10 }), pic({ id: 6, path: 'b.mp4', start: 10, length: 5, link: undefined })], [], mine), null);
  assert.equal(wholeVideo([pic({ length: 10, speed: 2 })], [], mine), null);
  assert.equal(wholeVideo([pic({ length: 10 })], [snd({ length: 10 }), snd({ id: 7, start: 20, length: 5, link: undefined })], mine), null);
});
