// Unit tests for Reframe keyframes per property and added sound in exports.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { putKey, moveKeys, deleteKeys, editKeys, poseAtMotion, motionFromKeys, valueAt, changedProps } = require('../../dist/node/core/edit/motion.js');
const { valueExpr } = require('../../dist/node/core/edit/reframe.js');
const { buildEditPlan } = require('../../dist/node/services/ffmpeg/edit.js');

const base = { x: 50, y: 50, z: 100, r: 0 };
const empty = { pos: [], scale: [], rot: [] };

test('each property keeps its own keyframes', () => {
  let m = putKey(empty, 'rot', 2, { ...base, r: 0 }, 0.04);
  m = putKey(m, 'rot', 8, { ...base, r: 30 }, 0.04);
  m = putKey(m, 'scale', 4, { ...base, z: 150 }, 0.04);
  assert.deepEqual([m.pos.length, m.scale.length, m.rot.length], [0, 1, 2]);
  const p = poseAtMotion(5, m, 0, base);
  assert.deepEqual([p.x, p.z, p.r], [50, 150, 15]);
  // Same time again updates instead of adding.
  m = putKey(m, 'rot', 8.01, { ...base, r: 45 }, 0.04);
  assert.deepEqual(m.rot.map((k) => [k.t, k.v]), [[2, 0], [8, 45]]);
  assert.deepEqual(changedProps(base, { ...base, r: 5 }), ['rot']);
});

test('select, move, edit and delete keyframes by id', () => {
  let m = putKey(putKey(empty, 'pos', 1, base, 0.04), 'pos', 3, { ...base, x: 80 }, 0.04);
  const ids = new Set([m.pos[0].id]);
  m = moveKeys(m, ids, 1.5, 10);
  assert.deepEqual(m.pos.map((k) => k.t), [2.5, 3]);
  m = editKeys(m, ids, { x: 20, t: 0.5 });
  assert.deepEqual(m.pos.map((k) => [k.t, k.x]), [[0.5, 20], [3, 80]]);
  m = moveKeys(m, new Set(m.pos.map((k) => k.id)), 100, 10);
  assert.deepEqual(m.pos.map((k) => k.t), [10, 10]);
  assert.equal(deleteKeys(m, ids).pos.length, 1);
});

test('older single keyframes become Position (and Scale only when the zoom changed)', () => {
  const a = motionFromKeys([{ t: 0, x: 20 }, { t: 5, x: 60 }]);
  assert.deepEqual([a.pos.length, a.scale.length, a.pos[0].y], [2, 0, 20]);
  const b = motionFromKeys([{ t: 0, x: 20, z: 100 }, { t: 5, x: 60, z: 140 }]);
  assert.deepEqual(b.scale.map((k) => k.v), [100, 140]);
});

test('the FFmpeg expression for degrees matches the preview', () => {
  const keys = [{ t: 2, v: -20 }, { t: 9, v: 40 }];
  const expr = valueExpr(keys, 60, 1, 0, 1);
  const evalAt = (t) => Function('t', 'if_', 'lt', 'clip', `return ${expr.replace(/\bif\(/g, 'if_(')};`)(
    t, (c, a, b) => (c ? a : b), (a, b) => (a < b ? 1 : 0), (v, lo, hi) => Math.min(hi, Math.max(lo, v)));
  for (const out of [0, 2, 4.5, 8, 12]) assert.ok(Math.abs(evalAt(out) - valueAt(out + 1, keys, 60, 0)) < 1e-6, `at ${out}`);
});

test('added sound is mixed into each part from the right point, after the video sound', () => {
  const req = { source: 'C:\v.mp4', kind: 'join', segments: [{ start: 2, end: 6 }, { start: 10, end: 12 }], name: 'j', save: 'exact', format: 'same',
    fadeIn: 0, fadeOut: 0, volume: 1, mute: true, rotate: 0, sounds: [{ path: 'C:\m.mp3', start: 4, offset: 1, length: 7, volume: 0.5 }] };
  const a = buildEditPlan(req, { codec: 'h264', hasAudio: true, hasVideo: true, rotationCw: 0, ext: '.mp4' }, 'o.mp4', 't').steps[0].args;
  const g = a[a.indexOf('-filter_complex') + 1];
  // Part 1 (2–6 s): the sound plays from 4 s, so from 1 s into its file, delayed 2 s; part 2 (10–12 s): 7 s into it, 1 s long.
  const ss = a.map((x, i) => (x === '-i' ? [a[i - 3], a[i - 1], a[i + 1]] : null)).filter(Boolean);
  assert.deepEqual(ss.slice(2).map((x) => x.slice(0, 2)), [['1', '2'], ['7', '1']]);
  assert.match(g, /anullsrc/);
  assert.match(g, /adelay=delays=2000:all=1/);
  assert.match(g, /amix=inputs=2:duration=first:normalize=0,atrim=0:4/);
  assert.match(g, /volume=0\.5/);
});
