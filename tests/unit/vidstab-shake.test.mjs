// Unit tests for the accurate shake measure: reading vidstab's file, the background's move, and shake as
// back-and-forth jitter — not a pan, not someone crossing the picture.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { parseTrf, cameraMoves, shakeScores, curveOf, shakyParts, fillGaps, VS_SHAKE } = require('../../dist/node/core/cull/vidstab.js');

const lm = (dx, dy, c = 0.3) => `(LM ${dx} ${dy} 100 100 16 ${c} 1.0)`;
const trf = (frames) => ['VID.STAB 1', '#      accuracy = 9', ...frames.map((f, i) => `Frame ${i + 1} (List ${f.length} [${f.join(',')}])`)].join('\n');

test('reads each frame’s patches; a frame with none is empty', () => {
  const f = parseTrf(trf([[], [lm(1, 0), lm(2, -1, 0.5)]]));
  assert.equal(f.length, 2);
  assert.deepEqual(f[0], []);
  assert.deepEqual(f[1], [{ dx: 1, dy: 0, contrast: 0.3 }, { dx: 2, dy: -1, contrast: 0.5 }]);
});

test('the camera’s move is the one most patches agree on — the background, not a guest crossing', () => {
  const background = Array.from({ length: 12 }, () => lm(0, 0, 0.4));
  const guest = Array.from({ length: 6 }, (_, i) => lm(9 + (i % 2), 2, 0.3));
  const [m] = cameraMoves([[...background, ...guest].map((s) => parseTrf(trf([[s]]))[0][0])]);
  assert.deepEqual(m, { dx: 0, dy: 0 });
  assert.equal(cameraMoves([[{ dx: 1, dy: 1, contrast: 1 }]])[0], null, 'too few patches: not judged');
});

const moves = (n, f) => Array.from({ length: n }, (_, i) => f(i));
test('back-and-forth jitter is shake; a steady pan and a one-way move are not', () => {
  const W = 640;
  const shake = shakeScores(moves(75, (i) => ({ dx: (i % 2 ? 6 : -6) / W, dy: 0 })), 25);
  const pan = shakeScores(moves(75, () => ({ dx: 4 / W, dy: 0 })), 25);
  const crossing = shakeScores(moves(75, (i) => ({ dx: (i >= 30 && i < 45 ? 8 : 0) / W, dy: 0 })), 25);
  const mid = (s) => s[37];
  assert.ok(mid(shake) > VS_SHAKE, `shake ${mid(shake)}`);
  assert.equal(mid(pan), 0);
  assert.ok(mid(crossing) < VS_SHAKE, `crossing ${mid(crossing)}`);
});

test('50 fps footage scores as 25 fps does (the move per frame is halved)', () => {
  const W = 640;
  const at25 = shakeScores(moves(75, (i) => ({ dx: (i % 2 ? 6 : -6) / W, dy: 0 })), 25)[37];
  const at50 = shakeScores(moves(150, (i) => ({ dx: (i % 2 ? 3 : -3) / W, dy: 0 })), 50)[75];
  assert.ok(Math.abs(at25 - at50) / at25 < 0.15, `${at25} vs ${at50}`);
});

test('the curve and the Shaky parts', () => {
  const s = [...Array(50).fill(0.0001), ...Array(50).fill(0.02), ...Array(50).fill(0.0001)];
  assert.deepEqual(curveOf(s, 25, 1), [1, 1, 200, 200, 1, 1]);
  assert.deepEqual(shakyParts(s, 25), [{ from: 2, to: 4 }]);
});

test('a smeared moment between shaky ones is shaky; a long stretch with nothing to follow stays not judged', () => {
  assert.deepEqual(fillGaps([0.01, -1, -1, 0.012], 2), [0.01, 0.012, 0.012, 0.012]);
  assert.deepEqual(fillGaps([0.001, -1, 0.001], 2), [0.001, 0.001, 0.001]);
  assert.deepEqual(fillGaps([0.01, -1, -1, -1, -1, -1, 0.01], 2), [0.01, -1, -1, -1, -1, -1, 0.01]);
});
