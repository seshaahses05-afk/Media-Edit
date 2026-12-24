// Unit tests for a clip's sound fix: read back from saved marks, and kept with the clip.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { fixFromSaved, fixChanged } = require('../../dist/node/core/audio/sound-fix.js');
const { clipsFromSaved, tracksFromSaved } = require('../../dist/node/core/edit/sound-tracks.js');

const print = { sampleRate: 44100, mags: Array(1025).fill(0.01) };
const rect = { kind: 'rect', t0: 1, t1: 2, f0: 0, f1: 1e6 };

test('a saved fix comes back whole; an empty or broken one is dropped', () => {
  const f = fixFromSaved({ orig: 'a.mp4', edits: [{ op: 'delete', shapes: [rect] }], denoise: [{ t0: 0, t1: 9, print, amount: 0.4 }], fin: { len: 1, curve: 9 }, fout: null });
  assert.equal(f.orig, 'a.mp4');
  assert.equal(f.edits.length, 1);
  assert.equal(f.denoise.length, 1);
  assert.deepEqual(f.fin, { len: 1, curve: 2 });
  assert.deepEqual(f.fout, { len: 0, curve: 0 });
  assert.equal(fixFromSaved({ orig: 'a.mp4', edits: [], denoise: [] }), undefined);
  assert.equal(fixFromSaved({ edits: [{ op: 'delete', shapes: [rect] }] }), undefined);
  assert.equal(fixChanged({ orig: 'a', base: 'b', edits: [], denoise: [], fin: { len: 0, curve: 0 }, fout: { len: 0, curve: 0 } }), true);
});

test('a sound clip keeps its fix when the video is opened again', () => {
  let id = 0;
  const raw = [{ path: 'fix.flac', start: 0, offset: 2, length: 5, volume: 100, track: 0, orig: true, link: 1, fix: { orig: 'a.mp4', edits: [{ op: 'delete', shapes: [rect] }], denoise: [] } }];
  const [c] = clipsFromSaved(raw, tracksFromSaved([]), true, () => ++id);
  assert.equal(c.path, 'fix.flac');
  assert.equal(c.fix.orig, 'a.mp4');
  assert.equal(c.offset, 2);
});
