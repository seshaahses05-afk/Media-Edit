// Unit tests for the Video tool's sound tracks and Detach audio.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  trackGain, isFree, placeTrack, movedClip, trimmedClip, freeSpan, detachedClip, mixList, tracksFromSaved, clipsFromSaved, startTracks, MIN_CLIP,
} = require('../../dist/node/core/edit/sound-tracks.js');

const clip = (id, track, start, length, more = {}) => ({ id, path: `C:/s/${id}.wav`, name: `${id}.wav`, start, offset: 0, length, volume: 100, track, fileDur: 60, ...more });

test('mute and solo silence the right tracks', () => {
  const t = [{ mute: false, solo: false, volume: 100 }, { mute: true, solo: false, volume: 100 }, { mute: false, solo: false, volume: 50 }];
  assert.deepEqual([0, 1, 2].map((i) => trackGain(t, i)), [1, 0, 0.5]);
  t[2].solo = true;
  assert.deepEqual([0, 1, 2].map((i) => trackGain(t, i)), [0, 0, 0.5]);
});

test('clips never overlap on one track; the linked video sound fills A1', () => {
  const clips = [clip(1, 1, 2, 4)];
  assert.equal(isFree(clips, 1, 5, 8, true), false);
  assert.equal(isFree(clips, 1, 6, 8, true), true, 'touching ends are fine');
  assert.equal(isFree(clips, 0, 0, 1, true), false);
  assert.equal(isFree(clips, 0, 0, 1, false), true, 'after Detach, A1 is free where no clip is');
  assert.equal(placeTrack(clips, 3, 1, 3, 5, true), 2, 'taken on A2 → next free track');
  assert.equal(placeTrack(clips, 2, 1, 3, 5, true), -1, 'no free track → a new one is needed');
});

test('moving keeps the start inside the video and changes track', () => {
  const m = movedClip(clip(1, 1, 2, 4), -5, 3, 20);
  assert.equal(m.start, 0);
  assert.equal(m.track, 3);
  assert.equal(movedClip(clip(1, 1, 2, 4), 50, 1, 20).start, 20 - MIN_CLIP);
});

test('trimming the left end keeps the sound in place; ends stop at the file, the video and neighbours', () => {
  const c = clip(1, 1, 5, 10, { offset: 3, fileDur: 20 });
  const a = trimmedClip(c, 'start', 2, 30);
  assert.deepEqual([a.start, a.offset, a.length], [7, 5, 8]);
  const b = trimmedClip(c, 'start', -10, 30);
  assert.deepEqual([b.start, b.offset, b.length], [2, 0, 13], 'cannot go before the file start');
  assert.equal(trimmedClip(c, 'end', 100, 30).length, 17, 'cannot go past the file end');
  assert.equal(trimmedClip(c, 'end', 100, 12).length, 7, 'cannot go past the video end');
  assert.ok(Math.abs(trimmedClip(c, 'start', 100, 30).length - MIN_CLIP) < 1e-9);
  const next = clip(2, 1, 16, 2);
  const span = freeSpan([c, next, clip(3, 1, 0, 4)], c);
  assert.deepEqual(span, { lo: 4, hi: 16 });
  assert.equal(trimmedClip(c, 'end', 100, 30, span).length, 11, 'stops at the next clip');
  assert.equal(trimmedClip(c, 'start', -10, 30, span).start, 4, 'stops at the clip before');
});

test('detach makes the whole video sound a clip on A1; the mix uses clip × track volume', () => {
  const d = detachedClip(7, 'C:/v/a.mp4', 'a.mp4', 24, 80);
  assert.deepEqual([d.track, d.start, d.offset, d.length, d.orig], [0, 0, 0, 24, true]);
  const tracks = [{ mute: false, solo: false, volume: 50 }, { mute: true, solo: false, volume: 100 }];
  const mix = mixList([d, clip(1, 1, 0, 3)], tracks);
  assert.equal(mix.length, 1, 'muted track left out');
  assert.equal(mix[0].path, 'C:/v/a.mp4');
  assert.ok(Math.abs(mix[0].volume - 0.4) < 1e-9);
});

test('saved marks: older sounds without tracks are spread over free tracks', () => {
  const tracks = tracksFromSaved(undefined);
  assert.equal(tracks.length, 2);
  let n = 100;
  const raw = [{ path: 'C:/a.wav', start: 0, offset: 0, length: 5, volume: 100 }, { path: 'C:/b.wav', start: 2, offset: 0, length: 5, volume: 90 }, { path: 5 }];
  const clips = clipsFromSaved(raw, tracks, true, () => n++);
  assert.deepEqual(clips.map((c) => c.track), [1, 2]);
  assert.equal(tracks.length, 3, 'a track was added for the overlap');
  assert.equal(clips[1].fileDur, 5);
  const kept = clipsFromSaved([{ path: 'C:/v.mp4', start: 1, offset: 1, length: 4, volume: 100, track: 0, fileDur: 24, orig: true }], startTracks(), false, () => n++);
  assert.deepEqual([kept[0].track, kept[0].orig, kept[0].fileDur], [0, true, 24]);
});
