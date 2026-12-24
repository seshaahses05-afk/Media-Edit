// Reel exports keep every row (audit fix, 16 Nov 2026): layers and rows under the video survive the export queue's
// check (they were dropped), and long captioned reels keep all their captions (cut at 150 before), with runs of
// back-to-back captions read by FFmpeg from one list file so the command stays short.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const require = createRequire(import.meta.url);
const { cleanRequest } = require('../../dist/node/main/jobs/export-queue.js');
const { buildEditPlan } = require('../../dist/node/services/ffmpeg/edit.js');
const { runLength, RUN_MIN } = require('../../dist/node/services/ffmpeg/reel-rows.js');

const dir = mkdtempSync(join(tmpdir(), 'visai-rows-'));
const touch = (name) => { const p = join(dir, name); writeFileSync(p, 'x'); return p; };
const info = { codec: 'h264', hasAudio: false, hasVideo: true, rotationCw: 0, ext: '.mp4' };
const req = (texts) => ({
  source: touch('a.mp4'), kind: 'reframe', segments: [{ start: 0, end: 600 }], name: 'x', save: 'exact', format: 'h264',
  fadeIn: 0, fadeOut: 0, volume: 1, mute: false, rotate: 0, sounds: [],
  reframe: { width: 1080, height: 1920, fill: 'blur', color: '#000000', position: 50, keys: [], smooth: 50 },
  reel: { speeds: [1], look: { preset: 'none', brightness: 0, contrast: 0, saturation: 0 }, texts },
});

test('layers and rows under the video are kept by the export check', () => {
  const photo = { path: touch('p.jpg'), start: 1, end: 3, under: true, layer: { image: true, offset: 0, cx: 540, cy: 300, w: 900, h: 600, r: 12, opacity: 80 } };
  const video = { path: touch('v.mp4'), start: 2, end: 5, layer: { image: false, offset: 4, cx: 100, cy: 200, w: 400, h: 300, r: 0, opacity: 100 } };
  const cap = { path: touch('c.png'), start: 0, end: 2 };
  const r = cleanRequest(req([photo, cap, video]));
  assert.deepEqual(r.reel.texts.map((t) => [!!t.layer, !!t.under]), [[true, true], [false, false], [true, false]]);
  assert.deepEqual(r.reel.texts[0].layer, photo.layer);
  assert.equal(r.reel.texts[2].layer.offset, 4);
  const plan = buildEditPlan(r, info, join(dir, 'o.mp4'), dir);
  const a = plan.steps[0].args, g = a[a.indexOf('-filter_complex') + 1];
  assert.ok(a.includes(video.path) && a.includes(photo.path), 'both layer files are inputs');
  assert.match(g, /rotate=a=/, 'the photo is turned');
  assert.match(g, /colorchannelmixer=aa=0\.8/, 'its opacity');
  assert.match(g, /\[fc\]\[ly\d+\]overlay/, 'the photo is under the video');
  // A bad layer is kept in range, not dropped.
  const odd = cleanRequest(req([{ ...video, layer: { ...video.layer, w: -5, opacity: 900 } }])).reel.texts[0].layer;
  assert.deepEqual([odd.w, odd.opacity], [2, 100]);
});

test('2,000 captions: all kept, read from one list, the command stays short', () => {
  const caps = Array.from({ length: 2000 }, (_, i) => ({ path: touch(`cap-${i}.png`), start: i * 0.3, end: i * 0.3 + 0.25 }));
  const r = cleanRequest(req(caps));
  assert.equal(r.reel.texts.length, 2000);
  const plan = buildEditPlan(r, info, join(dir, 'o.mp4'), dir);
  const args = plan.steps[0].args;
  assert.equal(args.filter((x) => x === '-i').length, 2, 'the video and one caption list');
  assert.ok(args.join(' ').length < 30000, `command ${args.join(' ').length} characters`);
  const list = plan.files.find((f) => /rows-\d+\.txt$/.test(f.path));
  assert.ok(list, 'the list is written before the export');
  assert.ok(plan.temp.includes(list.path), 'and deleted after');
  const lines = list.content.trim().split('\n');
  assert.equal(lines[0], 'ffconcat version 1.0');
  assert.equal(lines.filter((l) => l.startsWith('file ')).length, 2001, 'each caption, the last one twice');
  assert.equal(lines[2], 'duration 0.3', 'held until the next one starts');
});

test('a run is only back-to-back stills on one side; overlapping or animated ones are drawn on their own', () => {
  const s = (start, end, extra = {}) => ({ path: 'C:/t/a.png', start, end, ...extra });
  assert.equal(runLength([s(0, 1), s(1, 2), s(2, 3), s(3, 4)], 0), 4);
  assert.equal(runLength([s(0, 1), s(0.5, 2), s(2, 3)], 0), 1, 'overlap stops the run');
  assert.equal(runLength([s(0, 1), s(1, 2), s(2, 3, { seq: true })], 0), 2);
  assert.equal(runLength([s(0, 1), s(1, 2, { under: true })], 0), 1);
  assert.equal(RUN_MIN, 3);
  // A short list still works as before (one input each).
  const r = cleanRequest(req([{ path: touch('one.png'), start: 0, end: 2 }, { path: touch('two.png'), start: 3, end: 4 }]));
  const plan = buildEditPlan(r, info, join(dir, 'o.mp4'), dir);
  assert.equal(plan.steps[0].args.filter((x) => x === '-loop').length, 2);
});

test.after(() => rmSync(dir, { recursive: true, force: true }));

test('every filter an export can ask for is one the app checks for (else it is always "missing")', async () => {
  const { CAP_FILTERS } = require('../../dist/node/services/ffmpeg/needs.js');
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../../src/services/ffmpeg/needs.ts', import.meta.url), 'utf8');
  const asked = [...src.matchAll(/f\.add\('([a-z0-9_]+)'\)|\[([^\]]+)\]\.forEach\(\(x\) => f\.add\(x\)\)/g)]
    .flatMap((m) => (m[1] ? [m[1]] : [...m[2].matchAll(/'([a-z0-9_]+)'/g)].map((x) => x[1])));
  assert.ok(asked.length > 10);
  const missing = asked.filter((f) => !CAP_FILTERS.includes(f));
  assert.deepEqual(missing, []);
});
