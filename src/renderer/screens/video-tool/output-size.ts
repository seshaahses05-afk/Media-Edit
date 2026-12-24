// The Output size section (Reframe's and Cut's own): Original as filmed, Reel 9:16,
// Post 4:5, Square 1:1, Landscape 16:9 or Custom W × H. Reframe and Cut each keep their own choice; Custom's
// width and height are shared.
import { h, type Child } from '../../lib/dom.js';
import { RATIOS, type Prefs } from './vt-state.js';

export interface OutputSizeHost {
  prefs: Prefs;
  /** The chosen ratio id now. */
  current: string;
  pick(id: string): void;
  /** The video's own size (Original). */
  original: { w: number; h: number };
  section(title: string, ...children: Child[]): HTMLElement;
  /** Reframe: Portrait 9:16 and Landscape 16:9 first as two big buttons, the other shapes under them. */
  featured?: boolean;
}

export function outputSizeSection(o: OutputSizeHost): HTMLElement {
  const size = (field: 'customW' | 'customH', label: string) => h('input', {
    class: 'input sm dark mono', type: 'number', min: '16', max: '8192', step: '2', value: String(o.prefs[field]), 'aria-label': label,
    onChange: (e: Event) => { o.prefs[field] = Math.min(8192, Math.max(16, Math.round(Number((e.target as HTMLInputElement).value) || 1080))); o.pick('custom'); },
  });
  const sub = (r: (typeof RATIOS)[number]) => (r.id === 'custom' ? 'W × H' : r.id === 'original' ? `${o.original.w}×${o.original.h}\nas filmed` : `${r.w}×${r.h}`);
  const tile = (r: (typeof RATIOS)[number]) => h('button', { 'aria-pressed': String(o.current === r.id), onClick: () => o.pick(r.id) },
    h('b', null, r.label), h('span', { class: 'mono muted', style: { whiteSpace: 'pre-line' } }, sub(r)));
  if (o.featured) {
    const big = (id: string, name: string, use: string, w: number, hh: number) => h('button', { class: 'vt-shape-big', 'aria-pressed': String(o.current === id), onClick: () => o.pick(id) },
      h('span', { class: 'vt-shape-icon', style: { width: `${w}px`, height: `${hh}px` }, 'aria-hidden': 'true' }),
      h('b', null, name), h('span', { class: 'muted' }, use));
    return o.section('Shape',
      h('div', { class: 'vt-shape-bigs' },
        big('9:16', 'Portrait 9:16', 'Reels, Shorts · 1080×1920', 18, 32),
        big('16:9', 'Landscape 16:9', 'YouTube · 1920×1080', 32, 18)),
      h('div', { class: 'vt-pp-label' }, 'More shapes'),
      h('div', { class: 'vt-ratios' }, RATIOS.filter((r) => r.id !== '9:16' && r.id !== '16:9').map(tile)),
      o.current === 'custom' ? h('div', { class: 'vt-custom' }, size('customW', 'Width'), '×', size('customH', 'Height')) : null);
  }
  return o.section('Output size',
    h('div', { class: 'vt-ratios' }, RATIOS.map(tile)),
    o.current === 'custom' ? h('div', { class: 'vt-custom' }, size('customW', 'Width'), '×', size('customH', 'Height')) : null);
}
