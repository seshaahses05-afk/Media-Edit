// A part's own edits follow its new range (audit fix, 16 Nov 2026): a split part exported its whole old range twice.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { reelToRange } = require('../../dist/node/core/reel/part-range.js');
const { freshPartReel, reelFields } = require('../../dist/node/core/reel/part-edit.js');

const text = (id, start, length) => ({ id, text: `t${id}`, font: 'Inter', bold: false, size: 6, color: '#ffffff', style: 'plain', x: 50, y: 80, start, length });
const withTexts = (reel, texts) => ({ ...reel, texts });
const segs = (r) => reelFields(r).segments.map((s) => [s.start, s.end]);

test('a split: each half keeps only its own footage and its own captions', () => {
  const r = withTexts(freshPartReel(10, 20), [text(1, 1, 2), text(2, 6, 2), text(3, 4, 3)]);
  const a = reelToRange(r, 10, 20, 10, 15), b = reelToRange(r, 10, 20, 15, 20);
  assert.deepEqual(segs(a), [[10, 15]]);
  assert.deepEqual(segs(b), [[15, 20]]);
  assert.deepEqual(a.texts.map((t) => [t.text, t.start, t.length]), [['t1', 1, 2], ['t3', 4, 1]]);
  assert.deepEqual(b.texts.map((t) => [t.text, t.start, t.length]), [['t2', 1, 2], ['t3', 0, 2]]);
});

test('an end dragged out: the piece grows, captions stay on their words', () => {
  const r = withTexts(freshPartReel(10, 20), [text(1, 2, 1)]);
  const later = reelToRange(r, 10, 20, 8, 25);
  assert.deepEqual(segs(later), [[8, 25]]);
  assert.equal(later.texts[0].start, 4, 'the words at 12 s are now 4 s into the part');
  const inward = reelToRange(r, 10, 20, 13, 20);
  assert.equal(inward.texts.length, 0, 'the caption at 12–13 s is now outside the part');
});

test('a reel split into pieces in Reel edit (some left out, sped up): only the new range is kept', () => {
  const base = freshPartReel(0, 30);
  const r = { ...base, parts: [{ ...base.parts[0], id: 101, start: 0, end: 10, speed: 1 }, { ...base.parts[0], id: 102, start: 20, end: 30, speed: 2 }], texts: [text(1, 12, 2)] };
  // Reel time: piece 1 is 0–10, piece 2 is 10–15 (twice as fast). The caption at 12 s is source 24–28 s.
  const cut = reelToRange(r, 0, 30, 5, 25);
  assert.deepEqual(segs(cut), [[5, 10], [20, 25]]);
  assert.equal(cut.texts.length, 1);
  assert.ok(Math.abs(cut.texts[0].start - 7) < 1e-9, `starts at ${cut.texts[0].start}`);
  assert.ok(Math.abs(cut.texts[0].length - 0.5) < 1e-9, 'only its first second of footage (24–25 s) is left, at 2×');
});

test('nothing of the video left: no edits; the same range: the reel itself', () => {
  const r = freshPartReel(10, 20);
  assert.equal(reelToRange(r, 10, 20, 10, 20), r);
  const base = freshPartReel(0, 30);
  const odd = { ...base, parts: [{ ...base.parts[0], start: 0, end: 5 }] };
  assert.equal(reelToRange(odd, 0, 30, 10, 20), null);
});

test('an added clip stays with the footage before it', () => {
  const base = freshPartReel(0, 20), p = base.parts[0];
  const r = { ...base, parts: [{ ...p, id: 1, start: 0, end: 8 }, { id: 2, start: 0, end: 3, speed: 1, src: 'C:/x.mp4', fileDur: 3 }, { ...p, id: 3, start: 8, end: 20 }] };
  assert.deepEqual(reelToRange(r, 0, 20, 0, 10).parts.map((x) => x.id), [1, 2, 3]);
  assert.deepEqual(reelToRange(r, 0, 20, 10, 20).parts.map((x) => x.id), [3]);
});

test('Remove silence in Video edit: captions move with the footage, one in a cut goes', () => {
  const { reelAfterCut } = require('../../dist/node/core/reel/part-range.js');
  const r = withTexts(freshPartReel(0, 20), [text(1, 12, 1), text(2, 6, 1), text(3, 2, 1), text(4, 4, 2)]);
  const after = reelAfterCut(r, [{ start: 5, end: 8 }]);
  assert.deepEqual(segs(after), [[0, 17]]);
  assert.deepEqual(after.texts.map((t) => [t.text, t.start, t.length]), [['t1', 9, 1], ['t3', 2, 1], ['t4', 4, 1]]);
  // Two cuts, the reel's second piece sped up 2×: the caption on it keeps to its words.
  const base = freshPartReel(0, 40);
  const two = { ...base, parts: [{ ...base.parts[0], id: 7, start: 0, end: 10, speed: 1 }, { ...base.parts[0], id: 8, start: 20, end: 40, speed: 2 }], texts: [text(9, 15, 2)] };
  // Caption at reel 15–17 = footage 30–34. Cuts 2–4 and 22–26 take 2 s and 4 s out before it: footage 24–28; the
  // second piece is now 18–34 and starts at reel 8, so the caption is at reel 8 + (24 − 18) / 2 = 11, still 2 s long.
  const cut = reelAfterCut(two, [{ start: 2, end: 4 }, { start: 22, end: 26 }]);
  assert.deepEqual(segs(cut), [[0, 8], [18, 34]]);
  assert.ok(Math.abs(cut.texts[0].start - 11) < 1e-9 && Math.abs(cut.texts[0].length - 2) < 1e-9, JSON.stringify(cut.texts[0]));
});
