// Caption answers go back to their own parts (audit fix, 16 Nov 2026): a part left out used to shift every later
// part's captions onto the part before it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { pickJobs, inPlaces } = require('../../dist/node/core/reel/caption-slots.js');

test('a part that cannot be heard gets no captions; the parts after it keep their own', () => {
  const sent = [{ ok: 1, n: 'a' }, { ok: 0, n: 'b' }, null, { ok: 1, n: 'd' }];
  const { jobs, places, total } = pickJobs(sent, (j) => (j && j.ok ? j : null), 200);
  assert.deepEqual(jobs.map((j) => j.n), ['a', 'd']);
  assert.deepEqual(places, [0, 3]);
  assert.deepEqual(inPlaces(['srt-a', 'srt-d'], places, total, () => ''), ['srt-a', '', '', 'srt-d']);
});

test('past the limit: the rest get none (not someone else\'s)', () => {
  const sent = Array.from({ length: 5 }, (_, i) => ({ i }));
  const { jobs, places, total } = pickJobs(sent, (j) => j, 3);
  assert.equal(jobs.length, 3);
  const words = inPlaces([['w0'], ['w1'], ['w2']], places, total, () => []);
  assert.deepEqual(words, [['w0'], ['w1'], ['w2'], [], []]);
  assert.deepEqual(pickJobs('nope', (j) => j, 3), { jobs: [], places: [], total: 0 });
});
