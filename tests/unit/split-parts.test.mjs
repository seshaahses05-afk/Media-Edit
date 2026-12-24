// Split into parts: equal parts in order, the short last part kept, joined or left out, names that
// sort in order, and the "Part {part} of {total}" text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { splitPlan, partFileName, partText, parseLength, clockText, MAX_PARTS } = require('../../dist/node/core/media/split-parts.js');

test('a 1 hour video in 55 s parts: 66 parts, in order, the last 25 s', () => {
  const p = splitPlan(0, 3600, 55, 'keep');
  assert.equal(p.length, 66);
  assert.deepEqual(p[0], { n: 1, start: 0, end: 55 });
  assert.deepEqual(p[1], { n: 2, start: 55, end: 110 });
  assert.deepEqual(p[65], { n: 66, start: 3575, end: 3600 });
  for (let i = 1; i < p.length; i++) assert.equal(p[i].start, p[i - 1].end, 'no gaps, no overlaps');
});

test('the short last part: joined to the one before, or left out', () => {
  const j = splitPlan(0, 3600, 55, 'join');
  assert.equal(j.length, 65);
  assert.deepEqual(j[64], { n: 65, start: 3520, end: 3600 });
  const d = splitPlan(0, 3600, 55, 'drop');
  assert.equal(d.length, 65);
  assert.equal(d[64].end, 3575);
});

test('an even split has no short part; a tiny leftover is never its own part', () => {
  assert.equal(splitPlan(0, 120, 40, 'keep').length, 3);
  const t = splitPlan(0, 80.3, 40, 'keep');
  assert.equal(t.length, 2, 'a 0.3 s tail joins the last part');
  assert.equal(t[1].end, 80.3);
});

test('In / Out: only that stretch, from its start', () => {
  const p = splitPlan(30, 160, 40, 'keep');
  assert.deepEqual(p.map((x) => [x.start, x.end]), [[30, 70], [70, 110], [110, 150], [150, 160]]);
});

test('nonsense gives nothing, and the count is capped', () => {
  assert.deepEqual(splitPlan(0, 100, 0.5, 'keep'), []);
  assert.deepEqual(splitPlan(0, 0, 40, 'keep'), []);
  assert.equal(splitPlan(0, 10 * 3600, 1, 'keep').length, MAX_PARTS);
});

test('names sort in order and the text fills in', () => {
  assert.equal(partFileName('My video', 3, 66), 'My video_Part_03');
  assert.equal(partFileName('clip', 7, 120), 'clip_Part_007');
  assert.equal(partText('Part {part} of {total}', 3, 66), 'Part 3 of 66');
  assert.equal(partText('Episode {PART}', 12, 20), 'Episode 12');
});

test('Custom lengths and the part list times', () => {
  assert.equal(parseLength('0:45'), 45);
  assert.equal(parseLength('1:05'), 65);
  assert.equal(parseLength('50'), 50);
  assert.equal(parseLength('abc'), null);
  assert.equal(parseLength('0'), null);
  assert.equal(clockText(3600), '1:00:00');
  assert.equal(clockText(110), '1:50');
});
