// The DeNoise window: the graph — noise print (red), the
// sound at the playhead before (blue) and after (green), and the reduction curve to drag (yellow) — Noise reduction,
// Reduce by (down to Full: the captured noise to zero), Output noise only, and a player that plays the selection from
// anywhere with every change heard at once; Bypass plays it as it was. Apply cleans the whole selection (Undo).
import { CURVE_HZ, type NoisePrint } from '../../../core/audio/denoise.js';
import { openModal } from '../../components/modal.js';
import { h } from '../../lib/dom.js';
import { icon } from '../../icons/icons.js';
import { syncRange } from '../../lib/range-fill.js';
import { DenoiseGraph } from './denoise-graph.js';
import { DenoisePlayer, type Settings } from './denoise-player.js';

type Piece = { channels: Float32Array[]; sampleRate: number; first: number };

export interface DenoiseCtx {
  print: NoisePrint;
  /** The sound between screen times a … b, as heard now (at most 60 s a time). */
  read(a: number, b: number): Promise<Piece | null>;
  /** What DeNoise cleans (screen time). */
  range: [number, number];
  /** Clock text for screen seconds. */
  clock(t: number): string;
  apply(s: { amount: number; reduceDb: number | null; curve: number[] }): void;
}

/** The last settings applied, kept while the app is open. */
let last = { amount: 0.8, reduceDb: 40 as number | null, curve: CURVE_HZ.map(() => 1) };
/** Reduce by: 0 … 60 dB, and one more step for Full. */
const FULL = 61;

export function openDenoiseDialog(c: DenoiseCtx): void {
  let curve = [...last.curve];
  const amount = h('input', { type: 'range', min: '0', max: '100', step: '1', value: String(Math.round(last.amount * 100)), 'aria-label': 'Noise reduction' }) as HTMLInputElement;
  const reduce = h('input', { type: 'range', min: '0', max: String(FULL), step: '1', value: String(last.reduceDb === null ? FULL : last.reduceDb), 'aria-label': 'Reduce by' }) as HTMLInputElement;
  const amountText = h('span', { class: 'mono dn-val' }), reduceText = h('span', { class: 'mono dn-val' });
  const noiseOnly = h('input', { type: 'checkbox' }) as HTMLInputElement;
  const bypass = h('button', { class: 'btn', 'aria-pressed': 'false', title: 'Hear the sound as it was (press again for the cleaned sound)' }, 'Bypass') as HTMLButtonElement;
  const play = h('button', { class: 'btn accent dn-play' }) as HTMLButtonElement;
  const seek = h('input', { type: 'range', min: '0', max: '1000', step: '1', value: '0', 'aria-label': 'Position' }) as HTMLInputElement;
  const timeText = h('span', { class: 'mono dn-time' });
  for (const r of [amount, reduce, seek]) syncRange(r);

  const reduceDb = () => (Number(reduce.value) >= FULL ? null : Number(reduce.value));
  const settings = (): Settings => ({ print: c.print, amount: Number(amount.value) / 100, reduceDb: reduceDb(), curve: [...curve], noiseOnly: noiseOnly.checked });
  const player = new DenoisePlayer(c.read, c.range, settings, () => bypass.getAttribute('aria-pressed') === 'true', () => renderPlay());
  const graph = new DenoiseGraph((next, done) => { curve = next; draw(); if (done) player.changed(); });
  const len = Math.max(0.01, c.range[1] - c.range[0]);

  const draw = () => {
    const s = player.spectra();
    graph.draw({ noise: c.print, orig: s.orig, out: bypass.getAttribute('aria-pressed') === 'true' ? null : s.out, curve });
  };
  const texts = () => {
    amountText.textContent = `${amount.value} %`;
    reduceText.textContent = reduceDb() === null ? 'Full — noise to zero' : `${reduce.value} dB`;
  };
  const renderPlay = () => play.replaceChildren(icon(player.playing ? 'pause' : 'play', 14), player.playing ? 'Pause' : 'Play');
  const tick = () => {
    const t = player.now();
    if (document.activeElement !== seek) seek.value = String(Math.round(((t - c.range[0]) / len) * 1000));
    timeText.textContent = `${c.clock(t)} / ${c.clock(c.range[1])}`;
    syncRange(seek);
    draw();
  };

  amount.addEventListener('input', texts); reduce.addEventListener('input', texts);
  for (const el of [amount, reduce]) el.addEventListener('change', () => player.changed());
  noiseOnly.addEventListener('change', () => player.changed());
  bypass.onclick = () => { bypass.setAttribute('aria-pressed', String(bypass.getAttribute('aria-pressed') !== 'true')); player.changed(); };
  play.onclick = async () => { if (player.playing) player.pause(); else await player.play(); renderPlay(); };
  seek.addEventListener('input', () => player.seek(c.range[0] + (Number(seek.value) / 1000) * len));
  texts(); renderPlay();

  const reset = h('button', { class: 'link-btn', onClick: () => { curve = CURVE_HZ.map(() => 1); draw(); player.changed(); } }, 'Reset curve');
  const m = openModal('DeNoise', h('div', { class: 'dn-dialog' },
    h('div', { class: 'dn-sub muted' }, `Noise print: ${(c.print.seconds ?? 0).toFixed(1)} s · ${c.clock(c.range[0])} – ${c.clock(c.range[1])}`),
    graph.canvas,
    h('div', { class: 'dn-legend' },
      h('span', { class: 'dn-key noise' }, 'Noise print'), h('span', { class: 'dn-key orig' }, 'Original'), h('span', { class: 'dn-key out' }, 'Result'),
      h('span', { class: 'dn-key curve', title: 'Drag its points' }, 'Reduction curve'), reset),
    h('label', { class: 'dn-row' }, h('span', null, 'Noise reduction'), amount, amountText),
    h('label', { class: 'dn-row' }, h('span', null, 'Reduce by'), reduce, reduceText),
    h('label', { class: 'dn-check', title: 'Hear what is taken out' }, noiseOnly, h('span', null, 'Output noise only')),
    h('div', { class: 'dn-transport' }, play, bypass, seek, timeText)), (close) => [
    h('span', { class: 'spacer' }),
    h('button', { class: 'btn', onClick: close }, 'Close'),
    h('button', {
      class: 'btn accent', onClick: () => {
        last = { amount: Number(amount.value) / 100, reduceDb: reduceDb(), curve: [...curve] };
        close();
        c.apply(last);
      },
    }, 'Apply'),
  ]);
  play.focus();
  const raf = { id: 0 };
  const loop = () => { tick(); raf.id = requestAnimationFrame(loop); };
  raf.id = requestAnimationFrame(loop);
  // Stops the preview when the window closes, however it is closed.
  const watch = new MutationObserver(() => { if (!document.body.contains(m.body)) { watch.disconnect(); cancelAnimationFrame(raf.id); player.close(); } });
  watch.observe(document.body, { childList: true });
}
