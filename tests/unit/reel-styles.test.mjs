// Unit tests for Reel edit step 4a: text styles and more colour looks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { TEXT_PRESETS, fxFromSaved } = require('../../dist/node/core/reel/text-styles.js');
const { textsFromSaved } = require('../../dist/node/core/reel/reel-items.js');
const { LOOKS, lookFilter, isPlainLook, lookFromSaved, NO_LOOK } = require('../../dist/node/core/reel/look.js');

test('24 text styles, each with a name, a font and a valid colour', () => {
  // 24 styles and Thunglish caption's Teal box.
  assert.equal(TEXT_PRESETS.length, 25);
  assert.equal(new Set(TEXT_PRESETS.map((p) => p.id)).size, 25);
  for (const p of TEXT_PRESETS) assert.match(p.color, /^#[0-9A-F]{6}$/i, p.id);
});

test('saved effects are checked; a saved text keeps its style', () => {
  assert.deepEqual(fxFromSaved({ glow: '#FF00AA', strokeW: 999, caps: true, glitch: 'yes', evil: 1 }), { glow: '#FF00AA', strokeW: 30, caps: true });
  const t = textsFromSaved([{ text: 'Hi', start: 0, length: 2, fx: { fill2: '#123456' }, preset: 'sunset' }])[0];
  assert.deepEqual([t.fx.fill2, t.preset], ['#123456', 'sunset']);
});

test('19 looks; every one but Original changes the picture, and saves back', () => {
  assert.equal(LOOKS.length, 19);
  for (const [k] of LOOKS) {
    const look = { ...NO_LOOK, preset: k };
    assert.equal(isPlainLook(look), k === 'none', k);
    if (k !== 'none') assert.match(lookFilter(look), /^format=rgb24,/);
    assert.equal(lookFromSaved(look).preset, k);
  }
});
