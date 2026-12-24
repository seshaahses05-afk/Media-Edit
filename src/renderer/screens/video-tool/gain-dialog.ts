// Audio gain on the Video edit timeline: Set gain to __ dB,
// Adjust gain by __ dB, or Normalize peak to __ dB, for a sound clip (its volume: 100 % = 0 dB, at most +6 dB). And
// Track volume… for a whole sound track, from its name's right-click.
import { api } from '../../api.js';
import { openModal, toast } from '../../components/modal.js';
import { h } from '../../lib/dom.js';

export const dbOf = (volume: number) => (volume > 0 ? 20 * Math.log10(volume / 100) : -Infinity);
const volumeOf = (db: number) => 100 * 10 ** (db / 20);
/** The clip volume's limits (%): silence to +6 dB. */
const MAX_VOLUME = 200;

/** The loudest sample of `path` between file seconds a and b, in dB below full scale (null: unreadable). */
export async function peakDb(path: string, a: number, b: number): Promise<number | null> {
  let peak = 0, read = false;
  for (let t = a; t < b - 1e-3; t += 60) {
    const r = await api.audioPcm(path, t, Math.min(60, b - t), 1).catch(() => null);
    if (!r) break;
    read = true;
    for (let i = 0; i < r.data.length; i++) { const v = Math.abs(r.data[i]); if (v > peak) peak = v; }
  }
  return read ? 20 * Math.log10(Math.max(1, peak) / 32768) : null;
}

export interface GainCtx {
  /** The clip's volume now (%), and its loudest point at 100 % (dB). */
  volume: number;
  peak(): Promise<number | null>;
  apply(volume: number): void;
}

export function openGainDialog(c: GainCtx): void {
  const now = dbOf(c.volume);
  const num = (v: number) => h('input', { class: 'input sm dark mono gd-num', type: 'number', step: '0.1', value: String(Math.round(v * 10) / 10) }) as HTMLInputElement;
  const set = num(Number.isFinite(now) ? now : -60), by = num(0), norm = num(-1);
  let mode: 'set' | 'by' | 'norm' = 'set';
  const peakText = h('span', { class: 'muted' }, 'Peak: reading…');
  const radio = (id: typeof mode, label: string, input: HTMLInputElement) => h('label', { class: 'gd-row' },
    h('input', { type: 'radio', name: 'gd-mode', checked: id === mode, onChange: () => { mode = id; } }), h('span', null, label), input, h('span', null, 'dB'));
  for (const [id, el] of [['set', set], ['by', by], ['norm', norm]] as const) el.addEventListener('focus', () => { mode = id; (el.parentElement?.querySelector('input[type=radio]') as HTMLInputElement).checked = true; });
  let peak: number | null = null;
  void c.peak().then((p) => { peak = p; peakText.textContent = p === null ? 'Peak: could not be read' : `Peak now: ${(p + now).toFixed(1)} dB`; });
  const m = openModal('Audio gain', h('div', { class: 'gd' },
    radio('set', 'Set gain to', set), radio('by', 'Adjust gain by', by), radio('norm', 'Normalize peak to', norm), peakText), (close) => [
    h('button', { class: 'btn', onClick: close }, 'Cancel'),
    h('button', { class: 'btn accent', onClick: () => {
      const v = (el: HTMLInputElement) => Number(el.value);
      let db: number;
      if (mode === 'set') db = v(set);
      else if (mode === 'by') db = (Number.isFinite(now) ? now : -60) + v(by);
      else { if (peak === null) { toast('The peak is not read yet.', 1800); return; } db = v(norm) - peak; }
      if (!Number.isFinite(db)) return;
      const want = volumeOf(db), vol = Math.max(0, Math.min(MAX_VOLUME, want));
      if (want > MAX_VOLUME + 0.5) toast('A clip can be at most +6 dB.', 2200);
      close();
      c.apply(Math.round(vol * 10) / 10);
    } }, 'OK'),
  ]);
  void m;
}

/** Track volume…: the track's volume (0–200 %, also in dB); OK applies it (one Undo step). */
export function openTrackVolumeDialog(name: string, volume: number, apply: (v: number) => void): void {
  const fmt = (v: number) => `${v}% · ${v > 0 ? `${dbOf(v) >= 0 ? '+' : ''}${dbOf(v).toFixed(1)} dB` : 'silent'}`;
  const text = h('span', { class: 'mono' }, fmt(volume));
  const input = h('input', {
    type: 'range', min: '0', max: '200', step: '5', value: String(volume), 'aria-label': `${name} volume`,
    onInput: (e: Event) => { text.textContent = fmt(Number((e.target as HTMLInputElement).value)); },
  }) as HTMLInputElement;
  openModal(`${name} volume`, h('div', { class: 'gd' }, h('label', { class: 'gd-row' }, input, text)), (close) => [
    h('button', { class: 'btn', onClick: () => { input.value = '100'; text.textContent = fmt(100); } }, 'Reset'),
    h('button', { class: 'btn', onClick: close }, 'Cancel'),
    h('button', { class: 'btn accent', onClick: () => { close(); apply(Number(input.value)); } }, 'OK'),
  ]);
}
