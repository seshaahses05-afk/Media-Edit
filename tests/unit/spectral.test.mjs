// Unit tests for spectral editing: untouched sound stays exact, Delete removes only the
// selected time × frequency area, heal fills a click from around it, and the streaming save matches.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { applyEdits, EditStream, shapeHzAt, yOfHz } = require('../../dist/node/core/audio/spectral-edit.js');

const SR = 44100;
const tone = (n, parts) => Float32Array.from({ length: n }, (_x, i) => parts.reduce((s, [hz, a]) => s + a * Math.sin((2 * Math.PI * hz * i) / SR), 0));
/** Level of one frequency over [a, b) seconds (simple correlation). */
const level = (x, hz, a, b) => {
  let c = 0, s = 0;
  const i0 = Math.round(a * SR), i1 = Math.round(b * SR);
  for (let i = i0; i < i1; i++) { c += x[i] * Math.cos((2 * Math.PI * hz * i) / SR); s += x[i] * Math.sin((2 * Math.PI * hz * i) / SR); }
  return (2 * Math.hypot(c, s)) / (i1 - i0);
};

test('an edit with nothing inside it leaves the sound exactly as it was', () => {
  const x = tone(SR, [[440, 0.5], [3000, 0.2]]);
  const y = x.slice();
  applyEdits([y], 0, SR, [{ op: 'delete', shapes: [{ kind: 'rect', t0: 0.3, t1: 0.6, f0: 30000, f1: 40000 }] }]);
  let err = 0;
  for (let i = 0; i < x.length; i++) err = Math.max(err, Math.abs(x[i] - y[i]));
  assert.ok(err < 1e-5, String(err));
});

test('Delete removes only the selected frequencies, only in the selected time', () => {
  const x = tone(2 * SR, [[1000, 0.4], [5000, 0.4]]);
  const y = x.slice();
  applyEdits([y], 0, SR, [{ op: 'delete', shapes: [{ kind: 'rect', t0: 0.5, t1: 1.5, f0: 4000, f1: 6000 }] }]);
  assert.ok(level(y, 5000, 0.7, 1.3) < 0.004, `5k left ${level(y, 5000, 0.7, 1.3)}`);
  assert.ok(Math.abs(level(y, 1000, 0.7, 1.3) - 0.4) < 0.01, `1k ${level(y, 1000, 0.7, 1.3)}`);
  for (let i = 0; i < 0.4 * SR; i++) assert.ok(Math.abs(x[i] - y[i]) < 1e-5);
  for (let i = Math.round(1.6 * SR); i < 2 * SR; i++) assert.ok(Math.abs(x[i] - y[i]) < 1e-5);
});

test('heal: a click is filled in from the sound around it', () => {
  const x = tone(2 * SR, [[300, 0.2]]);
  for (let i = 0; i < 40; i++) x[SR + i] += 0.9 * (i % 2 ? 1 : -1);
  const peak = (a) => { let m = 0; for (let i = SR - 200; i < SR + 240; i++) m = Math.max(m, Math.abs(a[i])); return m; };
  const before = peak(x);
  applyEdits([x], 0, SR, [{ op: 'heal', shapes: [{ kind: 'rect', t0: 0.99, t1: 1.01, f0: 600, f1: 22000 }] }]);
  assert.ok(peak(x) < before / 2.5, `peak ${before} → ${peak(x)}`);
  assert.ok(Math.abs(level(x, 300, 0.9, 1.1) - 0.2) < 0.02);
});

test('saving as a stream gives the same sound as editing all at once', () => {
  const edits = [
    { op: 'delete', shapes: [{ kind: 'rect', t0: 0.2, t1: 0.4, f0: 2000, f1: 8000 }] },
    { op: 'delete', shapes: [{ kind: 'brush', pts: [[1.2, 0.5], [1.3, 0.55]], rt: 0.05, ry: 0.1, scale: 'linear', minHz: 20, maxHz: 20000 }] },
  ];
  const L = tone(2 * SR, [[700, 0.3], [6000, 0.3]]), Rt = tone(2 * SR, [[900, 0.3], [11000, 0.3]]);
  const bl = L.slice(), br = Rt.slice();
  applyEdits([bl, br], 0, SR, edits);
  const s = new EditStream(SR, 2, edits);
  const inter = new Float32Array(L.length * 2);
  for (let i = 0; i < L.length; i++) { inter[2 * i] = L[i]; inter[2 * i + 1] = Rt[i]; }
  const outs = [];
  for (let p = 0; p < inter.length;) { const n = Math.min(inter.length - p, 2 * (777 + (p % 5000))); outs.push(...s.push(inter.slice(p, p + n))); p += n; }
  outs.push(...s.finish());
  const got = new Float32Array(outs.reduce((n, o) => n + o.length, 0));
  let o = 0; for (const c of outs) { got.set(c, o); o += c.length; }
  assert.equal(got.length, inter.length);
  let err = 0;
  for (let i = 0; i < L.length; i++) err = Math.max(err, Math.abs(got[2 * i] - bl[i]), Math.abs(got[2 * i + 1] - br[i]));
  assert.ok(err < 1e-5, String(err));
});

test('lasso and brush shapes give the right frequency ranges', () => {
  const ref = { scale: 'linear', minHz: 20, maxHz: 20000 };
  const tri = { kind: 'poly', pts: [[0, 0.1], [1, 0.1], [0.5, 0.5]], ...ref };
  const r = shapeHzAt(tri, 0.5);
  assert.equal(r.length, 1);
  assert.ok(Math.abs(r[0][0] - 2000) < 1 && Math.abs(r[0][1] - 10000) < 1, JSON.stringify(r));
  assert.deepEqual(shapeHzAt(tri, 2), []);
  assert.ok(Math.abs(yOfHz(632.456, { scale: 'log', minHz: 20, maxHz: 20000 }) - 0.5) < 1e-3);
});
