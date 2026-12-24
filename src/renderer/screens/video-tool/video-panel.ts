// The Video tracks section of the Video tool's right panel: Insert video or photo…,
// and for the selected upper clip its place (left / right, up / down), size, opacity and fades.
import { SIZE_MAX, SIZE_MIN, type VideoClip, type VideoTrack } from '../../../core/edit/video-tracks.js';
import { h } from '../../lib/dom.js';
import { icon } from '../../icons/icons.js';
import { syncRange } from '../../lib/range-fill.js';

export interface VideoPanelActions {
  insert(): void;
  /** A text clip at the playhead. */
  addText?(): void;
  /** A selected text clip's own settings (font, style, animation). */
  textBody?: HTMLElement[];
  set(id: number, change: Partial<Pick<VideoClip, 'x' | 'y' | 'size' | 'opacity' | 'fadeIn' | 'fadeOut'>>, done: boolean): void;
  remove(id: number): void;
}

const FADES: Array<[number, string]> = [[0, 'None'], [0.5, '0.5 s'], [1, '1 s'], [2, '2 s']];

function slider(label: string, value: number, min: number, max: number, unit: string, disabled: boolean, set: (v: number, done: boolean) => void): HTMLElement {
  const text = h('span', { class: 'mono vt-vol' }, `${Math.round(value)}${unit}`);
  const input = h('input', {
    type: 'range', min: String(min), max: String(max), step: '1', value: String(Math.round(value)), 'aria-label': label, disabled,
    onInput: (e: Event) => { const v = Number((e.target as HTMLInputElement).value); text.textContent = `${v}${unit}`; set(v, false); },
    onChange: (e: Event) => set(Number((e.target as HTMLInputElement).value), true),
  }) as HTMLInputElement;
  syncRange(input);
  return h('label', { class: 'vt-volume' }, label, input, text);
}

function fadeChoice(label: string, value: number, disabled: boolean, pick: (v: number) => void): HTMLElement {
  return h('div', null, h('div', { class: 'vp-sub' }, label),
    h('div', { class: 'fp-choice', role: 'group', 'aria-label': label, style: { gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' } },
      FADES.map(([v, text]) => h('button', { 'aria-pressed': String(Math.abs(value - v) < 1e-6), disabled, onClick: () => pick(v) }, text))));
}

export function videoSection(sel: VideoClip | null, track: VideoTrack | null, tc: (t: number) => string, a: VideoPanelActions): HTMLElement {
  const locked = !!track?.locked;
  const clip = sel ? [
    h('div', { class: 'sr-item sr-picked' },
      h('span', { class: 'ell vp-name', title: sel.text ? sel.text.text : sel.path }, icon(sel.text ? 'typeT' : sel.image ? 'image' : 'video', 13), ' ', sel.name),
      h('span', { class: 'mono muted' }, `V${sel.track + 1} · ${tc(sel.start)}`),
      h('button', { class: 'icon-btn sm', 'aria-label': `Remove ${sel.name}`, title: locked ? 'The track is locked' : 'Remove (Delete)', disabled: locked, onClick: () => a.remove(sel.id) },
        icon('x', 11, { stroke: 2.4 }))),
    ...(sel.text ? a.textBody ?? [] : []),
    h('div', { class: 'vp-sliders' },
      slider('Left / right', sel.x, -50, 150, '%', locked, (v, done) => a.set(sel.id, { x: v }, done)),
      slider('Up / down', sel.y, -50, 150, '%', locked, (v, done) => a.set(sel.id, { y: v }, done)),
      slider('Size', sel.size, SIZE_MIN, SIZE_MAX, '%', locked, (v, done) => a.set(sel.id, { size: v }, done)),
      slider('Opacity', sel.opacity, 0, 100, '%', locked, (v, done) => a.set(sel.id, { opacity: v }, done))),
    h('div', { class: 'vp-fades' },
      fadeChoice('Fade in', sel.fadeIn, locked, (v) => a.set(sel.id, { fadeIn: v }, true)),
      fadeChoice('Fade out', sel.fadeOut, locked, (v) => a.set(sel.id, { fadeOut: v }, true))),
  ] : [];
  return h('section', { class: 'vt-sec' }, h('div', { class: 'section-label' }, 'Video tracks'),
    clip,
    h('div', { class: 'row-wrap' },
      h('button', { class: 'btn sm sr-insert', title: 'Pick a video or photo; it starts at the playhead on a free upper track', onClick: () => a.insert() },
        icon('video', 13), 'Insert video or photo…'),
      a.addText ? h('button', { class: 'btn sm sr-insert', title: 'A text at the playhead on a free upper track; drag it to any track', onClick: () => a.addText!() },
        icon('typeT', 13), 'Add text') : null));
}
