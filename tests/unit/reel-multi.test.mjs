// Several items at once in Reel edit: deleted in one step (a reel keeps one part), moved together.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { removePicked, movePicked, joinPicks, pickKey } = require('../../dist/node/core/reel/reel-multi.js');
const { freshPartReel } = require('../../dist/node/core/reel/part-edit.js');

const text = (id, start) => ({ id, text: `t${id}`, font: 'Inter', bold: false, size: 6, color: '#fff', style: 'plain', x: 50, y: 50, start, length: 1 });
const reel = () => {
  const r = freshPartReel(0, 30), p = r.parts[0];
  return { ...r, parts: [{ ...p, id: 1, start: 0, end: 10 }, { ...p, id: 2, start: 10, end: 20 }, { ...p, id: 3, start: 20, end: 30 }],
    texts: [text(11, 2), text(12, 5), text(13, 9)], stickers: [{ id: 21, kind: 'emoji', value: '★', color: '#fff', size: 10, rot: 0, x: 50, y: 50, start: 3, length: 1 }] };
};

test('picked parts, texts and a sticker go in one step', () => {
  const r = removePicked(reel(), [{ kind: 'part', id: 2 }, { kind: 'text', id: 11 }, { kind: 'text', id: 13 }, { kind: 'sticker', id: 21 }]);
  assert.deepEqual(r.change.parts.map((p) => p.id), [1, 3]);
  assert.deepEqual(r.change.texts.map((t) => t.id), [12]);
  assert.deepEqual(r.change.stickers, []);
  assert.equal(r.removed, 4);
  assert.equal(r.keptParts, false);
  assert.equal(r.change.music, undefined, 'lists with nothing picked are left as they are');
});

test('every part picked: the parts stay (a reel needs one), the rest goes', () => {
  const r = removePicked(reel(), [{ kind: 'part', id: 1 }, { kind: 'part', id: 2 }, { kind: 'part', id: 3 }, { kind: 'text', id: 12 }]);
  assert.equal(r.change.parts, undefined);
  assert.deepEqual(r.change.texts.map((t) => t.id), [11, 13]);
  assert.equal(r.keptParts, true);
});

test('picked items move together, keeping their distances, and stay inside the reel', () => {
  const picks = [{ kind: 'text', id: 11 }, { kind: 'text', id: 13 }, { kind: 'sticker', id: 21 }, { kind: 'part', id: 1 }];
  const m = movePicked(reel(), picks, 4, 30);
  assert.deepEqual(m.texts.map((t) => [t.id, t.start]), [[11, 6], [12, 5], [13, 13]]);
  assert.deepEqual(m.stickers.map((s) => s.start), [7]);
  assert.equal(m.parts, undefined, 'parts are not moved this way');
  const early = movePicked(reel(), picks, -10, 30);
  assert.deepEqual(early.texts.map((t) => t.start), [0, 5, 7], 'the first stops at 0, the others keep their distance');
  const late = movePicked(reel(), picks, 100, 30);
  assert.ok(Math.abs(late.texts[2].start - (30 - 0.2)) < 1e-9, 'the last stops before the end');
});

test('picks without repeats', () => {
  const a = [{ kind: 'text', id: 1 }], b = [{ kind: 'text', id: 1 }, { kind: 'part', id: 1 }];
  assert.deepEqual(joinPicks(a, b).map(pickKey), ['text:1', 'part:1']);
});
