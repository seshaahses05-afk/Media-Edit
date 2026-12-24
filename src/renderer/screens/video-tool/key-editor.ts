// Reframe: editor for the selected keyframes. One keyframe: its time and values (Position X / Y %,
// Scale %, Rotation °) as number boxes. Several: move them together by frames, set one value for all of the same
// kind, or delete them.
import { ZOOM_MAX, ZOOM_MIN } from '../../../core/edit/reframe.js';
import type { Motion, MotionProp } from '../../../core/edit/motion.js';
import { h } from '../../lib/dom.js';
import { icon } from '../../icons/icons.js';

export interface KeyEdit { t?: number; x?: number; y?: number; v?: number; prop?: MotionProp }

export interface KeyEditorActions {
  edit(change: KeyEdit): void;
  nudge(frames: number): void;
  remove(): void;
  clear(): void;
}

const NAMES: Record<MotionProp, string> = { pos: 'Position', scale: 'Scale', rot: 'Rotation' };

/** The selected keyframes, with which property each belongs to. */
function picked(m: Motion, sel: ReadonlySet<number>): Array<{ prop: MotionProp; t: number; x?: number; y?: number; v?: number }> {
  return [
    ...m.pos.filter((k) => sel.has(k.id)).map((k) => ({ prop: 'pos' as const, t: k.t, x: k.x, y: k.y })),
    ...m.scale.filter((k) => sel.has(k.id)).map((k) => ({ prop: 'scale' as const, t: k.t, v: k.v })),
    ...m.rot.filter((k) => sel.has(k.id)).map((k) => ({ prop: 'rot' as const, t: k.t, v: k.v })),
  ];
}

/** A labelled number box; `onSet` gets the typed value (empty or invalid input is ignored). */
function numberBox(label: string, value: number | undefined, unit: string, lo: number, hi: number, step: number, onSet: (v: number) => void): HTMLElement {
  return h('label', { class: 'ke-field' }, h('span', null, label),
    h('input', {
      class: 'input sm dark mono', type: 'number', min: String(lo), max: String(hi), step: String(step),
      value: value === undefined ? '' : String(Math.round(value * 100) / 100), placeholder: value === undefined ? '—' : undefined,
      onChange: (e: Event) => {
        const v = Number((e.target as HTMLInputElement).value);
        if ((e.target as HTMLInputElement).value !== '' && Number.isFinite(v)) onSet(Math.min(hi, Math.max(lo, v)));
      },
    }), h('span', { class: 'muted' }, unit));
}

export function keyEditor(m: Motion, sel: ReadonlySet<number>, duration: number, a: KeyEditorActions): HTMLElement | null {
  const ks = picked(m, sel);
  if (!ks.length) return null;
  const props = [...new Set(ks.map((k) => k.prop))];
  const one = ks.length === 1 ? ks[0] : null;
  // The same value in every selected keyframe is shown; otherwise the box is empty (typing sets them all).
  const same = (f: 'x' | 'y' | 'v') => (ks.every((k) => k[f] === ks[0][f]) ? ks[0][f] : undefined);
  const title = one ? `${NAMES[one.prop]} keyframe` : `${ks.length} keyframes${props.length === 1 ? ` · ${NAMES[props[0]]}` : ''}`;
  return h('section', { class: 'vt-sec ke' },
    h('div', { class: 'row-between' }, h('div', { class: 'section-label' }, title),
      h('button', { class: 'link-btn', onClick: () => a.clear() }, 'Deselect')),
    h('div', { class: 'ke-grid' },
      one ? numberBox('Time', one.t, 's', 0, duration, 0.01, (t) => a.edit({ t })) : null,
      props.length === 1 && props[0] === 'pos' ? [
        numberBox('X', same('x'), '%', 0, 100, 0.1, (x) => a.edit({ x })),
        numberBox('Y', same('y'), '%', 0, 100, 0.1, (y) => a.edit({ y })),
      ] : null,
      props.length === 1 && props[0] === 'scale' ? numberBox('Scale', same('v'), '%', ZOOM_MIN, ZOOM_MAX, 1, (v) => a.edit({ v, prop: 'scale' })) : null,
      props.length === 1 && props[0] === 'rot' ? numberBox('Rotation', same('v'), '°', -180, 180, 0.5, (v) => a.edit({ v, prop: 'rot' })) : null),
    h('div', { class: 'ke-btns' },
      h('button', { class: 'btn sm', title: 'One frame earlier', onClick: () => a.nudge(-1) }, '−1f'),
      h('button', { class: 'btn sm', title: 'One frame later', onClick: () => a.nudge(1) }, '+1f'),
      h('span', { class: 'spacer' }),
      h('button', { class: 'btn sm', title: 'Delete (Del)', onClick: () => a.remove() }, icon('trash', 13), 'Delete')));
}
