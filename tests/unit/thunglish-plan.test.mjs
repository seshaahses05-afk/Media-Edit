// Thunglish on a PC without a graphics card (audit fix, 16 Nov 2026): the "graphics card" tries ran on the processor
// with a card's time limit and always ran out of time, the processor's own try had too little time, and one piece
// heard nowhere threw the whole job away.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { ORDER, freshPlan, waysFor, limitFor, afterPiece, afterProcessor } = require('../../dist/node/services/ffmpeg/thunglish.js');

const cpu = ORDER.find((w) => !w.gpu), card = ORDER[0];

test('two pieces in a row with no working graphics-card try: the processor only from then on', () => {
  let p = freshPlan();
  assert.equal(waysFor(p).length, 4);
  p = afterPiece(p, true, false);
  assert.equal(p.skipGpu, false, 'one miss is the card driver\'s odd stop: keep trying it');
  p = afterPiece(p, true, true);
  p = afterPiece(p, true, false);
  assert.equal(p.skipGpu, false, 'a working piece in between starts the count again');
  p = afterPiece(p, true, false);
  assert.equal(p.skipGpu, true);
  assert.deepEqual(waysFor(p).map((w) => w.name), ['processor']);
  assert.equal(afterPiece(p, false, false), p, 'no card tried: nothing learnt');
});

test('the processor gets the time this PC needs', () => {
  let p = freshPlan();
  assert.equal(limitFor(p, card, 24), 24, 'the card: as before');
  assert.equal(limitFor(p, cpu, 24), 288, 'first processor piece: 12×');
  p = afterProcessor(p, 150, 24);
  assert.equal(limitFor(p, cpu, 24), 24 * 18.75, 'then 3× its slowest so far');
  p = afterProcessor(p, 30, 24);
  assert.equal(limitFor(p, cpu, 24), 24 * 18.75, 'the slowest is kept');
  assert.equal(limitFor(afterProcessor(freshPlan(), 400, 24), cpu, 24), 480, 'at most 20×');
  assert.equal(limitFor(afterProcessor(freshPlan(), 10, 24), cpu, 24), 96, 'at least 4×');
  assert.equal(limitFor(p, cpu, 2), 37.5, 'and never under 15 s');
});
