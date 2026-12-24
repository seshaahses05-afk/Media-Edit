// Fixes from the second full check: crash-safe settings and marks files, the Rotate start-up repair
// checking the file, and Reel picks that end.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const require = createRequire(import.meta.url);
const { writeSafe, readSafe, isObject } = require('../../dist/node/main/safe-json.js');
const { partOfStep } = require('../../dist/node/main/jobs/rotate-in-place.js');
const { livePicks } = require('../../dist/node/core/reel/reel-multi.js');

const dir = mkdtempSync(join(tmpdir(), 'visai-safe-'));
test.after(() => rmSync(dir, { recursive: true, force: true }));

test('a save goes to a new file first and keeps the last good copy', () => {
  const f = join(dir, 'settings.json');
  writeSafe(f, JSON.stringify({ a: 1 }));
  writeSafe(f, JSON.stringify({ a: 2 }));
  assert.deepEqual(JSON.parse(readFileSync(f, 'utf8')), { a: 2 });
  assert.deepEqual(JSON.parse(readFileSync(`${f}.bak`, 'utf8')), { a: 1 });
  assert.equal(readdirSync(dir).filter((n) => n.includes('.tmp-')).length, 0, 'no half files left');
});

test('a damaged file is set aside and the last good copy used and put back', () => {
  const f = join(dir, 'restore.json');
  writeSafe(f, JSON.stringify({ projects: ['p1'] }));
  writeSafe(f, JSON.stringify({ projects: ['p1', 'p2'] }));
  writeFileSync(f, '{"projects": ["p1", "p2"');     // cut off by a crash
  const r = readSafe(f, isObject, {});
  assert.equal(r.problem, 'restored');
  assert.deepEqual(r.value, { projects: ['p1'] });
  assert.ok(r.setAside && existsSync(r.setAside), 'the damaged file is kept');
  assert.equal(readFileSync(r.setAside, 'utf8'), '{"projects": ["p1", "p2"');
  assert.deepEqual(JSON.parse(readFileSync(f, 'utf8')), { projects: ['p1'] }, 'the good copy is back in place');
});

test('damaged with no good copy: the fallback, the damaged file kept; null and a list count as damaged', () => {
  const f = join(dir, 'nocopy.json');
  writeFileSync(f, 'null');
  const r = readSafe(f, isObject, { empty: true });
  assert.deepEqual([r.problem, r.value], ['damaged', { empty: true }]);
  assert.ok(existsSync(r.setAside));
  assert.equal(existsSync(f), false, 'nothing overwrote it: it was moved aside');
  assert.deepEqual(readSafe(join(dir, 'missing.json'), isObject, {}), { value: {}, problem: null }, 'no file: first run');
});

test('the Rotate repair touches only bytes that are the old or the new ones', () => {
  const old = '00010000000000000000000000010000000000000000000000000000400000000000000000', neu = '0000000000010000000000000000ffff0000000000000000000000000000400000000000000000';
  const o = Buffer.from(old.slice(0, 72), 'hex'), n = Buffer.from(neu.slice(0, 72), 'hex');
  const mixed = Buffer.from(o); mixed[5] = n[5]; mixed[13] = n[13];
  assert.equal(partOfStep(o, o.toString('hex'), n.toString('hex')), true, 'not started');
  assert.equal(partOfStep(n, o.toString('hex'), n.toString('hex')), true, 'finished');
  assert.equal(partOfStep(mixed, o.toString('hex'), n.toString('hex')), true, 'cut off half-way');
  const other = Buffer.alloc(36, 0x7f);
  assert.equal(partOfStep(other, o.toString('hex'), n.toString('hex')), false, 'another file: left alone');
});



test('Reel picks end when something else is selected', () => {
  const picks = [{ kind: 'text', id: 1 }, { kind: 'text', id: 2 }];
  assert.equal(livePicks(picks, { kind: 'text', id: 1 }).length, 2);
  assert.deepEqual(livePicks(picks, { kind: 'text', id: 9 }), [], 'a text clicked on the preview');
  assert.deepEqual(livePicks(picks, null), []);
  assert.deepEqual(livePicks([{ kind: 'text', id: 1 }], { kind: 'text', id: 1 }), [], 'one is not several');
});

test('the Rotate repair leaves another file with the same name alone', async () => {
  const { repairRotations } = require('../../dist/node/main/jobs/rotate-in-place.js');
  const { utimesSync, mkdirSync } = await import('node:fs');
  const jdir = join(dir, 'journal-swap'), p = join(dir, 'C0001.MP4');
  mkdirSync(jdir, { recursive: true });
  // Another card's video at the same path: other bytes, recorded before the turn began.
  const other = Buffer.alloc(4000, 0x5a);
  writeFileSync(p, other);
  utimesSync(p, new Date('2026-01-01'), new Date('2026-01-01'));
  const step = { offset: 100, old: '00'.repeat(36), new: '01'.repeat(36), size: 4000, atimeMs: 0, mtimeMs: 0, state: 'writing', at: '2026-11-16T10:00:00.000Z' };
  writeFileSync(join(jdir, 'j.json'), JSON.stringify({ path: p, steps: [step] }));
  assert.deepEqual(await repairRotations(jdir), []);
  assert.deepEqual(readFileSync(p), other, 'not written into');
  assert.ok(existsSync(join(jdir, 'j.json')), 'the journal is kept for when the right file is back');
});
