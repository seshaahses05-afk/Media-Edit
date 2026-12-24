// The Audio tool opened from an editor: which clip's sound it is fixing and for which
// editor, the stretch the clip uses, the fix made before (to change or undo), and where Done / Cancel go back to.
// While it is open the length is locked (Paste writes over, Delete makes silence), so the sound stays in step.
import type { SoundFix } from '../../../core/audio/sound-fix.js';
import { h } from '../../lib/dom.js';
import { backButton } from '../../components/back-button.js';

export interface EditFor {
  /** The editor ("Advanced", "Reel", "Split screen") and the clip ("Video sound", a file name, "CAM 2"). */
  from: string; what: string;
  /** The file the clip's sound comes from, and what was done to it before. */
  orig: string; fix?: SoundFix;
  /** The stretch of the file the clip uses (file seconds): shown and selected at first. */
  range: [number, number];
  /** A mic file: the camera seen in the mini video, and its time minus the mic's. */
  mic?: { video: string; offset: number; name: string };
  /** Done: the fixed sound and its fix (fix null: everything was undone, back to the file as it is); Cancel: null. */
  done(r: { path: string; fix: SoundFix | null } | null): void;
}

/** The header while fixing a clip's sound: where it came from, Cancel and Done. */
export function editForHeader(f: EditFor, busy: boolean, back: () => void, cancel: () => void, done: () => void): HTMLElement[] {
  return [
    // Back: asks first when the sound was changed — Keep changes, Discard or Cancel.
    backButton(f.from, 'audio.back', back),
    h('div', { style: { minWidth: '0' } }, h('div', { class: 'muted vt-crumb' }, `Editing sound for ${f.from}`), h('h1', { class: 'ell', title: f.orig }, f.what)),
    h('span', { class: 'spacer' }),
    h('button', { class: 'btn', onClick: cancel, disabled: busy }, 'Cancel'),
    h('button', { class: 'btn accent at-done', onClick: done, disabled: busy, title: `Use the fixed sound in ${f.from}` }, busy ? 'Saving…' : `Done — back to ${f.from}`),
  ];
}
