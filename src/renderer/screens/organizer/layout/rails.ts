// The two icon rails (compact layout brief §4 and §7). Every button has a tooltip, an
// aria-label and aria-pressed; icons are our own drawings.
import { h } from '../../../lib/dom.js';
import { icon, type IconName } from '../../../icons/icons.js';
import type { LeftPanel, RightPanel, ToolScreen } from './panel-state.js';

export interface LeftRailItem {
  id: LeftPanel | 'multicam' | 'edit' | ToolScreen;
  label: string;
  glyph: IconName;
  tip: string;
  keys?: string;
}

// Folders first; it also opens from the small folder button in the address bar (28 Oct 2026).
export const LEFT_ITEMS: Array<LeftRailItem | 'divider'> = [
  { id: 'folders', label: 'Folders', glyph: 'folder', tip: 'Folders — drives and folders', keys: 'Ctrl+Shift+F' },
  'divider',
  // Straight into Advanced, the exact editor.
  { id: 'edit', label: 'Video edit', glyph: 'scissors', tip: 'Video edit — the selected video, with its Cut, Parts and Reframe panels (or choose one)' },
  { id: 'multicam', label: 'Multicam', glyph: 'multicam', tip: 'Multicam View (selected clips become cameras)' },
  // One way in (named Reel in): the editor; its Advanced icon opens Cut and Reframe.
  { id: 'video', label: 'Reel', glyph: 'reel', tip: 'Reel — edit the selected video (or choose one)' },
  // Reframe is a panel inside Video edit now: no second way in here.
  { id: 'audio', label: 'Audio', glyph: 'audio', tip: 'Audio tool — frequency view (selected file, or choose one)' },
  // Under Audio.
  { id: 'library', label: 'Library', glyph: 'bookmark', tip: 'Favourites, labels, tags, collections', keys: 'Ctrl+Shift+L' },
  { id: 'export', label: 'Export', glyph: 'upload', tip: 'Export the selected clips · export queue' },
];

export interface RightRailItem { id: RightPanel; label: string; glyph: IconName; keys?: string }

export const RIGHT_ITEMS: RightRailItem[] = [
  { id: 'meta', label: 'Metadata', glyph: 'info', keys: 'Ctrl+I' },
  { id: 'dash', label: 'Metadata dashboard', glyph: 'chart', keys: 'Ctrl+Shift+D' },
  { id: 'filters', label: 'Filters', glyph: 'filter', keys: 'Ctrl+Shift+T' },
  { id: 'sort', label: 'Sort', glyph: 'sortArrows', keys: 'Ctrl+Shift+S' },
  { id: 'notes', label: 'Notes', glyph: 'noteLines', keys: 'Ctrl+Shift+N' },
];

export function leftRail(active: (id: LeftRailItem['id']) => boolean, pick: (id: LeftRailItem['id']) => void, openSettings: () => void,
  badge: (id: LeftRailItem['id']) => number = () => 0): HTMLElement {
  return h('nav', { class: 'rail left-rail', 'aria-label': 'Tools' },
    LEFT_ITEMS.map((it) => {
      if (it === 'divider') return h('span', { class: 'rail-div', 'aria-hidden': 'true' });
      const on = active(it.id);
      const tip = it.keys ? `${it.tip} (${it.keys})` : it.tip;
      return h('button', {
        class: 'rail-item', 'aria-pressed': String(on), 'aria-label': it.label, title: tip,
        onClick: () => pick(it.id),
      },
      icon(it.glyph, 20, { stroke: 1.7 }),
      h('span', { class: 'rail-label' }, it.label),
      badge(it.id) ? h('span', { class: 'rail-badge', 'aria-label': `${badge(it.id)} running or waiting` }, String(badge(it.id))) : null);
    }),
    h('span', { class: 'spacer' }),
    h('button', { class: 'rail-item', 'aria-label': 'Settings', title: 'Settings', onClick: openSettings },
      icon('sliders', 20, { stroke: 1.7 }), h('span', { class: 'rail-label' }, 'Settings')));
}

export function rightRail(active: RightPanel | null, pick: (id: RightPanel) => void): HTMLElement {
  return h('nav', { class: 'rail right-rail', 'aria-label': 'Panels' },
    RIGHT_ITEMS.map((it) => h('button', {
      class: 'rail-icon', 'aria-pressed': String(active === it.id), 'aria-label': it.label, title: it.keys ? `${it.label} (${it.keys})` : it.label,
      onClick: () => pick(it.id),
    }, icon(it.glyph, 19, { stroke: 1.7 }))));
}
