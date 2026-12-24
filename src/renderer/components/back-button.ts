// One Back button for every screen: "← Back" at the top left; pointing at it says where it goes, with its key.
import { h } from '../lib/dom.js';
import { icon } from '../icons/icons.js';
import { withKey } from '../lib/shortcuts.js';

/** "← Back" — `to` names where it goes ("the gallery", "Video edit"); `key` is its action in the shortcut list. */
export function backButton(to: string, key: string, run: () => void, extra = ''): HTMLElement {
  return h('button', { class: 'btn back-btn' + (extra ? ' ' + extra : ''), 'aria-label': `Back to ${to}`, title: withKey(`Back to ${to}`, key), onClick: run },
    icon('back', 15), 'Back');
}
