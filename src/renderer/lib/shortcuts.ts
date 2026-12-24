// Keyboard shortcuts in a window: the keys someone changed, loaded once and followed when they change in any
// window; which action a key press is, and the keys of an action for a button's name.
import { actionFor, keyText, type KeyArea, type KeyEventLike, type Keymap } from '../../core/keys/shortcuts.js';
import { api } from '../api.js';

let map: Keymap = {};
const listeners = new Set<() => void>();
let started = false;

/** Loads the changed keys; call once at start (keys work with the default ones until then). */
export async function initShortcuts(): Promise<void> {
  if (started) return;
  started = true;
  api.onKeymapChanged((m) => { map = m ?? {}; for (const l of listeners) l(); });
  map = await api.keymapGet().catch(() => ({}));
  for (const l of listeners) l();
}

export function keymap(): Keymap { return map; }

/** Saves changed keys (the editor); every window hears it. */
export async function saveKeymap(next: Keymap): Promise<void> {
  map = await api.keymapSet(next);
  for (const l of listeners) l();
}

/** The action of this key press in these places (the first place wins), or null. */
export function shortcut(areas: KeyArea | readonly KeyArea[], e: KeyEventLike): string | null {
  return actionFor(typeof areas === 'string' ? [areas] : areas, e, map);
}

/** The keys of an action now ("Ctrl+K / Ctrl+Shift+K"), for menus; '' when none. */
export function keysOf(id: string): string {
  return keyText(id, map);
}

/** "Mark In (I)" — a button's name with its keys now; just the name when it has none. */
export function withKey(name: string, id: string): string {
  const k = keyText(id, map);
  return k ? `${name} (${k})` : name;
}
