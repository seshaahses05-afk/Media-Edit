// Unit tests for Remove silence: finding silences, what is kept, sounds heard together, and Reel's cut.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { findSilences, keptSpans, loudness, combineEnvelopes, silenceParams, spansLength } = require('../../dist/node/core/audio/silence.js');
const { cutSilences, removedOnReel } = require('../../dist/node/core/reel/silence-cut.js');

const RATE = 200;
/** An envelope from [seconds, level] pieces. */
function env(pieces) {
  const values = [];
  for (const [sec, v] of pieces) for (let i = 0; i < Math.round(sec * RATE); i++) values.push(v);
  return { rate: RATE, values: Float32Array.from(values) };
}
const near = (a, b, d = 0.03) => assert.ok(Math.abs(a - b) <= d, `${a} ≠ ${b}`);

test('the slider runs from Gentle to Strong', () => {
  assert.deepEqual(silenceParams(0), { dropDb: 30, minLen: 1.2, pad: 0.25 });
  const s = silenceParams(1);
  near(s.dropDb, 16, 1e-9); near(s.minLen, 0.3, 1e-9); near(s.pad, 0.08, 1e-9);
  assert.deepEqual(silenceParams(5), silenceParams(1));
});

test('a long pause is found, with a little sound kept at each end', () => {
  const l = loudness(env([[3, 1], [2, 0.001], [3, 1]]));
  const gentle = findSilences(l, 0);
  assert.equal(gentle.length, 1);
  near(gentle[0].start, 3.25); near(gentle[0].end, 4.75);
  const strong = findSilences(l, 1);
  near(strong[0].start, 3.08); near(strong[0].end, 4.92);
});

test('a short pause is kept by Gentle and removed by Strong', () => {
  const l = loudness(env([[3, 1], [0.6, 0.001], [3, 1]]));
  assert.equal(findSilences(l, 0).length, 0);
  assert.equal(findSilences(l, 1).length, 1);
});

test('soft sound is silence only for Strong (how much softer than speech)', () => {
  // About 20 dB under the speaking level: quieter than Strong's 16 dB, louder than Gentle's 30 dB.
  const l = loudness(env([[3, 1], [2, 0.1], [3, 1]]));
  assert.equal(findSilences(l, 0).length, 0);
  assert.equal(findSilences(l, 1).length, 1);
});

test('silence at the start and end is cut right to the edge; a click inside a pause does not break it', () => {
  const l = loudness(env([[2, 0], [3, 1], [1, 0], [0.02, 1], [1, 0], [3, 1], [2, 0]]));
  const s = findSilences(l, 0.5);
  assert.equal(s.length, 3);
  near(s[0].start, 0); near(s[2].end, 12.02);
  near(s[1].end - s[1].start, 2.02 - 2 * silenceParams(0.5).pad, 0.05);
});

test('only the stretch asked for is searched', () => {
  const l = loudness(env([[3, 1], [2, 0], [3, 1], [2, 0], [3, 1]]));
  const s = findSilences(l, 0.5, 6, 13);
  assert.equal(s.length, 1);
  assert.ok(s[0].start > 8 && s[0].end < 10);
});

test('kept stretches are the rest, and lengths add up', () => {
  const k = keptSpans([{ start: 2, end: 3 }, { start: 5, end: 6 }], 0, 10);
  assert.deepEqual(k, [{ start: 0, end: 2 }, { start: 3, end: 5 }, { start: 6, end: 10 }]);
  assert.deepEqual(keptSpans([{ start: 0, end: 10 }], 0, 10), []);
  assert.equal(spansLength(k), 8);
});

test('sounds heard together: silent only when every one is quiet', () => {
  // Camera A speaks 0–3 s, camera B (starting 1 s later on the shared clock) speaks its 4–7 s, i.e. 5–8 s shared.
  const a = env([[3, 0.5], [7, 0]]), b = env([[4, 0], [3, 1], [2, 0]]);
  const both = combineEnvelopes([{ env: a, offset: 0 }, { env: b, offset: 1 }], RATE, 0, 10);
  const s = findSilences(loudness(both), 0.5);
  // Quiet 3–5 s and 8–10 s; A's softer voice counts as much as B's (each to its own level).
  assert.equal(s.length, 2);
  assert.ok(s[0].start > 3 && s[0].end < 5, JSON.stringify(s));
  near(s[1].end, 10);
});

const part = (id, start, end, extra = {}) => ({ id, start, end, speed: 1, ...extra });
const reel = (parts, items = {}) => ({ parts, look: {}, music: [], texts: [], stickers: [], layers: [], mainRow: 0, videoVolume: 1, cover: null, ...items });

test('Reel: a part is split at its silences, the ways in and out and the transition stay at its ends', () => {
  const r = reel([part(1, 0, 10, { animIn: { kind: 'fade', dur: 0.5 }, animOut: { kind: 'fade', dur: 0.5 }, trans: { kind: 'fade', dur: 0.5 } }), part(2, 0, 4, { src: 'b.mp4', hasAudio: true })]);
  const out = cutSilences(r, [[{ start: 2, end: 4 }, { start: 6, end: 7 }], null]);
  assert.equal(out.parts.length, 4);
  const [a, b, c, d] = out.parts;
  assert.deepEqual([a.start, a.end, b.start, b.end, c.start, c.end], [0, 2, 4, 6, 7, 10]);
  assert.equal(a.id, 1); assert.ok(a.animIn && !a.animOut && !a.trans);
  assert.ok(!b.animIn && !b.animOut && !b.trans);
  assert.ok(c.animOut && c.trans && !c.animIn);
  assert.equal(d.id, 2);
});

test('Reel: captions, stickers and music move with the cut', () => {
  const r = reel([part(1, 0, 10)], {
    texts: [{ id: 1, text: 'hello', start: 1, length: 0.8, caption: true }, { id: 2, text: 'after', start: 5, length: 1, caption: true },
      { id: 3, text: 'in the pause', start: 2.5, length: 1 }],
    stickers: [{ id: 4, start: 4.5, length: 3 }],
    music: [{ id: 5, start: 0, offset: 2, length: 10, fileDur: 60 }],
    cover: 6,
  });
  const out = cutSilences(r, [[{ start: 2, end: 4 }]]);
  const t = Object.fromEntries(out.texts.map((x) => [x.id, x]));
  assert.equal(t[1].start, 1);
  near(t[2].start, 3); near(t[2].length, 1);
  assert.equal(t[3], undefined);
  near(out.stickers[0].start, 2.5); near(out.stickers[0].length, 3);
  near(out.music[0].length, 8); assert.equal(out.music[0].offset, 2);
  near(out.cover, 4);
});

test('Reel: speed is kept and a short word is widened, not lost; all silent → nothing left', () => {
  const r = reel([part(1, 0, 10, { speed: 2 })]);
  const out = cutSilences(r, [[{ start: 1, end: 5 }, { start: 5.05, end: 9 }]]);
  const short = out.parts.find((p) => p.start > 4);
  assert.ok(short && short.end - short.start >= 0.2 - 1e-9);
  const cut = removedOnReel(r.parts, [[{ start: 2, end: 4 }]]);
  near(cut[0].start, 1); near(cut[0].end, 2);
  assert.equal(cutSilences(r, [[{ start: 0, end: 10 }]]), null);
});

test('sounds heard together: a trimmed clip counts only where it is on the timeline', () => {
  const loud = env([[10, 1]]);
  const both = combineEnvelopes([{ env: loud, offset: 0, span: { start: 2, end: 4 } }], RATE, 0, 6);
  const s = findSilences(loudness(both), 0.5);
  assert.equal(s.length, 2);
  near(s[0].start, 0); near(s[1].end, 6);
});
