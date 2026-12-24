// Unit tests for the keyboard shortcuts: reading a key press, the defaults, changing keys, clashes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { comboOf, normalizeCombo, actionFor, keysFor, clashes, conflicts, cleanKeymap, DEFAULT_SHORTCUTS, AREAS } = require('../../dist/node/core/keys/shortcuts.js');

const ev = (key, mods = {}, code) => ({ key, code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...mods });

test('a key press as text: modifiers in one order, the key itself whatever Shift does to it', () => {
  assert.equal(comboOf(ev('k', { ctrlKey: true })), 'Ctrl+K');
  assert.equal(comboOf(ev('K', { ctrlKey: true, shiftKey: true })), 'Ctrl+Shift+K');
  assert.equal(comboOf(ev('<', { shiftKey: true }, 'Comma')), 'Shift+,');
  assert.equal(comboOf(ev('ArrowLeft', { shiftKey: true })), 'Shift+Left');
  assert.equal(comboOf(ev(' ')), 'Space');
  assert.equal(comboOf(ev('Delete')), 'Del');
  assert.equal(comboOf(ev('Escape')), 'Esc');
  assert.equal(comboOf(ev('z', { metaKey: true })), 'Ctrl+Z', '⌘ counts as Ctrl');
  assert.equal(comboOf(ev('Shift', { shiftKey: true })), null, 'a lone modifier is not a key');
  assert.equal(comboOf(ev('\u0013', { ctrlKey: true, altKey: true }, 'KeyS')), 'Ctrl+Alt+S', 'the key from its place on the keyboard');
});

test('typed keys are tidied; nonsense is refused', () => {
  assert.equal(normalizeCombo('shift + ctrl + k'), 'Ctrl+Shift+K');
  assert.equal(normalizeCombo('Shift+Delete'), 'Shift+Del');
  assert.equal(normalizeCombo('alt+left'), 'Alt+Left');
  assert.equal(normalizeCombo('Ctrl+'), null);
  assert.equal(normalizeCombo('A+B'), null);
  assert.equal(normalizeCombo('+'), '+');
  assert.equal(normalizeCombo('Ctrl++'), 'Ctrl++');
  assert.equal(normalizeCombo('Shift+='), 'Shift+=');
});

test('starting keys', () => {
  const act = (areas, e) => actionFor(areas, e, {});
  assert.equal(act(['edit'], ev('k', { ctrlKey: true })), 'edit.split', 'Ctrl+K splits');
  assert.equal(act(['edit'], ev('s')), 'edit.snap', 'S: snapping');
  assert.equal(act(['edit'], ev('ArrowRight', { shiftKey: true })), 'edit.fiveFwd', 'Shift+→: five frames');
  assert.equal(act(['common', 'edit'], ev('m', { ctrlKey: true })), 'common.export');
});

test('every action has a place, a name and its own id; no default key does two things in one place', () => {
  const ids = DEFAULT_SHORTCUTS.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
  const areas = new Set(AREAS.map(([a]) => a));
  for (const s of DEFAULT_SHORTCUTS) { assert.ok(areas.has(s.area), s.id); assert.ok(s.name.length > 2, s.id); }
  assert.deepEqual(conflicts({}), []);
});

test('changing keys: the new one works, the old one does not; a clash is found; Reset = drop the change', () => {
  const map = { 'edit.snap': ['Shift+L'] };
  assert.equal(actionFor(['edit'], ev('L', { shiftKey: true }), map), 'edit.snap');
  assert.equal(actionFor(['edit'], ev('s'), map), null);
  assert.deepEqual(clashes('edit.snap', 'Ctrl+K', {}), ['edit.split']);
  assert.deepEqual(clashes('edit.snap', 'Ctrl+S', {}), ['common.save'], 'common keys work in Video edit too');
  assert.deepEqual(clashes('audio.play', 'Ctrl+K', {}), [], 'another place may use it');
  const bad = { 'edit.snap': ['Ctrl+K'] };
  assert.deepEqual(conflicts(bad), [{ combo: 'Ctrl+K', ids: ['edit.snap', 'edit.split'] }]);
  assert.deepEqual(keysFor('edit.snap', {}), ['S']);
});

test('saved keys are cleaned: unknown actions and keys out, defaults dropped, at most four', () => {
  const c = cleanKeymap({ 'edit.snap': ['s'], 'edit.markIn': ['shift+l', 'nonsense+x+y', 'Shift+L'], 'player.loop': ['Q'], 'no.such': ['A'], 'edit.split': [] , 'edit.markOut': ['A', 'B', 'C', 'D', 'E'] });
  assert.deepEqual(c, { 'edit.markIn': ['Shift+L'], 'edit.split': [], 'edit.markOut': ['A', 'B', 'C', 'D'] });
  assert.deepEqual(cleanKeymap(null), {});
});
