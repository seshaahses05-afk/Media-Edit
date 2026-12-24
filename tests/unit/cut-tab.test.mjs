// Unit tests for the Video tool's Cut tab: Trim parts and Clips in one list, a joined video fading
// at its ends only, and a turned joined video saved with Exact.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { mergeParts } = require('../../dist/node/core/edit/cut-parts.js');
const { exactReason } = require('../../dist/node/core/edit/save-rules.js');
const { buildEditPlan } = require('../../dist/node/services/ffmpeg/edit.js');

test('old Trim parts and Clips become one list in time order; a range in both is kept once', () => {
  const list = mergeParts(
    [{ id: 7, name: 'Vows', inS: 5, outS: 6, on: false }, { id: 8, name: 'Bad', inS: 3, outS: 3 }],
    [{ id: 1, inS: 1, outS: 2 }, { id: 2, inS: 5, outS: 6 }],
  );
  assert.deepEqual(list, [
    { id: 1, name: 'Part 1', inS: 1, outS: 2, on: true },
    { id: 2, name: 'Vows', inS: 5, outS: 6, on: false },
  ]);
  assert.deepEqual(mergeParts(undefined, null), []);
});

test('a joined video fades in at its start and out at its end, not at the joins', () => {
  const req = {
    source: 'C:/v/a.mp4', kind: 'join', segments: [{ start: 0, end: 2 }, { start: 3, end: 5 }, { start: 6, end: 9 }], name: 'a_joined', save: 'exact',
    format: 'same', fadeIn: 0.5, fadeOut: 1, volume: 1, mute: false, rotate: 90,
  };
  const plan = buildEditPlan(req, { codec: 'h264', hasAudio: true, rotationCw: 0, ext: '.mp4' }, 'C:/v/o.mp4', 'C:/t');
  const g = plan.steps[0].args[plan.steps[0].args.indexOf('-filter_complex') + 1];
  assert.equal((g.match(/(^|[,\]])fade=t=in/g) ?? []).length, 1, 'one picture fade in');
  assert.equal((g.match(/(^|[,\]])fade=t=out/g) ?? []).length, 1, 'one picture fade out');
  assert.match(g, /\[0:v:0\]transpose=1,fade=t=in:st=0:d=0\.5/);
  assert.match(g, /\[2:v:0\]transpose=1,fade=t=out:st=2:d=1/);
  assert.equal((g.match(/afade=t=in/g) ?? []).length, 1);
  assert.equal((g.match(/transpose=1/g) ?? []).length, 3, 'every part is turned');
});

test('a turned joined video needs Exact (Fast would join the parts without the turn)', () => {
  const r = { kind: 'join', fadeIn: 0, fadeOut: 0, volume: 1, mute: false, format: 'same', rotate: 90 };
  assert.match(exactReason(r, 'h264', { displayRotation: true }), /joined video needs Exact/);
  assert.equal(exactReason({ ...r, kind: 'clip' }, 'h264', { displayRotation: true }), null, 'one part keeps lossless rotation');
});
