// Speed / Duration on the Video edit timeline: Speed % and
// Duration (each sets the other), Reverse, Keep voice pitch, and Ripple (the clips after it move along).
import { SPEED_MAX, SPEED_MIN } from '../../../core/edit/clip-speed.js';
import { openModal } from '../../components/modal.js';
import { h } from '../../lib/dom.js';

export interface SpeedChoice { speed: number; reverse: boolean; keepPitch: boolean; ripple: boolean }

export interface SpeedCtx {
  /** The clip's speed now, its length on the timeline (s) and its file stretch (s). */
  speed: number; length: number; span: number;
  reversed: boolean; keepPitch: boolean; hasSound: boolean;
  tc(t: number): string;
  apply(c: SpeedChoice): void;
}

let lastRipple = true;

export function openSpeedDialog(c: SpeedCtx): void {
  const pct = h('input', { class: 'input sm dark mono sd-num', type: 'number', min: String(SPEED_MIN * 100), max: String(SPEED_MAX * 100), step: '1', value: String(Math.round(c.speed * 1000) / 10) }) as HTMLInputElement;
  const dur = h('input', { class: 'input sm dark mono sd-num', type: 'number', min: '0.05', step: '0.01', value: (Math.round(c.length * 100) / 100).toFixed(2) }) as HTMLInputElement;
  const tcText = h('span', { class: 'mono muted' }, c.tc(c.length));
  const check = (label: string, on: boolean, show = true, tip?: string) => {
    const box = h('input', { type: 'checkbox', checked: on }) as HTMLInputElement;
    return { box, el: show ? h('label', { class: 'sd-check', title: tip }, box, h('span', null, label)) : null };
  };
  const rev = check('Reverse', c.reversed), pitch = check('Keep voice pitch', c.keepPitch, c.hasSound), ripple = check('Ripple', lastRipple, true, 'The clips after it move along');
  const clampSpeed = (s: number) => Math.max(SPEED_MIN, Math.min(SPEED_MAX, s));
  // Each sets the other: the same stretch of the file, shown faster or slower.
  pct.addEventListener('input', () => {
    const s = clampSpeed(Number(pct.value) / 100);
    if (!Number.isFinite(s) || s <= 0) return;
    dur.value = (c.span / s).toFixed(2);
    tcText.textContent = c.tc(c.span / s);
  });
  dur.addEventListener('input', () => {
    const d = Number(dur.value);
    if (!Number.isFinite(d) || d <= 0) return;
    pct.value = String(Math.round(clampSpeed(c.span / d) * 1000) / 10);
    tcText.textContent = c.tc(d);
  });
  openModal('Speed / Duration', h('div', { class: 'sd' },
    h('label', { class: 'sd-row' }, h('span', null, 'Speed'), pct, h('span', null, '%')),
    h('label', { class: 'sd-row' }, h('span', null, 'Duration'), dur, h('span', null, 's'), tcText),
    rev.el, pitch.el, ripple.el), (close) => [
    h('button', { class: 'btn', onClick: close }, 'Cancel'),
    h('button', { class: 'btn accent', onClick: () => {
      const s = clampSpeed(Number(pct.value) / 100);
      if (!Number.isFinite(s)) return;
      lastRipple = ripple.box.checked;
      close();
      c.apply({ speed: s, reverse: rev.box.checked, keepPitch: pitch.box.checked, ripple: ripple.box.checked });
    } }, 'OK'),
  ]);
}
