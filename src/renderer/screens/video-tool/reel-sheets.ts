// Reel edit's tool sheets: what opens above the tool bar when a tool is
// tapped — Edit, Add clips, Add audio, Filter, Speed (Text is in reel-text.ts). Big buttons, few words.
import { withKey } from '../../lib/shortcuts.js';
import { LOOKS, type LookPreset, type ReelLook } from '../../../core/reel/look.js';
import { SPEEDS, TRANS, TRANS_DURS, type ReelPart, type ReelTrans, type TransKind } from '../../../core/reel/reel.js';
import type { ReelMusic } from '../../../core/reel/reel-items.js';
import { h } from '../../lib/dom.js';
import { icon, type IconName } from '../../icons/icons.js';
import { syncRange } from '../../lib/range-fill.js';
import { transitionTile } from './transition-mix.js';

export type ReelTool = 'edit' | 'reframe' | 'layer' | 'image' | 'export' | 'video' | 'sound' | 'clips' | 'audio' | 'text' | 'sticker' | 'filter' | 'speed' | 'cover' | 'trans' | 'anim';

export interface TrimActions {
  split(): void; remove(): void; move(by: -1 | 1): void; reset(): void; silence(): void;
  /** The part's sound in the Audio tool, or cleaned at once. */
  editAudio(): void; cleanVoice(): void;
}

const bigBtn = (glyph: IconName, text: string, run: () => void, disabled = false, title?: string) =>
  h('button', { class: 'rp-big', disabled, title: title ?? text, onClick: run }, icon(glyph, 20), h('span', null, text));

export function trimSheet(parts: readonly ReelPart[], sel: number | null, a: TrimActions): HTMLElement {
  const i = parts.findIndex((p) => p.id === sel);
  return h('div', { class: 'rp-sheet-row' },
    bigBtn('split', 'Split', a.split, false, withKey('Split at the playhead', 'reel.split')),
    bigBtn('trash', 'Delete', a.remove, i < 0 || parts.length < 2, 'Delete the selected part (Delete)'),
    bigBtn('chevLeft', 'Move left', () => a.move(-1), i <= 0),
    bigBtn('chevRight', 'Move right', () => a.move(1), i < 0 || i >= parts.length - 1),
    bigBtn('silence', 'Remove silence', a.silence, false, 'Cut the silent stretches out of the reel'),
    bigBtn('wave', 'Edit audio', a.editAudio, false, 'Fix the sound of the selected part (or the one at the playhead) in the Audio tool'),
    bigBtn('captions', 'Clean voice', a.cleanVoice, false, 'Take the steady noise out of the part’s sound (DeNoise from the quietest moment)'),
    bigBtn('undo', 'Start over', a.reset, false, 'Back to one part: the Reframe start and end'));
}

/** Add clips: a video or photo after the selected part, or as a layer over the picture. */
export function clipsSheet(add: () => void, addLayer: () => void): HTMLElement {
  return h('div', { class: 'rp-sheet-row' },
    bigBtn('plus', 'After this clip', add, false, 'Add a video or photo after the selected part'),
    bigBtn('layers', 'As a layer', addLayer, false, 'Add a video or photo over the picture, at the playhead'));
}

function pctSlider(label: string, value: number, max: number, set: (v: number, done: boolean) => void, unit = '%'): HTMLElement {
  const text = h('span', { class: 'mono rp-val' }, `${value}${unit}`);
  const input = h('input', {
    type: 'range', min: '0', max: String(max), step: unit === 's' ? '0.5' : '5', value: String(value), 'aria-label': label,
    onInput: (e: Event) => { const v = Number((e.target as HTMLInputElement).value); text.textContent = `${v}${unit}`; set(v, false); },
    onChange: (e: Event) => set(Number((e.target as HTMLInputElement).value), true),
  }) as HTMLInputElement;
  syncRange(input);
  return h('label', { class: 'rp-slider' }, h('span', null, label), input, text);
}

export interface AudioActions {
  add(): void;
  setVideoVolume(v: number, done: boolean): void;
  set(change: Partial<ReelMusic>, done: boolean): void;
  remove(): void;
  /** The selected music in the Audio tool, or cleaned at once. */
  editAudio(): void; cleanVoice(): void;
}

/** Add audio: the video's own sound volume, and for the selected music its volume, fades and Delete. */
export function audioSheet(m: ReelMusic | null, videoVolume: number, a: AudioActions): HTMLElement {
  return h('div', { class: 'rp-sheet-col' },
    h('div', { class: 'rp-sheet-row' },
      bigBtn('audio', 'Add music', a.add, false, 'Add a sound file at the playhead'),
      m ? bigBtn('trash', 'Delete', a.remove, false, 'Delete the selected music (Delete)') : null,
      m ? bigBtn('wave', m.fix ? 'Edit audio ✓' : 'Edit audio', a.editAudio, false, 'Fix this music’s sound in the Audio tool') : null,
      m ? bigBtn('captions', 'Clean voice', a.cleanVoice, false, 'Take the steady noise out (DeNoise from the quietest moment)') : null),
    h('div', { class: 'rp-sliders' },
      pctSlider('Video sound', Math.round(videoVolume * 100), 200, (v, done) => a.setVideoVolume(v, done)),
      m ? [
        pctSlider('Music', m.volume, 200, (v, done) => a.set({ volume: v }, done)),
        pctSlider('Fade in', m.fadeIn, 10, (v, done) => a.set({ fadeIn: v }, done), 's'),
        pctSlider('Fade out', m.fadeOut, 10, (v, done) => a.set({ fadeOut: v }, done), 's'),
      ] : null));
}

/**
 * The Transition panel: a tile for each of the 20 transitions (a picture of it halfway) and None, the
 * length, and Use for every join. `t` is the selected join's transition; `hasJoin` false when the reel has one part.
 */
export function transSheet(t: ReelTrans | null, hasJoin: boolean, set: (t: ReelTrans | null) => void, setAll: () => void): HTMLElement {
  const dur = t?.dur ?? 0.5;
  const tile = (k: TransKind | null, label: string) => h('button', {
    class: 'rp-trans-tile', 'aria-pressed': String(k ? t?.kind === k : !t), disabled: !hasJoin, title: label,
    onClick: () => set(k ? { kind: k, dur } : null),
  }, k ? transitionTile(k) : h('span', { class: 'rp-trans-none' }, '∅'), h('span', null, label));
  return h('div', { class: 'rp-sheet-col' },
    h('div', { class: 'rp-trans-grid', role: 'group', 'aria-label': 'Transition' }, tile(null, 'None'), TRANS.map(([k, label]) => tile(k, label))),
    h('div', { class: 'section-label' }, 'Length'),
    h('div', { class: 'rp-chips', role: 'group', 'aria-label': 'Length' },
      TRANS_DURS.map((d) => h('button', { class: 'rp-chip', 'aria-pressed': String(!!t && Math.abs(t.dur - d) < 1e-9), disabled: !t, onClick: () => t && set({ ...t, dur: d }) }, `${d} s`))),
    h('button', { class: 'btn sm', disabled: !t, onClick: setAll }, 'Use for every join'));
}

/** Cover: use the frame at the playhead; shows the chosen one. */
export function coverSheet(picture: string, chosen: boolean, a: { use(): void; clear(): void }): HTMLElement {
  return h('div', { class: 'rp-sheet-row' },
    chosen ? h('span', { class: 'rp-cover', style: { backgroundImage: picture ? `url("${picture}")` : '' }, title: 'Cover picture' }) : null,
    bigBtn('snapshot', 'Use this frame', a.use, false, 'The frame at the playhead becomes the cover'),
    chosen ? bigBtn('x', 'No cover', a.clear) : null);
}

export function speedSheet(part: ReelPart | null, setSpeed: (speed: number, all: boolean) => void): HTMLElement {
  const cur = part?.speed ?? 1;
  return h('div', { class: 'rp-sheet-col' },
    h('div', { class: 'rp-chips', role: 'group', 'aria-label': 'Speed' },
      SPEEDS.map((s) => h('button', { class: 'rp-chip', 'aria-pressed': String(Math.abs(s - cur) < 1e-9), disabled: !part, onClick: () => setSpeed(s, false) }, `${s}×`))),
    h('button', { class: 'link-btn rp-all', disabled: !part, onClick: () => setSpeed(cur, true) }, `Use ${cur}× for every part`));
}

export interface FilterActions { set(change: Partial<ReelLook>, done: boolean): void }

/** `still`: a picture of the current frame, shown in each look (CSS filter ids `reel-look-<preset>`). */
export function filterSheet(look: ReelLook, still: string, a: FilterActions): HTMLElement {
  const slider = (label: string, key: 'brightness' | 'contrast' | 'saturation', min: number, max: number) => {
    const text = h('span', { class: 'mono rp-val' }, String(look[key]));
    const input = h('input', {
      type: 'range', min: String(min), max: String(max), step: '1', value: String(look[key]), 'aria-label': label,
      onInput: (e: Event) => { const v = Number((e.target as HTMLInputElement).value); text.textContent = String(v); a.set({ [key]: v }, false); },
      onChange: (e: Event) => a.set({ [key]: Number((e.target as HTMLInputElement).value) }, true),
    }) as HTMLInputElement;
    syncRange(input);
    return h('label', { class: 'rp-slider' }, h('span', null, label), input, text);
  };
  return h('div', { class: 'rp-sheet-col' },
    h('div', { class: 'rp-looks', role: 'group', 'aria-label': 'Look' }, LOOKS.map(([k, name]) => h('button', {
      class: 'rp-look', 'aria-pressed': String(look.preset === k), onClick: () => a.set({ preset: k as LookPreset }, true),
    }, h('span', { class: 'rp-look-pic', style: { backgroundImage: still ? `url("${still}")` : '', filter: `url(#reel-look-${k})` } }), h('span', null, name)))),
    h('div', { class: 'rp-sliders' },
      slider('Brightness', 'brightness', -50, 50), slider('Contrast', 'contrast', -50, 50), slider('Saturation', 'saturation', -100, 100)));
}
