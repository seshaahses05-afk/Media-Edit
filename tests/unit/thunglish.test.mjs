// Unit tests for Thunglish caption: words grouped 1–4 at a time, hyphens for English words with a
// Tamil ending, join / split / regroup keeping each word's time, the overlapping pieces, and a lost piece spotted.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const T = require('../../dist/node/core/reel/thunglish.js');
const { textsFromSaved } = require('../../dist/node/core/reel/reel-items.js');

const W = (s, e, w) => ({ s, e, w });
// The sample's opening words, with Whisper's own punctuation.
const SAMPLE = [W(0.04, 0.3, 'நீங்க'), W(0.3, 0.78, 'branding'), W(0.78, 1.08, 'teamல'), W(1.08, 1.32, 'work'), W(1.32, 2.0, 'பண்டுருங்கலா?'),
  W(2.0, 2.29, 'உங்க'), W(2.29, 2.8, 'junior'), W(2.8, 3.0, 'AI'), W(3.0, 3.5, 'வச்சு')];
const part = (o = {}) => ({ id: 1, start: 0, end: 100, speed: 1, ...o });

test('A word as shown: no end punctuation; an English word with a Tamil ending gets a hyphen', () => {
  assert.equal(T.showWord('பண்டுருங்கலா?'), 'பண்டுருங்கலா');
  assert.equal(T.showWord('teamல'), 'team-ல');
  assert.equal(T.showWord('laptopலேயே'), 'laptop-லேயே');
  assert.equal(T.showWord('replyக்கு,'), 'reply-க்கு');
  assert.equal(T.showWord('agency'), 'agency');
  assert.equal(T.showWord('Follow-up'), 'Follow-up');
});

test('A Tamil ending said as its own word joins the English word before it', () => {
  const w = T.cleanWords([W(0, 0.3, 'own'), W(0.3, 0.4, 'ஆ'), W(0.5, 0.9, 'agency')]);
  assert.deepEqual(w.map((x) => x.w), ['ownஆ', 'agency']);
  assert.equal(T.showWord(w[0].w), 'own-ஆ');
  // Not after a Tamil word, nor after a long pause.
  assert.deepEqual(T.cleanWords([W(0, 0.3, 'இந்த'), W(0.3, 0.4, 'ஆ')]).map((x) => x.w), ['இந்த', 'ஆ']);
  assert.deepEqual(T.cleanWords([W(0, 0.3, 'own'), W(0.9, 1.0, 'ஆ')]).map((x) => x.w), ['own', 'ஆ']);
});

test('One word at a time: each word its own caption, lasting until the next', () => {
  const g = T.groupWords(T.cleanWords(SAMPLE), 1);
  assert.equal(g.length, SAMPLE.length);
  assert.equal(g[1].start, 0.3);
  assert.equal(g[1].end, 0.78);
});

test('Three words at a time, but a sentence end starts a new caption', () => {
  const g = T.groupWords(T.cleanWords(SAMPLE), 3).map((x) => x.words.map((w) => T.showWord(w.w)).join(' '));
  assert.deepEqual(g, ['நீங்க branding team-ல', 'work பண்டுருங்கலா', 'உங்க junior AI', 'வச்சு']);
});

test('A pause always starts a new caption', () => {
  const g = T.groupWords([W(0, 0.3, 'one'), W(0.3, 0.6, 'two'), W(1.5, 1.8, 'three'), W(1.8, 2, 'four')], 4);
  assert.equal(g.length, 2);
  assert.equal(g[0].end, 0.6);
});

test('Long words: fewer in a caption so it fits', () => {
  const long = [W(0, 0.5, 'எல்லாத்துக்குமே'), W(0.5, 1, 'பண்ணியிருக்கேன்'), W(1, 1.5, 'உங்களுக்காகவே'), W(1.5, 2, 'ok')];
  for (const g of T.groupWords(long, 4)) assert.ok(g.words.map((w) => w.w).join(' ').length <= T.GROUP_LETTERS || g.words.length === 1);
});

test('Words put on the reel: a part later in the reel, and a sped-up part', () => {
  const parts = [part({ start: 10, end: 20 }), part({ id: 2, start: 50, end: 60, speed: 2 })];
  const w = T.wordsOnReel(parts, [[W(1, 2, 'a')], [W(4, 6, 'b')]]);
  assert.deepEqual(w.map((x) => [x.s, x.e, x.w]), [[1, 2, 'a'], [12, 13, 'b']]);
});

test('Captions made: teal style, each with its words; old captions go, other texts stay', () => {
  const old = [{ id: 1, text: 'title', caption: false, start: 0, length: 3 }, { id: 2, text: 'old caption', caption: true, start: 0, length: 2 }];
  const r = T.withThunglish(old, [part()], [SAMPLE], [0], 'Segoe UI', 2);
  assert.equal(r.texts.filter((t) => !t.caption).length, 1);
  assert.ok(r.added.every((t) => t.caption && t.preset === 'teal' && t.capWords.length >= 1));
  assert.equal(r.added[0].text, 'நீங்க branding');
});

test('Grouping again keeps corrected words, the look and the place', () => {
  const r = T.withThunglish([], [part()], [SAMPLE], [0], 'Segoe UI', 1);
  let texts = r.texts.map((t, i) => (i === 0 ? { ...t, y: 40, color: '#FF0000' } : t));
  texts = T.editWords(texts, texts[1].id, 'Branding');
  const again = T.regroup(texts, 3, 'Segoe UI');
  assert.equal(again[0].text, 'நீங்க Branding team-ல');
  assert.ok(again.every((t) => t.y === 40 && t.color === '#FF0000'));
});

test('Join with the next, and split where chosen; times follow the words', () => {
  const r = T.withThunglish([], [part()], [SAMPLE], [0], 'Segoe UI', 1);
  const joined = T.joinNext(r.texts, r.texts[0].id);
  assert.equal(joined.length, r.texts.length - 1);
  assert.equal(joined[0].text, 'நீங்க branding');
  const split = T.splitAt(joined, joined[0].id, 1);
  assert.equal(split.length, r.texts.length);
  assert.deepEqual(split.slice(0, 2).map((t) => t.text), ['நீங்க', 'branding']);
  assert.equal(split[1].start, 0.3);
});

test('A word edited into two words keeps the caption\'s time, shared between them', () => {
  const r = T.withThunglish([], [part()], [[W(1, 2, 'answeron')]], [0], 'Segoe UI', 1);
  const e = T.editWords(r.texts, r.texts[0].id, 'ads run');
  assert.deepEqual(e[0].capWords.map((w) => [w.s, w.e, w.w]), [[1, 1.5, 'ads'], [1.5, 2, 'run']]);
});

test('Saved and read back: the words come back; nonsense is left out', () => {
  const r = T.withThunglish([], [part()], [SAMPLE], [0], 'Segoe UI', 2);
  const back = textsFromSaved(JSON.parse(JSON.stringify(r.texts)));
  assert.deepEqual(back.map((t) => t.capWords), r.texts.map((t) => t.capWords));
  assert.equal(textsFromSaved([{ text: 'x', start: 0, length: 1, capWords: [{ s: 'bad' }] }])[0].capWords, undefined);
});

test('Up to 5,000 captions are kept (one word at a time over a long video)', () => {
  const many = Array.from({ length: 3000 }, (_x, i) => ({ text: `w${i}`, start: i, length: 0.5, caption: true }));
  assert.equal(textsFromSaved(many).length, 3000);
});

test('Pieces: about 24 s, overlapping; every moment kept from exactly one piece', () => {
  const p = T.pieces(81.4);
  // The last piece is a whole 24 s, counted back from the end.
  assert.deepEqual(p.map((x) => +x.from.toFixed(1)), [0, 20, 40, 57.4]);
  assert.equal(+p[3].length.toFixed(1), 24);
  for (let t = 0; t < 81.4; t += 0.37) assert.equal(p.filter((x) => t >= x.keepFrom && t < x.keepTo).length, 1, `at ${t}`);
  assert.deepEqual(T.pieces(10).map((x) => [x.from, x.length]), [[0, 10]]);
});

test('Pieces start at quiet moments, still overlapping and covering everything', () => {
  const p = T.pieces(81.4, (t) => t - 1.7);
  assert.deepEqual(p.map((x) => +x.from.toFixed(1)), [0, 18.3, 36.6, 54.9, 57.4]);
  assert.equal(+p[p.length - 1].length.toFixed(1), 24);
  for (let i = 1; i < p.length; i++) assert.ok(p[i].from < p[i - 1].from + p[i - 1].length, 'overlap');
  for (let t = 0; t < 81.4; t += 0.29) assert.equal(p.filter((x) => t >= x.keepFrom && t < x.keepTo).length, 1, `at ${t}`);
  // A quiet moment asked for too early or too late is kept in bounds.
  for (const q of [(t) => t - 50, (t) => t + 50]) {
    const r = T.pieces(81.4, q);
    for (let i = 1; i < r.length - 1; i++) assert.ok(r[i].from >= r[i - 1].from + 12 && r[i].from <= r[i - 1].from + 22);
    // The last piece: a whole one from the end, after the one before.
    assert.ok(r[r.length - 1].from > r[r.length - 2].from && Math.abs(r[r.length - 1].from + r[r.length - 1].length - 81.4) < 1e-9);
    for (let t = 0; t < 81.4; t += 0.29) assert.equal(r.filter((x) => t >= x.keepFrom && t < x.keepTo).length, 1, `at ${t}`);
  }
});

test('The quietest moment near a time, over a short stretch', () => {
  const loud = Array.from({ length: 1000 }, (_x, i) => (i >= 480 && i < 486 ? 0.01 : i === 470 ? 0 : 1));
  const q = T.quietNear(loud, 0.02, 10);
  assert.ok(q >= 9.56 && q <= 9.72, `quiet at ${q}`); // the low stretch (9.6–9.7 s), not the single quiet sample (9.4 s)
});

test('Too few words for a loud stretch is spotted; a quiet stretch is fine', () => {
  const few = [W(0, 0.5, 'a'), W(10, 10.5, 'b')];
  assert.equal(T.tooFewWords(few, 0, 20, 0.9), true);
  assert.equal(T.tooFewWords(few, 0, 20, 0.2), false);
  assert.equal(T.tooFewWords(Array.from({ length: 50 }, (_x, i) => W(i * 0.4, i * 0.4 + 0.3, 'w')), 0, 20, 0.9), false);
});

test('A "word" stretched over music is left out; the rest of the piece stays', () => {
  assert.deepEqual(T.dropStretched([W(0, 0.4, 'நீங்க'), W(5, 29, 'Attendant'), W(29, 29.3, 'ok')]).map((w) => w.w), ['நீங்க', 'ok']);
});

test('A lost piece is spotted: other alphabets, the same word again and again', () => {
  assert.equal(T.looksLost(SAMPLE), false);
  assert.equal(T.looksLost([W(0, 1, 'σας்தொத்தரார்'), W(1, 2, 'ошибட்டு'), W(2, 3, 'いやளை')]), true);
  assert.equal(T.looksLost(['a', 'a', 'a', 'a'].map((w, i) => W(i, i + 0.5, 'வேலையில்'))), true);
});

test('Words read from Whisper\'s word-by-word file', () => {
  const srt = '0\n00:00:00,040 --> 00:00:00,300\nநீங்க\n\n1\n00:00:00,300 --> 00:00:00,780\nbranding\n\n2\n00:00:01,000 --> 00:00:01,200\n[BLANK_AUDIO]\n';
  assert.deepEqual(T.wordsFromSrt(srt), [W(0.04, 0.3, 'நீங்க'), W(0.3, 0.78, 'branding')]);
});

test("The video's Thunglish captions on a Cut part's clock: only what the part shows, words moved with them", () => {
  const r = T.withThunglish([], [part()], [SAMPLE], [0], 'Segoe UI', 1);
  // A part from 1 s to 3 s of the video: its own clock starts at 0.
  const inPart = T.mapCaptions(r.texts, [part()], [part({ start: 1, end: 3 })]);
  // "team-ல" (0.78–1.08 s) is still on screen for the part's first 0.08 s; "வச்சு" starts where the part ends.
  assert.deepEqual(inPart.map((t) => t.text), ['team-ல', 'work', 'பண்டுருங்கலா', 'உங்க', 'junior', 'AI']);
  assert.ok(Math.abs(inPart[1].start - 0.08) < 1e-3);
  assert.ok(inPart.every((t) => t.capWords.every((w) => w.s >= 0 && w.s < 2)));
  assert.equal(T.hasThunglish({ texts: r.texts }), true);
  assert.equal(T.hasThunglish({ texts: [{ caption: true }] }), false);
});

test('Where a piece is heard: the graphics card, the card once more, the second chip, then the processor', async () => {
  const { ORDER, pieceArgs } = await import('../../dist/node/services/ffmpeg/thunglish.js');
  assert.deepEqual(ORDER.map((w) => w.name), ['card', 'card', 'chip', 'processor']);
  assert.deepEqual(ORDER.map((w) => w.limit), [1, 1, 2, 4]);
  const a = pieceArgs('x.wav', 20, 24, 'm.bin', ORDER[2], 'o.srt').join(' ');
  assert.match(a, /use_gpu=1:gpu_device=1/);
  assert.match(pieceArgs('x.wav', 0, 24, 'm.bin', ORDER[3], 'o.srt').join(' '), /use_gpu=0/);
});
