// Unit tests for Auto Reframe following one person: the same person through the clip, kept inside the
// frame, short disappearances bridged, steady "keep both", and the saved analysis without the face still working.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { buildAutoPath } = require('../../dist/node/core/reframe/auto-person/path.js');
const { linkTracks } = require('../../dist/node/core/reframe/auto-person/tracks.js');
const { positionAt } = require('../../dist/node/core/edit/reframe.js');

const P = (cx, size = 0.1, fy = 0.3) => ({ x: cx - size / 2, y: 0.2, w: size, h: size * 1.7, fx: cx, fy, score: 0.9 });
const opts = { vw: 1920, vh: 1080, W: 1080, H: 1920, zoom: 100, keepBoth: false, smooth: 50 };
const CW = 1080 / (1920 * 1920 / 1080); // part of the picture's width the 9:16 frame shows (0.316)
/** The frame's centre (0–1) at time t, as the preview and export play Auto (straight between keyframes). */
const centreAt = (keys, t, cw = CW) => cw / 2 + (positionAt(t, keys, 0, 50) / 100) * (1 - cw);
const walk = (n, from, to, size = 0.1) => Array.from({ length: n }, (_x, i) => from + ((to - from) * i) / (n - 1));

test('tracks: the same person is linked from sample to sample, a passer-by is another track', () => {
  const a = walk(12, 0.3, 0.6), b = walk(12, 0.9, 0.1);
  const samples = a.map((x, i) => ({ t: i / 3, people: [P(x, 0.1), P(b[i], 0.22)] }));
  const tr = linkTracks(samples);
  const small = tr.find((t) => t.at.get(0)?.w === 0.1);
  assert.ok(small && small.at.size === 12, `A kept as one track (${small?.at.size})`);
  for (const [, p] of small.at) assert.equal(p.w, 0.1, 'never swapped for B');
});

test('a bigger person crossing does not take the frame: it keeps following the first person', () => {
  const a = walk(30, 0.3, 0.55), b = walk(30, 0.95, 0.05);
  // B is bigger but only passes through; A is followed the whole time.
  const samples = a.map((x, i) => ({ t: i / 3, people: i >= 8 && i < 22 ? [P(b[i], 0.2), P(x, 0.1)] : [P(x, 0.1)] }));
  const { keys } = buildAutoPath(samples, opts);
  for (let i = 0; i < 30; i++) {
    const c = centreAt(keys, i / 3);
    assert.ok(a[i] > c - CW / 2 && a[i] < c + CW / 2, `A inside the frame at ${i}: ${a[i].toFixed(3)} vs ${(c - CW / 2).toFixed(3)}–${(c + CW / 2).toFixed(3)}`);
  }
  for (let i = 1; i < keys.length; i++) assert.ok(keys[i].x >= keys[i - 1].x - 0.6, 'never swings back towards B');
});

test('the person hidden for a moment by someone bigger: the frame glides on, no jump to the other person', () => {
  const a = walk(30, 0.35, 0.6);
  const samples = a.map((x, i) => ({ t: i / 3, people: i >= 12 && i < 15 ? [P(0.85, 0.25)] : [P(x, 0.1)] }));
  const { keys } = buildAutoPath(samples, opts);
  for (let i = 0; i < 30; i++) {
    const c = centreAt(keys, i / 3);
    assert.ok(Math.abs(c - a[i]) < CW / 2, `stays with A's way at ${i}`);
  }
});

test('one stray detection far away moves the frame by almost nothing', () => {
  const samples = Array.from({ length: 30 }, (_x, i) => ({ t: i / 3, people: i === 15 ? [P(0.9, 0.12)] : [P(0.4, 0.1)] }));
  const { keys } = buildAutoPath(samples, opts);
  const xs = keys.map((k) => k.x);
  assert.ok(Math.max(...xs) - Math.min(...xs) < 2, `moves ${Math.max(...xs) - Math.min(...xs)} %`);
});

test('kept inside: even a fast walker with Very smooth stays in the frame, with room at the sides', () => {
  const a = Array.from({ length: 45 }, (_x, i) => (i < 15 ? 0.2 : i < 25 ? 0.2 + (0.6 * (i - 15)) / 10 : 0.8));
  const samples = a.map((x, i) => ({ t: i / 3, people: [P(x, 0.08)] }));
  for (const smooth of [0, 50, 100]) {
    const { keys } = buildAutoPath(samples, { ...opts, smooth });
    for (let i = 0; i < a.length; i++) {
      const c = centreAt(keys, i / 3), half = (0.08 * 0.7) / 2;
      assert.ok(a[i] - half >= c - CW / 2 - 0.01 && a[i] + half <= c + CW / 2 + 0.01, `inside at ${i} (smooth ${smooth})`);
    }
  }
});

test('a walker at an even pace: the frame keeps up (no lag from the shake filter or easing)', () => {
  const a = walk(40, 0.2, 0.8);
  const { keys } = buildAutoPath(a.map((x, i) => ({ t: i / 3, people: [P(x, 0.1)] })), opts);
  for (let i = 3; i < 37; i++) assert.ok(Math.abs(centreAt(keys, i / 3) - a[i]) < 0.1 * CW + 0.02, `close at ${i}`);
});

test('keep both: a second person on the edge of fitting does not make the frame flicker', () => {
  // B steps slightly in and out of "fits" every sample; the frame should not jump back and forth.
  const samples = Array.from({ length: 30 }, (_x, i) => ({ t: i / 3, people: [P(0.4, 0.1), P(i % 2 ? 0.62 : 0.6, 0.1)] }));
  const { keys } = buildAutoPath(samples, { ...opts, keepBoth: true });
  const xs = keys.map((k) => k.x);
  assert.ok(Math.max(...xs) - Math.min(...xs) < 3, `flicker ${Math.max(...xs) - Math.min(...xs)} %`);
});

test('a passer-by seen for a moment is not kept as the second person', () => {
  const samples = Array.from({ length: 30 }, (_x, i) => ({ t: i / 3, people: i === 10 ? [P(0.4, 0.1), P(0.5, 0.1)] : [P(0.4, 0.1)] }));
  const both = buildAutoPath(samples, { ...opts, keepBoth: true }), one = buildAutoPath(samples, opts);
  assert.deepEqual(both.keys.map((k) => k.x), one.keys.map((k) => k.x));
});

test('a saved analysis without the face height (older files), zoomed in: a real path, never NaN', () => {
  const a = walk(30, 0.25, 0.7);
  const samples = a.map((x, i) => { const p = P(x, 0.1); delete p.fx; delete p.fy; return { t: i / 3, people: [p] }; });
  const { keys } = buildAutoPath(samples, { ...opts, zoom: 150 });
  assert.ok(keys.length > 2, `${keys.length} keys`);
  for (const k of keys) assert.ok(Number.isFinite(k.x) && Number.isFinite(k.y), JSON.stringify(k));
  assert.ok(keys[keys.length - 1].x > keys[0].x + 20, 'it follows');
});
