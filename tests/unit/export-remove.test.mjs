// Unit tests for removing rows from the Export queue and Undo. FFmpeg is never run: the queue's
// FFmpeg check never answers, so a job that starts stays "running".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';

const require = createRequire(import.meta.url);
const { ExportQueue } = require('../../dist/node/main/jobs/export-queue.js');

function queue(statuses) {
  const q = new ExportQueue({ ffmpeg: () => new Promise(() => {}), sourceInfo: async () => null, audioFormat: async () => null, tempRoot: tmpdir(), onChange: () => {} });
  q.jobs = statuses.map((status, i) => ({ item: { id: i + 1, source: 'C:/a.mp4', outPath: `C:/out/a_${i + 1}.mp4`, status, progress: status === 'done' ? 1 : 0.3, segments: [] }, req: {}, info: {}, partial: `C:/out/p${i}` }));
  return q;
}
const view = (q) => q.list().map((i) => `${i.id}:${i.status}`);

test('Rows in between go; the others stay in order', async () => {
  const q = queue(['done', 'done', 'failed', 'done']);
  const token = await q.removeMany([2, 3]);
  assert.ok(token > 0);
  assert.deepEqual(view(q), ['1:done', '4:done']);
});

test('Undo puts them back where they were; finished ones stay finished', async () => {
  const q = queue(['done', 'done', 'failed', 'done']);
  const token = await q.removeMany([2, 3]);
  q.restore(token);
  assert.deepEqual(view(q), ['1:done', '2:done', '3:failed', '4:done']);
  q.restore(token); // twice does nothing more
  assert.equal(q.list().length, 4);
});

test('A waiting row is not made; after Undo it waits again from the start', async () => {
  const q = queue(['done', 'waiting', 'waiting']);
  const token = await q.removeMany([2, 3]);
  assert.deepEqual(view(q), ['1:done']);
  q.restore(token);
  const back = q.list();
  assert.deepEqual(back.map((i) => i.id), [1, 2, 3]);
  // The first one is picked up again at once (here it never finishes); the other waits.
  assert.deepEqual(back.slice(1).map((i) => i.status), ['running', 'waiting']);
  assert.equal(back[2].progress, 0);
});

test('The row encoding now is stopped first, and the next one it removes does not start', async () => {
  const q = queue(['running', 'waiting', 'waiting']);
  let stopped = false, finish;
  const done = new Promise((r) => { finish = r; });
  const abort = new AbortController();
  abort.signal.addEventListener('abort', () => { stopped = true; q.jobs[0].item.status = 'cancelled'; finish(); });
  q.running = { job: q.jobs[0], abort, done };
  const token = await q.removeMany([1, 2]);
  assert.ok(stopped);
  assert.ok(token > 0);
  assert.deepEqual(q.list().map((i) => i.id), [3]);
});

test('Unknown rows remove nothing', async () => {
  const q = queue(['done']);
  assert.equal(await q.removeMany([9]), 0);
  assert.equal(q.list().length, 1);
});
