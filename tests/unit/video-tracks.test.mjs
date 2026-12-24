// Unit tests for the Video tool's video tracks: placing, fades, sizing, saving and the export command.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { vIsFree, vPlaceTrack, opacityAt, overlayBox, overlayList, vTracksFromSaved, vClipsFromSaved } = require('../../dist/node/core/edit/video-tracks.js');
const { trimmedClip } = require('../../dist/node/core/edit/sound-tracks.js');
const { buildEditPlan } = require('../../dist/node/services/ffmpeg/edit.js');

const clip = (id, track, start, length, more = {}) => ({
  id, path: `C:/v/${id}.mp4`, name: `${id}.mp4`, image: false, start, offset: 0, length, track, fileDur: 60,
  x: 50, y: 50, size: 100, opacity: 100, fadeIn: 0, fadeOut: 0, ...more,
});

test('clips never overlap on a track; V1 is a track like the others; locked tracks are skipped', () => {
  const clips = [clip(1, 1, 2, 4), clip(2, 0, 0, 20)];
  assert.equal(vIsFree(clips, 0, 10, 12), false, 'V1 holds the opened video');
  assert.equal(vIsFree(clips, 0, 20, 22), true, 'after it V1 is free');
  assert.equal(vIsFree(clips, 1, 5, 8), false);
  assert.equal(vIsFree(clips, 1, 6, 8), true);
  assert.equal(vPlaceTrack(clips, 3, 1, 3, 5), 2);
  assert.equal(vPlaceTrack([], 3, 1, 0, 1, (i) => i !== 1), 2, 'locked V2 skipped');
  assert.equal(vPlaceTrack(clips, 2, 1, 3, 5), -1, 'V1 and V2 are taken there');
  assert.equal(vPlaceTrack(clips, 2, 1, 21, 23), 1);
  assert.equal(vPlaceTrack([clip(1, 1, 20, 4)], 2, 1, 21, 23), 0, 'round to V1 when V2 is taken');
});

test('opacity follows the fades and is 0 outside the clip', () => {
  const c = clip(1, 1, 10, 4, { opacity: 80, fadeIn: 1, fadeOut: 2 });
  assert.equal(opacityAt(c, 9.9), 0);
  assert.ok(Math.abs(opacityAt(c, 10.5) - 0.4) < 1e-9);
  assert.ok(Math.abs(opacityAt(c, 11.5) - 0.8) < 1e-9);
  assert.ok(Math.abs(opacityAt(c, 13) - 0.4) < 1e-9);
  assert.equal(opacityAt(c, 14), 0);
});

test('a clip fits the frame keeping its shape, times its size, centred at x / y', () => {
  const b = overlayBox({ x: 50, y: 50, size: 100 }, 1080, 1920, 1920, 1080);
  assert.deepEqual([Math.round(b.w), Math.round(b.h), Math.round(b.left), Math.round(b.top)], [608, 1080, 656, 0]);
  const s = overlayBox({ x: 75, y: 25, size: 50 }, 1920, 1080, 1920, 1080);
  assert.deepEqual([s.w, s.h, s.left, s.top], [960, 540, 960, 0]);
});

test('photos can be stretched both ways; videos stop at the file', () => {
  const photo = clip(1, 1, 5, 5, { image: true, fileDur: 86400 });
  const p = trimmedClip(photo, 'start', -3, 60);
  assert.deepEqual([p.start, p.offset, p.length], [2, 0, 8]);
  assert.equal(trimmedClip(clip(2, 1, 5, 5), 'start', -3, 60).start, 5, 'video starting at its file start');
});

test('export list: hidden tracks left out, bottom track first, opacity 0–1', () => {
  const tracks = [{ hidden: false }, { hidden: false }, { hidden: true }, { hidden: false }];
  const list = overlayList([clip(1, 3, 0, 2, { opacity: 50 }), clip(2, 1, 1, 2), clip(3, 2, 0, 2)], tracks);
  assert.deepEqual(list.map((o) => o.path), ['C:/v/2.mp4', 'C:/v/1.mp4']);
  assert.equal(list[1].opacity, 0.5);
});

test('saved marks: tracks at least V1 + V2; malformed or overlapping clips left out', () => {
  const tracks = vTracksFromSaved([{ hidden: true }]);
  assert.equal(tracks.length, 2);
  assert.equal(tracks[0].hidden, true);
  let n = 1;
  const clips = vClipsFromSaved([
    { path: 'C:/a.mp4', start: 0, offset: 0, length: 5, track: 1, fileDur: 9 },
    { path: 'C:/b.mp4', start: 2, offset: 0, length: 5, track: 1 },
    { path: 'C:/c.png', image: true, start: 1, offset: 7, length: 3, track: 1 },
    { path: 'C:/d.mp4', start: 1, offset: 0, length: 3, track: 0 },
  ], 2, () => n++);
  assert.deepEqual(clips.map((c) => c.path), ['C:/a.mp4']);
});

test('export command lays clips over the picture, then fades the whole part', () => {
  const req = {
    source: 'C:/v/main.mp4', kind: 'trim', segments: [{ start: 2, end: 12 }], name: 'x', save: 'exact', format: 'h264',
    fadeIn: 1, fadeOut: 0, volume: 1, mute: false, rotate: 90, sounds: [],
    overlays: [
      { path: 'C:/v/logo.png', image: true, start: 0, offset: 0, length: 20, x: 90, y: 10, size: 20, opacity: 0.5, fadeIn: 0, fadeOut: 0 },
      { path: 'C:/v/broll.mp4', image: false, start: 5, offset: 3, length: 4, x: 50, y: 50, size: 100, opacity: 1, fadeIn: 0.5, fadeOut: 1 },
    ],
  };
  const info = { codec: 'h264', hasAudio: true, hasVideo: true, rotationCw: 0, ext: '.mp4', width: 1920, height: 1080 };
  const args = buildEditPlan(req, info, 'C:/v/out.mp4', 'C:/tmp').steps[0].args;
  const graph = args[args.indexOf('-filter_complex') + 1];
  const joined = args.join(' ');
  assert.match(joined, /-loop 1 -framerate 30 -t 10 -i C:\/v\/logo\.png/, 'photo repeated for the part');
  assert.match(joined, /-ss 3 -t 4 -i C:\/v\/broll\.mp4/, 'b-roll read from the right point');
  // Turned 90°: the frame is 1080 × 1920, so 20 % fits 216 × 384.
  assert.match(graph, /scale=w=216:h=384:force_original_aspect_ratio=decrease/);
  assert.match(graph, /colorchannelmixer=aa=0\.5/);
  assert.match(graph, /fade=t=in:st=0:d=0\.5:alpha=1,fade=t=out:st=3:d=1:alpha=1,setpts=PTS-STARTPTS\+3\/TB/);
  assert.match(graph, /overlay=x='W\*0\.9-w\/2':y='H\*0\.1-h\/2'.*enable='between\(t,0,10\)'/);
  assert.match(graph, /enable='between\(t,3,7\)'\[q\d\];\[q\d\]fade=t=in:st=0:d=1,format=yuv420p\[v0\]/, 'part fade after the clips');
  assert.ok(!/transpose=1,fade/.test(graph), 'no fade before the clips are laid over');
});

// Text clips on the video tracks:, on any track, a higher track on top.
test('text clips: made on a track, drawn by the clip, saved and read back, kept out of the old overlay list, laid in track order for export', () => {
  const { newTextClip, clipText, TEXT_PATH, TEXT_SECONDS } = require('../../dist/node/core/edit/video-tracks.js');
  const { seqOutClips } = require('../../dist/node/core/edit/seq-out.js');
  const words = { id: 7, text: 'Hello', font: 'Segoe UI', bold: true, size: 9, color: '#FFFFFF', style: 'plain', x: 50, y: 50, start: 0, length: 5 };
  const t = newTextClip(10, words, 2, 3, 40, 20);
  assert.equal(t.path, TEXT_PATH);
  assert.equal(t.length, TEXT_SECONDS);
  assert.equal(t.track, 3);
  assert.equal(t.image, true, 'no file to play: laid like a photo');
  // Drawn where the clip is, at its size, on the sequence clock.
  const drawn = clipText({ ...t, size: 200 });
  assert.deepEqual([drawn.x, drawn.y, drawn.size, drawn.start, drawn.length], [40, 20, 18, 2, 5]);
  assert.equal(clipText(clip(1, 1, 0, 5)), null);
  // Saved and read back (V1 too); a broken text is left out.
  const { id: _i, name: _n, ...saved } = t;
  let n = 1;
  const back = vClipsFromSaved([saved, { ...saved, track: 0, start: 20 }, { ...saved, start: 40, text: { nope: 1 } }], 5, () => n++, 0);
  assert.equal(back.length, 2);
  assert.equal(back[0].text.text, 'Hello');
  assert.equal(back[0].name, 'Hello');
  assert.equal(back[1].track, 0, 'text on V1 is allowed');
  // Not an overlay file for the old export; in the sequence export it is laid in its track's place, text attached.
  assert.equal(overlayList([t, clip(2, 1, 0, 5)], [{}, {}, {}, {}].map(() => ({ hidden: false, locked: false, thumbs: false }))).length, 1);
  const tracks = [0, 1, 2, 3].map(() => ({ hidden: false, locked: false, thumbs: false }));
  const out = seqOutClips({ path: 'C:/v/2.mp4', video: [t, clip(2, 2, 0, 10), clip(3, 0, 0, 10)], vtracks: tracks, sound: [], stracks: [] });
  assert.deepEqual(out.map((c) => c.track), [0, 2, 3], 'bottom track first: the text on V4 is drawn over V3');
  assert.equal(out[2].text.text, 'Hello');
  assert.equal(out[2].text.x, 40);
});

// Animated text clips in the export: frames, 30 a second, read from where the piece starts; only the app's own
// name_%03d.png frames with their first frame there are let through.
test('text animation frames: the export reads them from the piece start; the check lets only real frame runs through', async () => {
  const { seqGraph } = require('../../dist/node/services/ffmpeg/seq-graph.js');
  const { cleanSeq } = require('../../dist/node/main/jobs/clean-seq.js');
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const base = { track: 1, offset: 0, x: 50, y: 50, size: 100, opacity: 1, fadeIn: 0, fadeOut: 0, image: true };
  const req = { rotate: 0, fadeIn: 0, fadeOut: 0, seq: { width: 1920, height: 1080, fps: 25, fill: 'black', color: '#000000', clips: [
    { ...base, path: 'C:/t/seq-1/f_%03d.png', frames: true, start: 1, length: 1 },
    { ...base, path: 'C:/t/text-1.png', start: 2, length: 3 },
  ] } };
  const whole = seqGraph(req, 0, { start: 0, end: 6 }, 1).inputs.join(' ');
  assert.match(whole, /-framerate 30 -start_number 0 -t 1 -i C:\/t\/seq-1\/f_%03d\.png/);
  assert.match(whole, /-loop 1 -framerate 25 -t 3 -i C:\/t\/text-1\.png/);
  // A part starting half a second into the animation reads from frame 15.
  assert.match(seqGraph(req, 0, { start: 1.5, end: 6 }, 1).inputs.join(' '), /-start_number 15 -t 0\.5 /);
  const dir = mkdtempSync(join(tmpdir(), 'vo-frames-'));
  try {
    mkdirSafe(join(dir, 'run'));
    writeFileSync(join(dir, 'run', 'f_000.png'), 'x');
    const ok = join(dir, 'run', 'f_%03d.png');
    const seq = cleanSeq({ width: 1920, height: 1080, fps: 25, fill: 'black', color: '#000000', clips: [
      { ...base, path: ok, frames: true, start: 0, length: 1 },
      { ...base, path: join(dir, 'none', 'f_%03d.png'), frames: true, start: 0, length: 1 },
      { ...base, path: join(dir, 'run', 'other.mp4'), frames: true, start: 0, length: 1 },
    ] });
    assert.deepEqual(seq.clips.map((c) => [c.path, c.frames]), [[ok, true]]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

function mkdirSafe(p) { require('node:fs').mkdirSync(p, { recursive: true }); }

// The parts' texts as text clips: the part a text belongs to is saved with it; a broken link is left off.
test('part texts: the part link is saved and read back; only on a text clip, only when whole', () => {
  const { newTextClip } = require('../../dist/node/core/edit/video-tracks.js');
  const words = { id: 1, text: 'Part 1 of 2', font: 'Segoe UI', bold: true, size: 6, color: '#FFFFFF', style: 'outline', x: 50, y: 50, start: 0, length: 2, partNo: true, auto: true };
  const t = { ...newTextClip(5, words, 0.5, 1), length: 2, part: { id: 3, from: 0.5, to: 2.5 } };
  const { id: _i, name: _n, ...saved } = t;
  let n = 1;
  const back = vClipsFromSaved([saved, { ...saved, track: 2, part: { id: 'x', from: 0, to: 1 } }, { ...clip(9, 3, 0, 2), part: { id: 3, from: 0, to: 2 } }], 5, () => n++, 0);
  assert.deepEqual(back[0].part, { id: 3, from: 0.5, to: 2.5 });
  assert.equal(back[0].text.partNo, true);
  assert.equal(back[0].text.auto, true);
  assert.equal(back[1].part, undefined, 'a broken link is left off');
  assert.equal(back[2].part, undefined, 'only a text clip belongs to a part');
});
