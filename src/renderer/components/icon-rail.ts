// A thin column of icons on the right edge, like the Organizer's right rail: each
// icon switches a mode or opens its panel beside it; the pressed one is marked. Used by the Video tool, Reel edit
// and the Audio tool. Icons are our own drawings.
import { h } from '../lib/dom.js';
import { icon, type IconName } from '../icons/icons.js';

/** `short`: a word shown under the icon (Video edit's panels are named, not only icons). */
export interface RailItem<T extends string> { id: T; label: string; glyph: IconName; keys?: string; short?: string }

export function iconRail<T extends string>(label: string, items: Array<RailItem<T> | 'divider'>, pressed: (id: T) => boolean, pick: (id: T) => void): HTMLElement {
  const named = items.some((it) => it !== 'divider' && !!it.short);
  return h('nav', { class: 'rail right-rail' + (named ? ' with-names' : ''), 'aria-label': label },
    items.map((it) => it === 'divider'
      ? h('span', { class: 'rail-div', 'aria-hidden': 'true' })
      : h('button', {
        class: 'rail-icon' + (it.short ? ' named' : ''), 'aria-pressed': String(pressed(it.id)), 'aria-label': it.label, title: it.keys ? `${it.label} (${it.keys})` : it.label,
        onClick: () => pick(it.id),
      }, icon(it.glyph, 19, { stroke: 1.7 }), it.short ? h('span', { class: 'rail-name' }, it.short) : null)));
}
