// Unit tests for the In / Out clips tidy-up: names by time, overlaps, Tidy up's groups and choices.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { autoWord, renumber, overlapsOf, tidyGroups, defaultChoice, applyTidy } = require('../../dist/node/core/edit/part-tidy.js');
const { mergeParts } = require('../../dist/node/core/edit/cut-parts.js');

const F = 1 / 30;
const P = (id, name, inS, outS, edit) => ({ id, name, inS, outS, on: true, ...(edit ? { edit } : {}) });
// A real case: Clip 1 and Part 1 over the same start, names out of order.
const clips = () => [
  P(1, 'Clip 1', 1.9667, 3.1333, { cc: 1 }), P(2, 'Part 1', 1.9667, 3.6, { cc: 2 }), P(3, 'Part 5', 4.9667, 7.4333),
  P(4, 'Part 6', 9.8333, 10.7, { cc: 3 }), P(5, 'Part 3', 12.3, 14.0333, { cc: 4 }), P(6, 'Part 4', 14.6333, 15.6667),
];

test('names the app gave are known; names typed by hand are not', () => {
  assert.equal(autoWord('Part 12'), 'Part');
  assert.equal(autoWord('Shot 3 (2)'), 'Shot');
  assert.equal(autoWord('Smooth 1'), 'Smooth');
  assert.equal(autoWord('Clip 1'), 'Clip');
  for (const n of ['Intro', 'Part one', 'Part 3 extra', 'My Part 2', '']) assert.equal(autoWord(n), null, n);
});

test('renumber: names follow time order, each word on its own; hand names and order stay', () => {
  const r = renumber(clips());
  assert.deepEqual(r.map((p) => p.name), ['Clip 1', 'Part 1', 'Part 2', 'Part 3', 'Part 4', 'Part 5']);
  assert.deepEqual(r.map((p) => p.id), [1, 2, 3, 4, 5, 6]);
  const mixed = renumber([P(1, 'Part 2', 0, 1), P(2, 'Intro', 1, 2), P(3, 'Part 9', 2, 3), P(4, 'Part 2 (2)', 3, 4)]);
  assert.deepEqual(mixed.map((p) => p.name), ['Part 1', 'Intro', 'Part 2', 'Part 3']);
  // Numbered by time even when the list is not in time order; the list order is kept.
  assert.deepEqual(renumber([P(1, 'Shot 1', 5, 6), P(2, 'Shot 2', 1, 2)]).map((p) => p.name), ['Shot 2', 'Shot 1']);
  // Unchanged parts are the same objects.
  const same = [P(1, 'Part 1', 0, 1), P(2, 'Part 2', 1, 2)];
  assert.ok(renumber(same).every((p, i) => p === same[i]));
});

test('saved lists are read with the names in time order', () => {
  assert.deepEqual(mergeParts(clips(), undefined).map((p) => p.name), ['Clip 1', 'Part 1', 'Part 2', 'Part 3', 'Part 4', 'Part 5']);
});

test('overlaps: shared footage counts, parts that only touch do not', () => {
  assert.deepEqual(overlapsOf(clips()), [[1], [0], [], [], [], []]);
  assert.deepEqual(overlapsOf([P(1, 'a', 0, 2), P(2, 'b', 2, 4), P(3, 'c', 3.9, 5)]), [[], [2], [1]]);
  assert.deepEqual(overlapsOf([P(1, 'a', 0, 2), P(2, 'b', 1.99, 4)]), [[], []]); // within the tolerance
});

test('groups: chains of overlaps are one group; the same parts and own edits are told', () => {
  const g = tidyGroups(clips(), F);
  assert.deepEqual(g, [{ parts: [0, 1], same: false, edited: true }]);
  const chain = tidyGroups([P(1, 'a', 0, 3), P(2, 'b', 2, 5), P(3, 'c', 4, 8), P(4, 'd', 10, 12)], F);
  assert.deepEqual(chain, [{ parts: [0, 1, 2], same: false, edited: false }]);
  const twins = tidyGroups([P(1, 'a', 1, 2), P(2, 'b', 1 + F / 4, 2)], F);
  assert.deepEqual(twins, [{ parts: [0, 1], same: true, edited: false }]);
  assert.deepEqual(tidyGroups([P(1, 'a', 0, 1), P(2, 'b', 1, 2)], F), []);
});

test('the choice offered first: parts with own edits stay, the same kept once, others joined', () => {
  const o = clips();
  assert.deepEqual(defaultChoice(o, tidyGroups(o, F)[0]), { kind: 'all' });
  const twins = [P(1, 'a', 1, 2), P(2, 'b', 1, 2)];
  assert.deepEqual(defaultChoice(twins, tidyGroups(twins, F)[0]), { kind: 'keep', id: 1 });
  const two = [P(1, 'a', 0, 3), P(2, 'b', 2, 5)];
  assert.deepEqual(defaultChoice(two, tidyGroups(two, F)[0]), { kind: 'join' });
});

test('apply: join, keep one, or leave; names numbered again', () => {
  const o = clips(), g = tidyGroups(o, F);
  const keep = applyTidy(o, g, [{ kind: 'keep', id: 2 }]);
  assert.deepEqual(keep.map((p) => [p.id, p.name]), [[2, 'Part 1'], [3, 'Part 2'], [4, 'Part 3'], [5, 'Part 4'], [6, 'Part 5']]);
  assert.deepEqual(keep[0].edit, { cc: 2 }); // the kept part keeps its own captions
  // Joining parts with own edits is refused (they stay); leaving them changes only the names.
  assert.deepEqual(applyTidy(o, g, [{ kind: 'join' }]).map((p) => p.id), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(applyTidy(o, g, [{ kind: 'all' }]).map((p) => p.name), ['Clip 1', 'Part 1', 'Part 2', 'Part 3', 'Part 4', 'Part 5']);
  // Joined: from the first In to the last Out, the first's name; ticked when any was.
  const parts = [P(1, 'Part 1', 0, 3), { ...P(2, 'Part 2', 2, 5), on: false }, P(3, 'Part 3', 4, 8), P(4, 'Intro', 10, 12)];
  const joined = applyTidy(parts, tidyGroups(parts, F), [{ kind: 'join' }]);
  assert.deepEqual(joined.map((p) => [p.id, p.name, p.inS, p.outS, p.on]), [[1, 'Part 1', 0, 8, true], [4, 'Intro', 10, 12, true]]);
  // A keep id that is not in the group changes nothing.
  assert.equal(applyTidy(parts, tidyGroups(parts, F), [{ kind: 'keep', id: 4 }]).length, 4);
  // The list given is not changed.
  assert.equal(parts.length, 4);
  assert.equal(parts[0].outS, 3);
});
