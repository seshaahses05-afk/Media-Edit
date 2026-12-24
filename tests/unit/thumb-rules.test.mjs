// Unit tests for saved thumbnails: their names, which of Windows' thumbnails to use, and which to drop.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';

const require = createRequire(import.meta.url);
const { thumbKey, unusableThumb, thumbsToDrop, THUMB_LIMIT } = require('../../dist/node/core/media/thumb-rules.js');
const sha1 = (s) => createHash('sha1').update(s).digest('hex');

const pixels = (n, [b, g, r, a]) => { const u = new Uint8Array(n * 4); for (let i = 0; i < n; i++) u.set([b, g, r, a], i * 4); return u; };

test('the name follows the file: a changed size or date gets a new one; the case of the path does not matter', () => {
  const k = thumbKey('D:\\Shoot\\A.mp4', 100, 1700000000000, sha1);
  assert.equal(k.length, 32);
  assert.equal(thumbKey('d:\\shoot\\a.MP4', 100, 1700000000000, sha1), k);
  assert.notEqual(thumbKey('D:\\Shoot\\A.mp4', 101, 1700000000000, sha1), k);
  assert.notEqual(thumbKey('D:\\Shoot\\A.mp4', 100, 1700000000999, sha1), k);
});

test('Windows’ thumbnail: a normal picture is used; black, very dark or an icon is not', () => {
  assert.equal(unusableThumb(pixels(1000, [90, 120, 140, 255])), false, 'a normal picture');
  assert.equal(unusableThumb(pixels(1000, [2, 2, 2, 255])), true, 'black (a fade-in)');
  assert.equal(unusableThumb(pixels(1000, [15, 18, 20, 255])), true, 'very dark');
  const icon = pixels(1000, [200, 200, 200, 255]);
  for (let i = 0; i < 200; i++) icon[i * 4 + 3] = 0;
  assert.equal(unusableThumb(icon), true, 'see-through corners: an icon');
  assert.equal(unusableThumb(new Uint8Array(0)), true);
  const dimHall = pixels(1000, [50, 45, 60, 255]);
  assert.equal(unusableThumb(dimHall), false, 'a dim but real scene is used');
});

test('over the limit: the least recently shown are dropped first, only as many as needed', () => {
  const list = [{ file: 'a', bytes: 60, used: 3 }, { file: 'b', bytes: 60, used: 1 }, { file: 'c', bytes: 60, used: 2 }];
  assert.deepEqual(thumbsToDrop(list, 130).map((t) => t.file), ['b']);
  assert.deepEqual(thumbsToDrop(list, 50).map((t) => t.file), ['b', 'c', 'a']);
  assert.deepEqual(thumbsToDrop(list), []);
  assert.equal(THUMB_LIMIT, 200 * 1024 * 1024);
});
