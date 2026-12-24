// Reel edit's Animation panel and the Text panel's Animation tab: In / Out, a
// tile for each animation (None first), and its length.
import { ANIM_DEFAULT, ANIM_DURS, ANIMS, type AnimKind, type PartAnim } from '../../../core/reel/anim.js';
import type { ReelPart } from '../../../core/reel/reel.js';
import type { ReelText } from '../../../core/reel/reel-items.js';
import { TEXT_ANIMS, type TextAnim, type TextAnimKind } from '../../../core/reel/text-anim.js';
import { h } from '../../lib/dom.js';
import { animTile, textAnimTile } from './anim-draw.js';

export type AnimSide = 'in' | 'out';

type Anim<K> = { kind: K; dur: number };

export interface AnimActions<K> {
  side(s: AnimSide): void;
  set(a: Anim<K> | null): void;
}

/** In / Out, the tiles and the length: the same for parts and texts. */
function animBody<K extends string>(cur: Anim<K> | undefined, side: AnimSide, enabled: boolean, list: Array<[K, string]>,
  tile: (k: K) => HTMLCanvasElement, a: AnimActions<K>): HTMLElement[] {
  const dur = cur?.dur ?? ANIM_DEFAULT;
  const button = (k: K | null, label: string) => h('button', {
    class: 'rp-trans-tile', 'aria-pressed': String(k ? cur?.kind === k : !cur), disabled: !enabled, title: label,
    onClick: () => a.set(k ? { kind: k, dur } : null),
  }, k ? tile(k) : h('span', { class: 'rp-trans-none' }, '∅'), h('span', null, label));
  return [
    h('div', { class: 'seg dark rp-side', role: 'group', 'aria-label': 'In or out' },
      (['in', 'out'] as const).map((s) => h('button', { 'aria-pressed': String(side === s), onClick: () => a.side(s) }, s === 'in' ? 'In' : 'Out'))),
    h('div', { class: 'rp-trans-grid', role: 'group', 'aria-label': side === 'in' ? 'Animation in' : 'Animation out' }, button(null, 'None'), list.map(([k, label]) => button(k, label))),
    h('div', { class: 'section-label' }, 'Length'),
    h('div', { class: 'rp-chips', role: 'group', 'aria-label': 'Length' },
      ANIM_DURS.map((d) => h('button', { class: 'rp-chip', 'aria-pressed': String(!!cur && Math.abs(cur.dur - d) < 1e-9), disabled: !cur, onClick: () => cur && a.set({ ...cur, dur: d }) }, `${d} s`))),
  ];
}

/** The Animation tool for a part: how it comes in or goes out; "Use for every part" copies the shown one. */
export function animSheet(part: ReelPart | null, side: AnimSide, a: AnimActions<AnimKind> & { setAll(): void }): HTMLElement {
  const cur: PartAnim | undefined = side === 'in' ? part?.animIn : part?.animOut;
  return h('div', { class: 'rp-sheet-col' },
    ...animBody(cur, side, !!part, ANIMS, (k) => animTile(k), a),
    h('button', { class: 'btn sm', disabled: !part, onClick: a.setAll }, 'Use for every part'));
}

/** The Text panel's Animation tab for the selected text. */
export function textAnimPanel(t: ReelText, side: AnimSide, a: AnimActions<TextAnimKind>): HTMLElement[] {
  const cur: TextAnim | undefined = side === 'in' ? t.animIn : t.animOut;
  return animBody(cur, side, true, TEXT_ANIMS, (k) => textAnimTile(k), a);
}
