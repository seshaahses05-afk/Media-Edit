// Unit tests for Reel edit transitions: transitions on the reel clock, stickers, and the cover in exports.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { reelFromRange, splitAt, setTrans, reelLength, partStart, locate, transitionAt, transDur, partsFromSaved, TRANS_LIST, xfadeName } = require('../../dist/node/core/reel/reel.js');
const { newSticker, stickersAt, stickersFromSaved } = require('../../dist/node/core/reel/reel-items.js');
const { buildEditPlan } = require('../../dist/node/services/ffmpeg/edit.js');

test('a transition overlaps two parts: the reel is shorter and the next part starts earlier', () => {
  let parts = splitAt(reelFromRange(0, 8), 4);
  parts = setTrans(parts, parts[0].id, { kind: 'fade', dur: 1 });
  assert.equal(reelLength(parts), 7);
  assert.equal(partStart(parts, 1), 3);
  assert.deepEqual(locate(parts, 3.5), { index: 1, src: 4.5 }, 'the part coming in plays during the transition');
  assert.deepEqual(transitionAt(parts, 3.5), { index: 0, kind: 'fade', p: 0.5 });
  assert.equal(transitionAt(parts, 4.5), null);
  assert.equal(transDur(setTrans(parts, parts[0].id, { kind: 'slide', dur: 9 }), 0), 2, 'never more than half a part');
  assert.equal(splitAt(parts, 1)[0].trans, undefined, 'a split keeps the transition on the second half only');
  const back = partsFromSaved(parts.map(({ id, ...p }) => p), 24);
  assert.deepEqual(back[0].trans, { kind: 'fade', dur: 1 });
});

test('stickers show for their time; saved ones are checked', () => {
  const s = newSticker(2, 10, 'emoji', '❤️');
  assert.equal(stickersAt([s], 3).length, 1);
  assert.equal(stickersAt([s], 6).length, 0);
  assert.equal(stickersFromSaved([{ kind: 'emoji', value: 'not an emoji', start: 0, length: 1 }]).length, 0);
  assert.equal(stickersFromSaved([{ kind: 'shape', value: 'heart', start: 0, length: 1, size: 500 }])[0].size, 80);
});

test('export: xfade / acrossfade between parts with a transition, concat without; a cover adds two short steps', () => {
  const req = {
    source: 'C:/v/a.mp4', kind: 'reframe', segments: [{ start: 0, end: 4 }, { start: 4, end: 8 }, { start: 8, end: 12 }], name: 'x', save: 'exact', format: 'h264',
    fadeIn: 0, fadeOut: 0, volume: 1, mute: false, rotate: 0, sounds: [],
    reframe: { width: 1080, height: 1920, fill: 'crop', color: '#000000', position: 50, keys: [], smooth: 50 },
    reel: { speeds: [1, 1, 1], look: { preset: 'none', brightness: 0, contrast: 0, saturation: 0 }, trans: [{ kind: 'zoom', dur: 1 }, null, null], cover: 2 },
  };
  const info = { codec: 'h264', hasAudio: true, hasVideo: true, rotationCw: 0, ext: '.mp4' };
  const plan = buildEditPlan(req, info, 'C:/v/o.mp4', 'C:/t');
  assert.equal(plan.steps.length, 3);
  const g = plan.steps[0].args[plan.steps[0].args.indexOf('-filter_complex') + 1];
  assert.match(g, /\[w0\]\[w1\]xfade=transition=zoomin:duration=1:offset=3\[jv1\]/);
  assert.match(g, /\[b0\]\[b1\]acrossfade=d=1\[ja1\]/);
  assert.match(g, /\[jv1\]\[ja1\]\[w2\]\[b2\]concat=n=2:v=1:a=1\[vc\]\[ac\]/);
  assert.match(g, /fps=30\[w0\]/, 'one frame rate for xfade');
  assert.equal(plan.steps[0].seconds, 11);
  assert.match(plan.steps[1].args.join(' '), /-ss 2 -i C:.t.reel\.mp4 -frames:v 1/);
  assert.match(plan.steps[2].args.join(' '), /-disposition:v:1 attached_pic/);
  assert.equal(plan.cover, 'C:/t/cover.jpg'.split('/').join(require('node:path').sep));
});

test('20 transitions, each made by its own FFmpeg xfade; an unknown one falls back to a cross-fade', () => {
  assert.equal(TRANS_LIST.length, 20);
  assert.equal(new Set(TRANS_LIST.map(([id]) => id)).size, 20);
  assert.equal(new Set(TRANS_LIST.map(([, , x]) => x)).size, 20);
  assert.equal(xfadeName('circleopen'), 'circleopen');
  assert.equal(xfadeName('diagonal'), 'diagtl');
  assert.equal(xfadeName('nope'), 'fade');
  const saved = partsFromSaved([{ id: 1, start: 0, end: 4, speed: 1, trans: { kind: 'pixelize', dur: 0.5 } }, { id: 2, start: 4, end: 8, speed: 1, trans: { kind: 'nope', dur: 1 } }], 8);
  assert.deepEqual(saved.map((p) => p.trans?.kind ?? null), ['pixelize', null]);
});
