// Unit tests for dragging the playhead: a player finishes the seek it is doing, then goes straight to
// the latest place asked for; the places in between are skipped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const candidates = ['../../dist/web/renderer/screens/video-tool/player-pool.js', '../../dist/renderer/screens/video-tool/player-pool.js'].map((p) => fileURLToPath(new URL(p, import.meta.url)));
const file = candidates.find((p) => existsSync(p));
const { seekTo, seekCancel } = await import(pathToFileURL(file).href);

/** A stand-in for a video element: setting currentTime starts a seek; finish() ends it. */
function player() {
  const once = [];
  const el = {
    seeking: false, seeks: [], t: 0,
    get currentTime() { return this.t; },
    set currentTime(v) { this.t = v; this.seeking = true; this.seeks.push(v); },
    addEventListener(_ev, fn) { once.push(fn); },
    finish() { this.seeking = false; for (const fn of once.splice(0)) fn(); },
  };
  return el;
}

test('An idle player seeks at once', () => {
  const el = player();
  seekTo(el, 5);
  assert.deepEqual(el.seeks, [5]);
});

test('While seeking, later places wait, and only the latest is used', () => {
  const el = player();
  seekTo(el, 1); seekTo(el, 2); seekTo(el, 3); seekTo(el, 4);
  assert.deepEqual(el.seeks, [1]);
  el.finish();
  assert.deepEqual(el.seeks, [1, 4]);
  el.finish();
  assert.deepEqual(el.seeks, [1, 4]);
  assert.equal(el.seeking, false);
});

test('Asked for the place it is already going to: no extra seek', () => {
  const el = player();
  seekTo(el, 1); seekTo(el, 1);
  el.finish();
  assert.deepEqual(el.seeks, [1]);
});

test('A place asked for earlier is dropped once the player is where it should be', () => {
  const el = player();
  seekTo(el, 1); seekTo(el, 9); seekCancel(el);
  el.finish();
  assert.deepEqual(el.seeks, [1]);
});

test('A long drag keeps reaching new places, never stuck', () => {
  const el = player();
  for (let i = 0; i < 100; i++) { seekTo(el, i); if (i % 10 === 9) el.finish(); }
  el.finish();
  assert.equal(el.seeks[el.seeks.length - 1], 99);
  assert.ok(el.seeks.length <= 12);
});
