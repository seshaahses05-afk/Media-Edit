// Unit tests for Reel edit step 1: parts, splits, trims, speeds, looks and the export command.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { reelFromRange, reelLength, locate, splitAt, trimPart, movePart, setSpeed, atempoChain, reelTimeOf, partsFromSaved, MIN_PART } = require('../../dist/node/core/reel/reel.js');
const { lookFilter, isPlainLook, lookParts, lookFromSaved, NO_LOOK } = require('../../dist/node/core/reel/look.js');
const { buildEditPlan } = require('../../dist/node/services/ffmpeg/edit.js');

test('split, speed and order give the reel its length and clock', () => {
  let parts = reelFromRange(2, 12);
  parts = splitAt(parts, 4);
  assert.deepEqual(parts.map((p) => [p.start, p.end]), [[2, 6], [6, 12]]);
  parts = setSpeed(parts, new Set([parts[0].id]), 2);
  assert.equal(reelLength(parts), 2 + 6);
  assert.deepEqual(locate(parts, 1), { index: 0, src: 4 });
  assert.deepEqual(locate(parts, 3), { index: 1, src: 7 });
  assert.equal(reelTimeOf(parts, 1, 7), 3);
  parts = movePart(parts, parts[1].id, -1);
  assert.deepEqual(parts.map((p) => p.start), [6, 2]);
  assert.equal(splitAt(parts, 0.05).length, 2, 'too close to an end: no split');
});

test('trims stay inside the video and leave at least the shortest part', () => {
  const [p] = reelFromRange(2, 12);
  assert.equal(trimPart([p], p.id, 'start', -5, 24)[0].start, 0);
  assert.equal(trimPart([p], p.id, 'start', 50, 24)[0].start, 12 - MIN_PART);
  assert.equal(trimPart([p], p.id, 'end', 50, 24)[0].end, 24);
});

test('speeds outside 0.5 … 2 are made of several sound steps', () => {
  assert.deepEqual(atempoChain(1), []);
  assert.deepEqual(atempoChain(0.25), ['atempo=0.5', 'atempo=0.5']);
  assert.deepEqual(atempoChain(3), ['atempo=2', 'atempo=1.5']);
  assert.deepEqual(atempoChain(4), ['atempo=2', 'atempo=2']);
});

test('looks: plain changes nothing; others give FFmpeg filters in the preview order', () => {
  assert.ok(isPlainLook(NO_LOOK));
  assert.equal(lookFilter(NO_LOOK), '');
  const bw = lookParts({ ...NO_LOOK, preset: 'bw' }).matrix;
  assert.ok(Math.abs(bw[0] - bw[3]) < 1e-9 && Math.abs(bw[1] - bw[4]) < 1e-9, 'B&W rows are equal');
  const f = lookFilter({ preset: 'none', brightness: 10, contrast: 20, saturation: 0 });
  assert.match(f, /^format=rgb24,lutrgb=r='clip\(clip\(val\*1\.2\+-25\.5/);
  assert.ok(!f.includes('colorchannelmixer'), 'no matrix when only contrast / brightness change');
  assert.deepEqual(lookFromSaved({ preset: 'nope', brightness: 999 }), { preset: 'none', brightness: 50, contrast: 0, saturation: 0 });
});

test('saved parts are checked', () => {
  const p = partsFromSaved([{ start: 1, end: 3, speed: 2 }, { start: 5, end: 4 }, { start: 2, end: 30, speed: 7 }], 24);
  assert.deepEqual(p.map((x) => [x.start, x.end, x.speed]), [[1, 3, 2], [2, 24, 1]]);
});

test('a reel export plays its parts in order, each at its speed, with the look, then joins them', () => {
  const req = {
    source: 'C:/v/a.mp4', kind: 'reframe', segments: [{ start: 6, end: 12 }, { start: 2, end: 6 }], name: 'x', save: 'exact', format: 'h264',
    fadeIn: 0, fadeOut: 0, volume: 1, mute: false, rotate: 0, sounds: [],
    reframe: { width: 1080, height: 1920, fill: 'crop', color: '#000000', position: 50, keys: [], smooth: 50 },
    reel: { speeds: [1, 2], look: { preset: 'warm', brightness: 0, contrast: 0, saturation: 0 } },
  };
  const info = { codec: 'h264', hasAudio: true, hasVideo: true, rotationCw: 0, ext: '.mp4', width: 1920, height: 1080 };
  const step = buildEditPlan(req, info, 'C:/v/o.mp4', 'C:/t').steps[0];
  const args = step.args, g = args[args.indexOf('-filter_complex') + 1];
  assert.match(args.join(' '), /-ss 6 -t 6 -i C:\/v\/a\.mp4 -ss 2 -t 4 -i C:\/v\/a\.mp4/);
  assert.match(g, /\[v1\]setpts=\(PTS-STARTPTS\)\/2,format=rgb24,colorchannelmixer=/);
  assert.match(g, /\[a1\]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,atempo=2\[b1\]/);
  // Every part gets the same picture and sound format; the joined reel then gets its texts and music ([vc], [ac]).
  assert.match(g, /\[w0\]\[b0\]\[w1\]\[b1\]concat=n=2:v=1:a=1\[vc\]\[ac\]/);
  assert.ok(!/\[rb\]/.test(g), 'each part has its own labels');
  assert.equal(step.seconds, 6 + 2);
});
