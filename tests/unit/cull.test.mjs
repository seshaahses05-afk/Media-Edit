// Unit tests for culling: frame measures, the problem finder and marks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { frameStats } = require('../../dist/node/core/cull/frame-stats.js');
const { CullAnalyser, runs } = require('../../dist/node/core/cull/analyser.js');
const { markRange, cullStatus, keptRanges } = require('../../dist/node/core/cull/parts.js');
const { PgmReader } = require('../../dist/node/services/ffmpeg/cull-scan.js');

const W = 320, H = 180;

/** A detailed test picture: random blocks (fixed seed) that can be shifted, softened, darkened. */
function scene(seed = 7) {
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) >>> 0) / 2 ** 32);
  const big = new Uint8Array((W + 80) * (H + 80));
  for (let by = 0; by < H + 80; by += 4) for (let bx = 0; bx < W + 80; bx += 4) {
    const v = 30 + Math.floor(rnd() * 200);
    for (let y = by; y < by + 4; y++) for (let x = bx; x < bx + 4; x++) big[y * (W + 80) + x] = v;
  }
  return (ox = 0, oy = 0, { blur = 0, gain = 1, add = 0 } = {}) => {
    const out = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) out[y * W + x] = big[(y + 40 + oy) * (W + 80) + x + 40 + ox];
    let data = out;
    for (let pass = 0; pass < blur; pass++) {
      const b = new Uint8Array(W * H);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        let t = 0, n = 0;
        for (let k = -2; k <= 2; k++) { const xx = Math.min(W - 1, Math.max(0, x + k)); t += data[y * W + xx]; n++; }
        b[y * W + x] = t / n;
      }
      const c = new Uint8Array(W * H);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        let t = 0, n = 0;
        for (let k = -2; k <= 2; k++) { const yy = Math.min(H - 1, Math.max(0, y + k)); t += b[yy * W + x]; n++; }
        c[y * W + x] = t / n;
      }
      data = c;
    }
    if (gain !== 1 || add) data = data.map((v) => Math.max(0, Math.min(255, Math.round(v * gain + add))));
    return { w: W, h: H, data };
  };
}

const kinds = (issues) => [...new Set(issues.map((i) => i.kind))].sort();

test('frame measures: brightness, black share, sharpness', () => {
  const pic = scene()();
  const s = frameStats(pic);
  assert.ok(s.luma > 100 && s.luma < 160);
  assert.ok(s.sharp > 200, `sharp ${s.sharp}`);
  const soft = frameStats(scene()(0, 0, { blur: 3 }));
  assert.ok(soft.sharp < s.sharp / 10, `soft ${soft.sharp}`);
  const black = frameStats({ w: W, h: H, data: new Uint8Array(W * H).fill(3) });
  assert.equal(black.dark, 1);
  assert.equal(black.contrast, 0);
});

test('a good steady clip has no problems', () => {
  const pic = scene(), a = new CullAnalyser();
  // A slow, smooth pan: not shake.
  for (let i = 0; i < 60; i++) a.push(pic(Math.round(i / 2), 0));
  assert.deepEqual(a.finish(), []);
});

test('finds black, dark, blown out, blurry, shaky and frozen parts', () => {
  const pic = scene(), a = new CullAnalyser();
  let seed = 3;
  const jitter = () => ((seed = (seed * 69069 + 1) >>> 0) % 13) - 6;
  const sec = (n) => Math.round(n * 10);
  for (let i = 0; i < sec(3); i++) a.push(pic(Math.round(i / 3), 0));              // 0–3 s good (slow pan)
  for (let i = 0; i < sec(2); i++) a.push({ w: W, h: H, data: new Uint8Array(W * H).fill(2) }); // 3–5 black
  for (let i = 0; i < sec(2); i++) a.push(pic(Math.round(i / 2), 0, { gain: 0.15 })); // 5–7 dark
  for (let i = 0; i < sec(2); i++) a.push(pic(Math.round(i / 2), 0, { gain: 2.2, add: 60 })); // 7–9 blown out
  for (let i = 0; i < sec(3); i++) a.push(pic(Math.round(i / 2), 0, { blur: 3 }));  // 9–12 blurry
  for (let i = 0; i < sec(3); i++) a.push(pic(jitter(), jitter()));                  // 12–15 shaky
  for (let i = 0; i < sec(2); i++) a.push(pic(0, 0));                                // 15–17 frozen
  for (let i = 0; i < sec(3); i++) a.push(pic(Math.round(i / 2), 1));               // 17–20 good
  const issues = a.finish();
  assert.deepEqual(kinds(issues), ['black', 'blur', 'bright', 'dark', 'frozen', 'shaky']);
  const near = (kind, from, to) => issues.some((i) => i.kind === kind && Math.abs(i.from - from) <= 0.6 && Math.abs(i.to - to) <= 0.6);
  assert.ok(near('black', 3, 5), JSON.stringify(issues));
  assert.ok(near('dark', 5, 7), JSON.stringify(issues));
  assert.ok(near('bright', 7, 9), JSON.stringify(issues));
  assert.ok(near('blur', 9, 12), JSON.stringify(issues));
  assert.ok(issues.some((i) => i.kind === 'shaky' && i.from >= 11.5 && i.to <= 15.6), JSON.stringify(issues));
  assert.ok(near('frozen', 15, 17), JSON.stringify(issues));
  assert.ok(!issues.some((i) => i.from >= 17.5), JSON.stringify(issues));
});

test('runs: joins short gaps, drops short runs', () => {
  const f = (s) => [...s].map((c) => c === '1');
  assert.deepEqual(runs(f('0011110111100000011'), 0.15, 0.5), [{ from: 0.2, to: 1.1 }]);
  assert.deepEqual(runs(f('111'), 0.5, 0.5), []);
});

test('marks: a part cuts back what it overlaps, same marks join', () => {
  let p = markRange([], 2, 6, 'keep');
  p = markRange(p, 4, 8, 'reject');
  assert.deepEqual(p, [{ from: 2, to: 4, state: 'keep' }, { from: 4, to: 8, state: 'reject' }]);
  p = markRange(p, 1, 2, 'keep');
  assert.deepEqual(p[0], { from: 1, to: 4, state: 'keep' });
  p = markRange(p, 5, 6, null);
  assert.deepEqual(p, [{ from: 1, to: 4, state: 'keep' }, { from: 4, to: 5, state: 'reject' }, { from: 6, to: 8, state: 'reject' }]);
});

test('clip status and the kept parts for Trim', () => {
  assert.equal(cullStatus(undefined), null);
  assert.equal(cullStatus({ state: 'reject', parts: [] }), 'reject');
  assert.equal(cullStatus({ state: 'reject', parts: [{ from: 1, to: 2, state: 'keep' }] }), 'keep');
  assert.equal(cullStatus({ state: null, parts: [{ from: 1, to: 2, state: 'reject' }] }), null);
  assert.deepEqual(keptRanges({ state: null, parts: [{ from: 1, to: 2, state: 'keep' }, { from: 3, to: 4, state: 'reject' }] }, 10), [{ from: 1, to: 2 }]);
  assert.deepEqual(keptRanges({ state: 'keep', parts: [{ from: 3, to: 4, state: 'reject' }] }, 10), [{ from: 0, to: 3 }, { from: 4, to: 10 }]);
  assert.deepEqual(keptRanges({ state: 'reject', parts: [] }, 10), []);
});

test('PGM stream is split into frames across chunk edges', () => {
  const frames = [];
  const r = new PgmReader((w, h, d) => frames.push([w, h, d.length, d[0]]));
  const one = (v) => Buffer.concat([Buffer.from('P5\n4 3\n255\n'), Buffer.alloc(12, v)]);
  const all = Buffer.concat([one(1), one(2), one(3)]);
  r.push(all.subarray(0, 5));
  r.push(all.subarray(5, 30));
  r.push(all.subarray(30));
  assert.deepEqual(frames, [[4, 3, 12, 1], [4, 3, 12, 2], [4, 3, 12, 3]]);
});
