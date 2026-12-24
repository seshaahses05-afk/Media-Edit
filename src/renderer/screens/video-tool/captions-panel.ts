// Auto captions in Reframe and Cut: a Captions section in their panel — Auto
// captions, one style for all the captions, and the list of captions with their time and words (click a time to go
// there, change a word in place, × takes one out). Reframe's are the video's reel captions (the same as Reel's);
// Cut's are the part at the playhead's own.
import { editCaption } from '../../../core/reel/caption-edit.js';
import { editWords, joinNext, regroup, splitAt, wordCount } from '../../../core/reel/thunglish.js';
import { showContextMenu } from '../../components/context-menu.js';
import type { ReelState } from '../../../core/reel/part-edit.js';
import { TEXT_PRESETS } from '../../../core/reel/text-styles.js';
import { h } from '../../lib/dom.js';
import { icon } from '../../icons/icons.js';
import { applyPreset } from './reel-text.js';

export interface CaptionsHost {
  /** The captions' reel, or null (Cut with no part at the playhead). */
  reel(): ReelState | null;
  setReel(r: ReelState): void;
  /** Auto captions: Reframe the video, Cut every ticked part. */
  make(): void;
  makeLabel: string;
  /** Thunglish caption: Tamil + English captions, word by word. */
  makeThunglish?(): void;
  /** What the list is (Cut: "Part 2"); empty for Reframe. */
  whose: string;
  /** Go to reel time `t` of this reel. */
  seek(t: number): void;
  tc(t: number): string;
}

export function captionsSection(c: CaptionsHost): HTMLElement {
  const reel = c.reel(), caps = (reel?.texts ?? []).filter((t) => t.caption).sort((a, b) => a.start - b.start);
  const set = (texts: ReelState['texts']) => { if (reel) c.setReel({ ...reel, texts }); };
  const style = caps.length ? h('select', {
    class: 'select', 'aria-label': 'Caption style',
    onChange: (e: Event) => {
      const p = TEXT_PRESETS.find((x) => x.id === (e.target as HTMLSelectElement).value);
      if (p && reel) set(reel.texts.map((t) => (t.caption ? { ...t, ...applyPreset(p) } : t)));
    },
  }, TEXT_PRESETS.map((p) => h('option', { value: p.id, selected: p.id === (caps[0].preset ?? 'subtitle') }, p.name))) : null;
  // Thunglish captions keep each word's time: they can be grouped again, joined and split.
  const thung = caps.some((t) => wordCount(t) > 0);
  const per = thung ? Math.max(1, Math.min(4, Math.round(caps.reduce((s, t) => s + Math.max(1, wordCount(t)), 0) / caps.length))) : 1;
  const words = thung ? h('select', {
    class: 'select', 'aria-label': 'Words at a time', title: 'Words in each caption (a pause or a sentence end always starts a new one)',
    onChange: (e: Event) => { if (reel) set(regroup(reel.texts, Number((e.target as HTMLSelectElement).value), 'Segoe UI')); },
  }, [1, 2, 3, 4].map((n) => h('option', { value: String(n), selected: n === per }, n === 1 ? '1 word at a time' : `${n} words at a time`))) : null;
  const splitMenu = (e: MouseEvent, id: number, text: string) => {
    const ws = text.split(' ');
    showContextMenu(e, ws.slice(1).map((_w, k) => ({ label: `${ws.slice(0, k + 1).join(' ')}  |  ${ws.slice(k + 1).join(' ')}`, run: () => { if (reel) set(splitAt(reel.texts, id, k + 1)); } })));
  };
  const rows = caps.map((t, i) => h('li', { class: 'vt-cap' + (wordCount(t) ? ' thg' : '') },
    h('button', { class: 'link-btn mono vt-cap-t', title: 'Go there', onClick: () => c.seek(t.start + 0.01) }, c.tc(t.start)),
    h('input', {
      class: 'input sm dark', value: t.text, 'aria-label': `Caption at ${c.tc(t.start)}`, maxLength: 200,
      onChange: (e: Event) => { if (reel) { const v = (e.target as HTMLInputElement).value; set(wordCount(t) ? editWords(reel.texts, t.id, v) : editCaption(reel.texts, t.id, { text: v })); } },
      onKeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); },
    }),
    wordCount(t) ? h('span', { class: 'thg-tools' },
      wordCount(caps[i + 1] ?? t) && caps[i + 1] ? h('button', { class: 'icon-btn sm flat', 'aria-label': `Join with the next caption`, title: 'Join with the next caption', onClick: () => { if (reel) set(joinNext(reel.texts, t.id)); } }, icon('plus', 12)) : null,
      wordCount(t) > 1 ? h('button', { class: 'icon-btn sm flat', 'aria-label': `Split this caption`, title: 'Split this caption — choose where', onClick: (e: MouseEvent) => splitMenu(e, t.id, t.text) }, icon('split', 12)) : null) : null,
    h('button', { class: 'icon-btn sm flat', 'aria-label': `Delete caption at ${c.tc(t.start)}`, onClick: () => { if (reel) set(reel.texts.filter((x) => x.id !== t.id)); } }, icon('x', 12))));
  return h('section', { class: 'vt-sec' },
    h('div', { class: 'section-label' }, c.whose ? `Captions · ${c.whose}` : 'Captions'),
    h('div', { class: 'vt-cap-head' },
      h('button', { class: 'btn sm accent', onClick: () => c.make() }, icon('captions', 14), c.makeLabel),
      c.makeThunglish ? h('button', { class: 'btn sm', title: 'Tamil words in Tamil letters, English words in English letters', onClick: () => c.makeThunglish!() }, icon('captions', 14), 'Thunglish caption') : null,
      style, words),
    caps.length ? h('ol', { class: 'vt-caps' }, rows) : null);
}
