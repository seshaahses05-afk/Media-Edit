// Keyframes as FFmpeg expressions without deep nesting (audit fix, 16 Nov 2026): FFmpeg rejected more than about
// 95 keyframes (an Auto Reframe of 1½ minutes). The tree gives the same values as the old chain at every time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { pieceTree, ifDepth } = require('../../dist/node/core/edit/expr-tree.js');
const { valueExpr, positionExpr, positionAt } = require('../../dist/node/core/edit/reframe.js');
const { rampExpr, valueAt } = require('../../dist/node/core/edit/pen-points.js');

const run = (expr, t) => Function('t', 'if_', 'lt', 'clip', `return ${expr.replace(/\bif\(/g, 'if_(').replace(/--/g, '- -')};`)(
  t, (c, a, b) => (c ? a : b), (a, b) => (a < b ? 1 : 0), (v, lo, hi) => Math.min(hi, Math.max(lo, v)));

/** The old chain, one if() per piece. */
const chain = (x, bounds, pieces) => {
  let e = pieces[pieces.length - 1];
  for (let i = bounds.length - 1; i >= 0; i--) e = `if(lt(${x},${bounds[i]}),${pieces[i]},${e})`;
  return e;
};

test('the tree picks the same piece as the chain, for any number of pieces', () => {
  for (const n of [0, 1, 2, 3, 7, 64, 101, 500]) {
    const bounds = Array.from({ length: n }, (_, i) => String(i * 1.5));
    const pieces = Array.from({ length: n + 1 }, (_, i) => String(i + 1000));
    const a = pieceTree('t', bounds, pieces), b = chain('t', bounds, pieces);
    for (let t = -2; t < n * 1.5 + 3; t += 0.37) assert.equal(run(a, t), run(b, t), `n ${n} at ${t}`);
    for (const t of bounds.map(Number)) assert.equal(run(a, t), run(b, t), `n ${n} on the bound ${t}`);
  }
  assert.throws(() => pieceTree('t', ['1'], ['a']));
});

test('equal key times give the same answer as the chain', () => {
  const bounds = ['1', '2', '2', '2', '5'], pieces = ['10', '11', '12', '13', '14', '15'];
  for (const t of [0, 1, 1.5, 2, 3, 5, 6]) assert.equal(run(pieceTree('t', bounds, pieces), t), run(chain('t', bounds, pieces), t));
});

test('1,000 keyframes stay far below FFmpeg\'s limit of about 100 levels', () => {
  const keys = Array.from({ length: 1000 }, (_, i) => ({ t: i * 0.9, v: 30 + 40 * Math.abs(Math.sin(i / 7)) }));
  const e = valueExpr(keys, 50, 0, 50, 100);
  assert.ok(ifDepth(e) <= 12, `depth ${ifDepth(e)}`);
  for (const out of [0, 0.4, 100.3, 450.05, 898, 2000]) {
    const want = (() => { const pk = keys.map((k) => ({ t: k.t, x: k.v })); return positionAt(out, pk, 50, 50) / 100; })();
    assert.ok(Math.abs(run(e, out) - want) < 1e-6, `at ${out}`);
  }
});

test('a part late in a long video: keys before its start are left out, values unchanged', () => {
  const keys = Array.from({ length: 600 }, (_, i) => ({ t: i, x: (i * 7) % 100 }));
  const offset = 500.5, e = positionExpr(keys, 30, offset, 50);
  assert.ok(e.length < positionExpr(keys, 30, 0, 50).length / 4, 'much shorter');
  for (const out of [0, 0.2, 0.5, 3.7, 50, 99.4, 120]) assert.ok(Math.abs(run(e, out) * 100 - positionAt(out + offset, keys, 30, 50)) < 1e-6, `at ${out}`);
});

test('pen lines with 200 points: same values, shallow', () => {
  const pts = Array.from({ length: 200 }, (_, i) => ({ t: i * 0.5, v: (i * 13) % 200 }));
  const e = rampExpr(pts, 't', 0.01);
  assert.ok(ifDepth(e) <= 10, `depth ${ifDepth(e)}`);
  for (const t of [-1, 0, 0.25, 33.3, 99.4, 99.5, 150]) assert.ok(Math.abs(run(e, t) - valueAt(pts, t, 100) * 0.01) < 1e-9, `at ${t}`);
});
