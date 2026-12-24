// The Remove silence window, shared by Advanced, Reel and Split screen: one
// Gentle–Strong slider, how many silent stretches it finds and how long they are together, a bar showing where they
// are, then Cancel / Remove silence.
import type { Span } from '../../core/audio/silence.js';
import { h } from '../lib/dom.js';
import { plural } from '../lib/format.js';
import { syncRange } from '../lib/range-fill.js';
import { openModal } from './modal.js';

export interface SilenceSource {
  /** Length of the clock the stretches are on (s). */
  total: number;
  /** The stretches that would be cut at this strength (0 Gentle … 1 Strong), on that clock. */
  find(strength: number): Span[];
}

/** The slider's last place, kept while the app is open. */
let lastStrength = 0.5;

const length = (s: number) => {
  const m = Math.floor(s / 60), r = s - m * 60;
  return m ? `${m}:${String(Math.round(r)).padStart(2, '0')} min` : `${r.toFixed(1)} s`;
};

/** Opens the window; `apply` gets the strength chosen when Remove silence is pressed. */
export function openSilenceDialog(src: SilenceSource, apply: (strength: number) => void): void {
  const slider = h('input', { type: 'range', min: '0', max: '100', step: '1', value: String(Math.round(lastStrength * 100)), 'aria-label': 'Strength' }) as HTMLInputElement;
  const count = h('p', { class: 'sil-count', role: 'status' });
  const bar = h('div', { class: 'sil-bar' });
  const ok = h('button', { class: 'btn accent' }, 'Remove silence') as HTMLButtonElement;
  let frame = 0;
  const show = () => {
    frame = 0;
    const spans = src.find(Number(slider.value) / 100), sec = spans.reduce((s, x) => s + x.end - x.start, 0);
    count.textContent = spans.length ? `${plural(spans.length, 'silent stretch', 'silent stretches')} · ${length(sec)}` : 'No silence found';
    ok.disabled = !spans.length;
    bar.replaceChildren(...spans.map((x) => h('span', { style: {
      left: `${(x.start / Math.max(1e-6, src.total)) * 100}%`, width: `${Math.max(0.3, ((x.end - x.start) / Math.max(1e-6, src.total)) * 100)}%`,
    } })));
  };
  slider.addEventListener('input', () => { if (!frame) frame = requestAnimationFrame(show); });
  syncRange(slider);
  const m = openModal('Remove silence', h('div', { class: 'sil-dialog' },
    h('div', { class: 'sil-slider' }, h('span', null, 'Gentle'), slider, h('span', null, 'Strong')),
    count, bar), (close) => [h('button', { class: 'btn', onClick: close }, 'Cancel'), ok]);
  ok.onclick = () => {
    lastStrength = Number(slider.value) / 100;
    m.close();
    apply(lastStrength);
  };
  show();
}
