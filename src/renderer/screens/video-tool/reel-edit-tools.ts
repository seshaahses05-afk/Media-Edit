// The one editor's own tools: the exact In / Out of the selected part with −1f /
// +1f (in the Edit tool), and Export — Join into one video or Each part as its own file (name pattern), the format,
// Save to, and the Export button.
import { PHOTO_MAX, type ReelPart } from '../../../core/reel/reel.js';
import type { OutFormat } from '../../../shared/types.js';
import { h } from '../../lib/dom.js';
import { icon } from '../../icons/icons.js';
import { saveToRow } from '../../lib/save-folder.js';
import type { ReelCtx } from './reel-actions.js';
import { FORMATS } from './vt-state.js';

export interface ExportChoice { join: boolean; pattern: string; format: OutFormat; part: boolean }

/** In and Out of the selected part, each with −1f / +1f. */
export function inOutRow(c: ReelCtx, part: ReelPart | null): HTMLElement | null {
  if (!part) return null;
  const f = c.host.frame();
  const limit = part.src ? (part.image ? PHOTO_MAX : part.fileDur ?? part.end) : c.host.duration();
  const nudge = (edge: 'start' | 'end', frames: number) => {
    const s = c.st(), p = s.parts.find((x) => x.id === part.id);
    if (!p) return;
    const next = edge === 'start'
      ? { start: Math.min(Math.max(0, p.start + frames * f), p.end - f) }
      : { end: Math.max(Math.min(limit, p.end + frames * f), p.start + f) };
    c.set({ parts: s.parts.map((x) => (x.id === p.id ? { ...x, ...next } : x)) });
  };
  const box = (label: string, edge: 'start' | 'end', t: number) => h('div', { class: 'rp-io' },
    h('span', { class: 'muted' }, label), h('b', { class: 'mono' }, c.host.tc(t)),
    h('span', { class: 'rp-io-btns' },
      h('button', { class: 'btn sm', 'aria-label': `${label} one frame earlier`, onClick: () => nudge(edge, -1) }, '−1f'),
      h('button', { class: 'btn sm', 'aria-label': `${label} one frame later`, onClick: () => nudge(edge, 1) }, '+1f')));
  return h('div', { class: 'rp-io-row' }, box('In', 'start', part.start), box('Out', 'end', part.end));
}

/** Export: joined or each part, the format, Save to, and the button. */
export function exportSheet(c: ReelCtx, choice: ExportChoice, set: (change: Partial<ExportChoice>) => void): HTMLElement {
  const parts = c.st().parts.length;
  const each = !choice.part && !choice.join && parts > 1;
  const pick = <T extends string>(label: string, opts: Array<[T, string]>, cur: T, run: (v: T) => void, disabled = false) =>
    h('div', { class: 'rp-choice' }, h('div', { class: 'section-label' }, label),
      h('div', { class: 'fp-choice', role: 'group', 'aria-label': label, style: { gridTemplateColumns: `repeat(${Math.min(opts.length, 2)}, minmax(0, 1fr))` } },
        opts.map(([v, text]) => h('button', { 'aria-pressed': String(cur === v), disabled, onClick: () => run(v) }, text))));
  return h('div', { class: 'rp-frame' },
    choice.part ? null : pick('Parts', [['join', 'Join into one video'], ['each', 'Each part as its own file']] as Array<['join' | 'each', string]>,
      each ? 'each' : 'join', (v) => set({ join: v === 'join' }), parts < 2),
    each ? h('label', { class: 'rp-choice' }, h('span', { class: 'section-label' }, 'File names'),
      h('input', { class: 'input sm dark mono', value: choice.pattern, 'aria-label': 'File names',
        onChange: (e: Event) => set({ pattern: (e.target as HTMLInputElement).value.trim() || '{file}_{number}' }) })) : null,
    pick('Format', FORMATS, choice.format, (v) => set({ format: v })),
    saveToRow(),
    h('button', { class: 'btn accent rp-export', onClick: () => c.host.exportReel() }, icon('upload', 15), each ? `Export ${parts} files` : 'Export'));
}
