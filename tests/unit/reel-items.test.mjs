// Unit tests for Reel edit's added clips, music and text, and their export command.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { addClip, reelFromRange, trimPart, partsFromSaved, reelLength } = require('../../dist/node/core/reel/reel.js');
const { addMusic, musicFree, moveItem, trimItem, newText, textsAt, musicFromSaved, textsFromSaved } = require('../../dist/node/core/reel/reel-items.js');
const { buildEditPlan } = require('../../dist/node/services/ffmpeg/edit.js');

test('added clips: a photo lasts 3 s and stretches freely; a video stops at its own end', () => {
  let parts = reelFromRange(2, 10);
  parts = addClip(parts, { src: 'C:/p.jpg', image: true, hasAudio: false, fileDur: 0 }, 0);
  parts = addClip(parts, { src: 'C:/v.mp4', image: false, hasAudio: true, fileDur: 6 }, -1);
  assert.deepEqual(parts.map((p) => [p.start, p.end, p.src ?? 'main']), [[2, 10, 'main'], [0, 3, 'C:/p.jpg'], [0, 6, 'C:/v.mp4']]);
  assert.equal(reelLength(parts), 17);
  assert.equal(trimPart(parts, parts[1].id, 'end', 10, 24)[1].end, 13, 'a photo can be longer than the video');
  assert.equal(trimPart(parts, parts[2].id, 'end', 10, 24)[2].end, 6, 'a clip stops at its file end');
  const back = partsFromSaved(parts.map(({ id, ...p }) => p), 24);
  assert.deepEqual(back.map((p) => [p.src ?? 'main', p.image ?? false, p.hasAudio ?? false]), [['main', false, false], ['C:/p.jpg', true, false], ['C:/v.mp4', false, true]]);
});

test('music never overlaps; it is cut to fit before the next clip and the reel end', () => {
  const a = addMusic([], { path: 'C:/m.mp3', fileDur: 60 }, 2, 20);
  assert.deepEqual([a.start, a.length], [2, 18]);
  const list = [{ ...a, length: 4 }];
  assert.equal(addMusic(list, { path: 'C:/n.mp3', fileDur: 60 }, 3, 20), null, 'inside another clip');
  const b = addMusic([{ ...a, start: 10, length: 4 }], { path: 'C:/n.mp3', fileDur: 60 }, 1, 20);
  assert.equal(b.length, 9, 'stops at the next clip');
  assert.ok(musicFree(list, 6, 8) && !musicFree(list, 5, 7));
  const t = trimItem({ ...a, offset: 5 }, 'start', -10, 20);
  assert.deepEqual([t.start, t.offset], [0, 3], 'the left end stops at the file start');
  assert.equal(moveItem(a, 100, 20).start, 20 - 0.2);
});

test('texts show for their time; saved items are checked', () => {
  const t = newText(4, 20, 'Arial');
  assert.deepEqual([t.start, t.length, t.font], [4, 3, 'Arial']);
  assert.equal(textsAt([t], 5).length, 1);
  assert.equal(textsAt([t], 7).length, 0);
  assert.equal(textsFromSaved([{ text: 'Hi', start: 1, length: 2, color: 'red', size: 99 }])[0].color, '#FFFFFF');
  assert.equal(musicFromSaved([{ path: 'C:/m.mp3', start: 0, length: 3, volume: 999 }])[0].volume, 200);
});

test('reel export: added clips filled to the frame, music mixed on the reel clock, texts laid on top', () => {
  const req = {
    source: 'C:/v/a.mp4', kind: 'reframe', segments: [{ start: 2, end: 6 }, { start: 0, end: 3 }], name: 'x', save: 'exact', format: 'h264',
    fadeIn: 0, fadeOut: 0, volume: 1, mute: false, rotate: 0, sounds: [],
    reframe: { width: 1080, height: 1920, fill: 'crop', color: '#000000', position: 50, keys: [], smooth: 50 },
    reel: { speeds: [1, 1], look: { preset: 'none', brightness: 0, contrast: 0, saturation: 0 }, videoVolume: 0.5,
      clips: [null, { path: 'C:/v/p.jpg', image: true, hasAudio: false }],
      music: [{ path: 'C:/v/m.mp3', start: 1, offset: 2, length: 5, volume: 0.8, fadeIn: 0.5, fadeOut: 1 }],
      texts: [{ path: 'C:/t/1.png', start: 2, end: 4 }] },
  };
  const info = { codec: 'h264', hasAudio: true, hasVideo: true, rotationCw: 0, ext: '.mp4' };
  const args = buildEditPlan(req, info, 'C:/v/o.mp4', 'C:/t').steps[0].args, g = args[args.indexOf('-filter_complex') + 1];
  const joined = args.join(' ');
  assert.match(joined, /-loop 1 -framerate 30 -t 3 -i C:\/v\/p\.jpg/);
  assert.match(g, /\[1:v:0\]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920/);
  assert.match(g, /anullsrc=r=48000:cl=stereo,atrim=0:3\[a1\]/, 'a photo has silence');
  assert.match(g, /volume=0\.5\[b0\]/, 'the parts\' own sound at the reel volume');
  assert.match(joined, /-loop 1 -framerate 30 -t 2 -i C:\/t\/1\.png/);
  assert.match(g, /overlay=0:0:enable='gte\(t,2\)\*lt\(t,4\)'/);
  assert.match(joined, /-ss 2 -t 5 -i C:\/v\/m\.mp3/);
  assert.match(g, /volume=0\.8,afade=t=in:st=0:d=0\.5,afade=t=out:st=4:d=1,adelay=delays=1000:all=1/);
  assert.match(g, /\[ac\]\[mu\d+\]amix=inputs=2:duration=first:normalize=0\[a\]/);
});
