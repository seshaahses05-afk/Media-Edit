// Keyboard shortcuts: every key the app answers to, by place, the usual
// video-editing keys where there is one; anyone can change them (Help › Keyboard shortcuts). A key is written "Ctrl+Shift+K".
// Pure; tested.
import { DEFAULT_SHORTCUTS } from './default-keys.js';

/** Where a key works. Keys of places shown together must differ (TOGETHER). */
export type KeyArea = 'common' | 'edit' | 'project' | 'reel' | 'organizer' | 'export' | 'audio' | 'multicam';

export const AREAS: Array<[KeyArea, string]> = [
  ['common', 'Video edit, Reframe and Reel edit'],
  ['edit', 'Video edit and Reframe'],
  ['project', 'Video edit’s Project panel'],
  ['reel', 'Reel edit'],
  ['organizer', 'Organizer (gallery)'],
  ['export', 'Export page'],
  ['audio', 'Audio tool'],
  ['multicam', 'Multicam'],
];

/** Places whose keys work at the same time: one key cannot do two things there. */
export const TOGETHER: KeyArea[][] = [['common', 'edit'], ['common', 'reel']];

export interface ShortcutDef { id: string; area: KeyArea; name: string; keys: string[] }
/** The keys someone changed: action → its keys (in place of the default ones; [] = none). */
export type Keymap = Record<string, string[]>;
export interface KeyEventLike { key: string; code?: string; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; metaKey?: boolean }

export { DEFAULT_SHORTCUTS };
const byId = new Map(DEFAULT_SHORTCUTS.map((s) => [s.id, s]));

export function shortcutDef(id: string): ShortcutDef | undefined {
  return byId.get(id);
}

const CODES: Record<string, string> = {
  Equal: '=', Minus: '-', Backslash: '\\', Comma: ',', Period: '.', Slash: '/', BracketLeft: '[', BracketRight: ']',
  Semicolon: ';', Quote: "'", Backquote: '`', Space: 'Space',
};
const NAMES: Record<string, string> = {
  ' ': 'Space', ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', Escape: 'Esc', Delete: 'Del',
  Spacebar: 'Space', Esc: 'Esc', Del: 'Del',
};
const MODS = ['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'OS'];

/** The key itself, the same whatever Shift does to it ("Shift+," not "<") when the keyboard says which key it was. */
function baseKey(e: KeyEventLike): string | null {
  if (MODS.includes(e.key)) return null;
  const c = e.code ?? '';
  if (/^Key[A-Z]$/.test(c)) return c.slice(3);
  if (/^Digit\d$/.test(c)) return c.slice(5);
  if (CODES[c]) return CODES[c];
  if (NAMES[e.key]) return NAMES[e.key];
  if (e.key.length === 1) return e.key.toUpperCase();
  return e.key || null;
}

/** "Ctrl+Alt+Shift+K" for a key press (⌘ counts as Ctrl); null for a lone Ctrl, Shift, Alt… */
export function comboOf(e: KeyEventLike): string | null {
  const k = baseKey(e);
  if (!k) return null;
  return [(e.ctrlKey || e.metaKey) && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', k].filter(Boolean).join('+');
}

/** A typed key ("ctrl + shift + k", "Shift+Delete") in the form above; null when it is not one. */
export function normalizeCombo(text: string): string | null {
  // The + key itself: "+", "Ctrl++".
  const plusKey = /\+\s*\+\s*$|^\s*\+\s*$/.test(text);
  const parts = text.replace(/\+\s*$/, plusKey ? '+PLUS' : '').split('+').map((p) => p.trim()).filter(Boolean).map((p) => (p === 'PLUS' ? '+' : p));
  if (!parts.length) return null;
  const mods = new Set<string>();
  let key = '';
  for (const p of parts) {
    const l = p.toLowerCase();
    if (['ctrl', 'control', 'cmd', 'meta'].includes(l)) mods.add('Ctrl');
    else if (l === 'alt' || l === 'option') mods.add('Alt');
    else if (l === 'shift') mods.add('Shift');
    else if (key) return null;
    else key = NAMES[p] ?? (p.length === 1 ? p.toUpperCase() : p[0].toUpperCase() + p.slice(1));
  }
  if (!key) return null;
  if (key === 'Delete') key = 'Del';
  if (key === 'Escape') key = 'Esc';
  return [mods.has('Ctrl') && 'Ctrl', mods.has('Alt') && 'Alt', mods.has('Shift') && 'Shift', key].filter(Boolean).join('+');
}

/** The keys of an action now: the changed ones, or the default ones. */
export function keysFor(id: string, map: Keymap): string[] {
  return map[id] ?? byId.get(id)?.keys ?? [];
}

/** The action a key press does in these places (the first place that has it wins); null when none. */
export function actionFor(areas: readonly KeyArea[], e: KeyEventLike, map: Keymap): string | null {
  const combo = comboOf(e);
  if (!combo) return null;
  for (const a of areas) {
    for (const s of DEFAULT_SHORTCUTS) if (s.area === a && keysFor(s.id, map).includes(combo)) return s.id;
  }
  return null;
}

/** Places whose keys must differ from this place's. */
function sharing(area: KeyArea): KeyArea[] {
  const out = new Set<KeyArea>([area]);
  for (const g of TOGETHER) if (g.includes(area)) for (const a of g) out.add(a);
  return [...out];
}

/** Other actions using this key where it would clash with `id` (for the editor's warning). */
export function clashes(id: string, combo: string, map: Keymap): string[] {
  const me = byId.get(id);
  if (!me) return [];
  const where = sharing(me.area);
  return DEFAULT_SHORTCUTS.filter((s) => s.id !== id && where.includes(s.area) && keysFor(s.id, map).includes(combo)).map((s) => s.id);
}

/** Every key that does two things in one place: the key and the actions. */
export function conflicts(map: Keymap): Array<{ combo: string; ids: string[] }> {
  const out: Array<{ combo: string; ids: string[] }> = [];
  const seen = new Set<string>();
  for (const s of DEFAULT_SHORTCUTS) {
    for (const combo of keysFor(s.id, map)) {
      const ids = [s.id, ...clashes(s.id, combo, map)].sort();
      const key = combo + '|' + ids.join(',');
      if (ids.length > 1 && !seen.has(key)) { seen.add(key); out.push({ combo, ids }); }
    }
  }
  return out;
}

/** The changed keys only (an action set back to its default keys is dropped); unknown actions are left out. */
export function cleanKeymap(map: unknown): Keymap {
  const out: Keymap = {};
  if (!map || typeof map !== 'object') return out;
  for (const [id, keys] of Object.entries(map as Record<string, unknown>)) {
    const def = byId.get(id);
    if (!def || !Array.isArray(keys)) continue;
    const list = [...new Set(keys.map((k) => (typeof k === 'string' ? normalizeCombo(k) : null)).filter((k): k is string => !!k))].slice(0, 4);
    if (list.join('|') !== def.keys.join('|')) out[id] = list;
  }
  return out;
}

/** "I" or "Ctrl+K / Ctrl+Shift+K" — for a button's name; '' when it has none. */
export function keyText(id: string, map: Keymap): string {
  return keysFor(id, map).join(' / ');
}
