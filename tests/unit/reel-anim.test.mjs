// Unit tests for Reel edit animations: parts and texts coming in and going out, the same formula for
// the preview and the export, and the export command.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { ANIMS, shape, stateOf, animAt, animDurs, animExpr, STILL } = require('../../dist/node/core/reel/anim.js');
const { TEXT_ANIMS, textStateOf, textAnimAt } = require('../../dist/node/core/reel/text-anim.js');
const { reelFromRange, splitAt, partsFromSaved } = require('../../dist/node/core/reel/reel.js');
const { textsFromSaved } = require('../../dist/node/core/reel/reel-items.js');
const { buildEditPlan } = require('../../dist/node/services/ffmpeg/edit.js');

/** Evaluates an FFmpeg expression the way FFmpeg would (only the functions the animations use). */
function ffEval(expr, vars) {
  const js = expr.replace(/\\,/g, ',').replace(/\bif\(/g, 'IF(');
  const names = Object.keys(vars);
  return new Function(...names, `const { sin, cos, abs, max, min } = Math; const clip = (x, a, b) => Math.min(b, Math.max(a, x));
    const IF = (c, a, b) => (c ? a : b), lt = (a, b) => (a < b ? 1 : 0), gt = (a, b) => (a > b ? 1 : 0); return ${js};`)(...names.map((n) => vars[n]));
}

test('15 part animations and 11 text animations; every one ends settled', () => {
  assert.equal(ANIMS.length, 15);
  assert.equal(TEXT_ANIMS.length, 11);
  for (const [k] of ANIMS) for (const out of [false, true]) {
    const s = stateOf(k, out, 0.5, 1);
    for (const key of Object.keys(STILL)) assert.ok(Math.abs(s[key] - STILL[key]) < 1e-9, `${k} ${out ? 'out' : 'in'} ${key}`);
  }
  for (const [k] of TEXT_ANIMS) for (const out of [false, true]) assert.equal(textStateOf(k, out, 1).alpha, 1, k);
});

test('slides leave the way they move; fade starts black; zoom in grows from nothing', () => {
  assert.equal(stateOf('slideleft', false, 0.5, 0).dx, 1, 'comes in from the right');
  assert.equal(stateOf('slideleft', true, 0.5, 0).dx, -1, 'goes out to the left');
  assert.equal(stateOf('fade', false, 0.5, 0).alpha, 0);
  assert.ok(stateOf('zoomin', false, 0.5, 0).sx < 0.05);
  assert.ok(Math.abs(stateOf('zoomin', true, 0.5, 0).sx - 1.6) < 1e-9, 'zoom in going out grows past the frame');
});

test('the export expression gives the same numbers as the preview', () => {
  for (const [k] of ANIMS) {
    const f = shape(k, false, 0.5);
    for (const key of Object.keys(f)) for (const p of [0, 0.13, 0.5, 0.77, 1]) {
      assert.ok(Math.abs(ffEval(f[key].s('p'), { p }) - f[key].v(p)) < 1e-4, `${k} ${key} at ${p}`);
    }
  }
  // In and out together, over a 3 s part.
  const a = { animIn: { kind: 'spin', dur: 1 }, animOut: { kind: 'stretch', dur: 0.5 } };
  for (const key of ['rot', 'sx', 'sy']) for (const t of [0, 0.4, 0.99, 1.5, 2.6, 2.9]) {
    assert.ok(Math.abs(ffEval(animExpr(a, 3, key), { t }) - animAt(a, t, 3)[key]) < 1e-4, `${key} at ${t}`);
  }
  assert.equal(animExpr(a, 3, 'dx'), null, 'nothing moves sideways');
});

test('each animation is at most half the part; split keeps the way in on the first half, the way out on the second', () => {
  assert.deepEqual(animDurs({ animIn: { kind: 'fade', dur: 1.5 }, animOut: { kind: 'pop', dur: 1 } }, 2), { din: 1, dout: 1 });
  const [p] = reelFromRange(0, 10);
  const parts = splitAt([{ ...p, animIn: { kind: 'jump', dur: 1 }, animOut: { kind: 'swing', dur: 0.5 } }], 4);
  assert.equal(parts[0].animIn.kind, 'jump');
  assert.equal(parts[0].animOut, undefined);
  assert.equal(parts[1].animIn, undefined);
  assert.equal(parts[1].animOut.kind, 'swing');
});

test('saved animations are read back; unknown ones are dropped', () => {
  const parts = partsFromSaved([{ start: 0, end: 4, speed: 1, animIn: { kind: 'pop', dur: 1 }, animOut: { kind: 'nope', dur: 1 } }, { start: 4, end: 8, speed: 1, animIn: { kind: 'flip', dur: 0.7 } }], 8);
  assert.deepEqual(parts.map((x) => [x.animIn?.kind ?? null, x.animOut?.kind ?? null]), [['pop', null], [null, null]]);
  const [t] = textsFromSaved([{ text: 'Hi', start: 1, length: 3, animIn: { kind: 'typewriter', dur: 1.5 }, animOut: { kind: 'jump', dur: 1 } }]);
  assert.equal(t.animIn.kind, 'typewriter');
  assert.equal(t.animOut, undefined, 'Jump is a part animation, not a text one');
});

test('text animations: typewriter types the words in; still outside its in and out', () => {
  const t = { start: 2, length: 4, animIn: { kind: 'typewriter', dur: 1 }, animOut: { kind: 'fade', dur: 0.5 } };
  assert.equal(textAnimAt(t, 2.5).chars, 0.5);
  assert.equal(textAnimAt(t, 4).chars, 1);
  assert.equal(textAnimAt(t, 4).alpha, 1);
  assert.equal(textAnimAt(t, 5.75).alpha, 0.5);
});

test('export: an animated part is moved over black frame by frame; Fade uses fade; text frames come as a numbered series', () => {
  const req = {
    source: 'C:/v/a.mp4', kind: 'reframe', segments: [{ start: 0, end: 4 }, { start: 4, end: 8 }], name: 'x', save: 'exact', format: 'h264',
    fadeIn: 0, fadeOut: 0, volume: 1, mute: false, rotate: 0, sounds: [],
    reframe: { width: 1080, height: 1920, fill: 'crop', color: '#000000', position: 50, keys: [], smooth: 50 },
    reel: {
      speeds: [1, 2], look: { preset: 'none', brightness: 0, contrast: 0, saturation: 0 },
      anims: [{ animIn: { kind: 'spin', dur: 0.5 } }, { animIn: { kind: 'fade', dur: 1 }, animOut: { kind: 'slideleft', dur: 0.5 } }],
      texts: [{ path: 'C:/t/still.png', start: 1, end: 2 }, { path: 'C:/t/seq/f_%03d.png', start: 0.5, end: 1, seq: true }],
    },
  };
  const plan = buildEditPlan(req, { codec: 'h264', hasAudio: true, hasVideo: true, rotationCw: 0, ext: '.mp4' }, 'C:/v/o.mp4', 'C:/t');
  const args = plan.steps[0].args, g = args[args.indexOf('-filter_complex') + 1];
  assert.match(g, /\[v0\]setpts=\(PTS-STARTPTS\)\/1,format=rgba,rotate=a=if\(lt\(t\\,0\.5\)/);
  assert.match(g, /color=c=black:s=1080x1920:r=30:d=4\[bg0\]/);
  assert.match(g, /\[bg0\]\[ma0\]overlay=x=\(W-w\)\/2\+\(0\)\*W/);
  assert.match(g, /\[v1\]setpts=\(PTS-STARTPTS\)\/2,format=rgba\[ma1\]/, 'the second part only slides: no turn, no scale');
  assert.match(g, /color=c=black:s=1080x1920:r=30:d=2\[bg1\]/, 'two seconds at 2×');
  assert.match(g, /shortest=1,fade=t=in:st=0:d=1,format=yuv420p/);
  assert.match(g, /fps=30\[w0\]/);
  assert.match(args.join(' '), /-framerate 30 -start_number 0 -i C:\/t\/seq\/f_%03d\.png/);
  assert.match(g, /setpts=PTS-STARTPTS\+0\.5\/TB/);
});
