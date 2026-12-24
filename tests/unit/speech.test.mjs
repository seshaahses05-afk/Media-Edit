// Unit tests for Remove silence by speech: speech is kept; silence, steady background noise, hum and
// distant chatter are found as gaps; flashes of noise (knocks) are not words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { SpeechFinder, findSpeechGaps, combineSpeech, speechMask, SPEECH_SR } = require('../../dist/node/core/audio/speech.js');

const SR = SPEECH_SR;
let seed = 3;
const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
const noise = (sec, a) => Float32Array.from({ length: Math.round(sec * SR) }, () => rand() * 2 * a);
/** A voice-like sound: a pitch (with its harmonics) in syllables, gliding a little. */
function voice(sec, a, f0 = 130, syll = 4) {
  const n = Math.round(sec * SR), out = new Float32Array(n);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR, f = f0 * (1 + 0.08 * Math.sin(2 * Math.PI * 0.7 * t));
    ph += (2 * Math.PI * f) / SR;
    let s = 0;
    for (let h = 1; h * f < 3400; h++) s += Math.sin(h * ph) / h;
    const env = 0.25 + 0.75 * Math.max(0, Math.sin(Math.PI * syll * t)) ** 0.6;
    out[i] = a * s * env;
  }
  return out;
}
const mix = (...xs) => { const n = Math.max(...xs.map((x) => x.length)), o = new Float32Array(n); for (const x of xs) for (let i = 0; i < x.length; i++) o[i] += x[i]; return o; };
const cat = (...xs) => { const o = new Float32Array(xs.reduce((s, x) => s + x.length, 0)); let at = 0; for (const x of xs) { o.set(x, at); at += x.length; } return o; };
function track(x) { const f = new SpeechFinder(); for (let i = 0; i < x.length; i += 4000) f.push(x.subarray(i, i + 4000)); return f.finish(); }
const near = (a, b, tol = 0.35) => Math.abs(a - b) <= tol;

test('Pure silence around a voice: the silence is found, the voice kept', () => {
  const x = cat(new Float32Array(3 * SR), voice(4, 0.2), new Float32Array(3 * SR));
  const gaps = findSpeechGaps(track(x), 0.5, 0, 10);
  assert.equal(gaps.length, 2);
  assert.ok(gaps[0].start === 0 && near(gaps[0].end, 3), JSON.stringify(gaps));
  assert.ok(near(gaps[1].start, 7) && gaps[1].end === 10, JSON.stringify(gaps));
});

test('Steady background noise (a fan) with nobody talking is cut; the voice over it is kept', () => {
  const x = mix(noise(12, 0.05), cat(new Float32Array(4 * SR), voice(4, 0.2), new Float32Array(4 * SR)));
  const gaps = findSpeechGaps(track(x), 0.5, 0, 12);
  assert.equal(gaps.length, 2, JSON.stringify(gaps));
  assert.ok(near(gaps[0].end, 4) && near(gaps[1].start, 8), JSON.stringify(gaps));
});

test('Mains hum (50 Hz and its harmonics) is not a voice', () => {
  const n = 6 * SR, hum = Float32Array.from({ length: n }, (_v, i) => 0.08 * (Math.sin((2 * Math.PI * 50 * i) / SR) + 0.6 * Math.sin((2 * Math.PI * 150 * i) / SR) + 0.4 * Math.sin((2 * Math.PI * 250 * i) / SR)));
  assert.deepEqual(findSpeechGaps(track(hum), 0.5, 0, 6), [{ start: 0, end: 6 }]);
});

test('Distant chatter alone is cut; the near, louder voice is kept', () => {
  const crowd = mix(voice(14, 0.02, 180, 3.3), voice(14, 0.02, 220, 4.6), voice(14, 0.018, 110, 2.7), noise(14, 0.01));
  const x = mix(crowd, cat(new Float32Array(5 * SR), voice(4, 0.25), new Float32Array(5 * SR)));
  const gaps = findSpeechGaps(track(x), 0.6, 0, 14);
  assert.equal(gaps.length, 2, JSON.stringify(gaps));
  assert.ok(near(gaps[0].end, 5, 0.45) && near(gaps[1].start, 9, 0.45), JSON.stringify(gaps));
});

test('A knock in silence is not a word; Gentle keeps short pauses, Strong cuts them', () => {
  const knock = new Float32Array(Math.round(0.05 * SR)).map(() => rand() * 1.2);
  const t = track(cat(new Float32Array(2 * SR), knock, new Float32Array(2 * SR)));
  assert.equal(speechMask(t, 0.5).reduce((s, v) => s + v, 0), 0);
  const talk = track(cat(voice(3, 0.2), new Float32Array(Math.round(0.6 * SR)), voice(3, 0.2)));
  assert.equal(findSpeechGaps(talk, 0, 0, 6.6).length, 0);
  assert.equal(findSpeechGaps(talk, 1, 0, 6.6).length, 1);
});

test('Two sources together: speech where either speaks; a muted one is left out', () => {
  const a = track(cat(voice(3, 0.2), new Float32Array(3 * SR))), b = track(cat(new Float32Array(3 * SR), voice(3, 0.2)));
  const both = combineSpeech([{ track: a, offset: 0 }, { track: b, offset: 0 }], 0, 6);
  assert.deepEqual(findSpeechGaps(both, 0.5, 0, 6), []);
  const muted = combineSpeech([{ track: a, offset: 0 }, { track: b, offset: 0, gain: 0 }], 0, 6);
  const g = findSpeechGaps(muted, 0.5, 0, 6);
  assert.ok(g.length === 1 && near(g[0].start, 3) && g[0].end === 6, JSON.stringify(g));
});
