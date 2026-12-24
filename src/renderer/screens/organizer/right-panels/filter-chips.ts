// The active filter chips (compact layout §6.2), for the Organizer's chips row: each chip's text and what its ✕ does.
import { labelOf } from '../../../lib/library.js';
import { issueName } from '../../../../core/cull/issues.js';
import type { Filters, TypeTab } from '../state.js';

export interface ChipContext {
  filters: Filters;
  tab: TypeTab;
  /** Include subfolders, when it applies where the chips are shown. */
  includeSub: boolean;
  setFilters(patch: Partial<Filters>): void;
  setTab(t: TypeTab): void;
  setIncludeSub(on: boolean): void;
}

export function filterChips(c: ChipContext): Array<[string, () => void]> {
  const f = c.filters, set = c.setFilters;
  const chips: Array<[string, () => void]> = [];
  if (c.tab !== 'all') chips.push([`Type: ${c.tab}`, () => c.setTab('all')]);
  if (f.cull !== 'any') chips.push([f.cull === 'keep' ? 'Kept' : f.cull === 'reject' ? 'Rejected' : 'Not marked', () => set({ cull: 'any' })]);
  for (const k of f.issues) chips.push([issueName(k), () => set({ issues: f.issues.filter((x) => x !== k) })]);
  if (f.hideRejected) chips.push(['Rejected hidden', () => set({ hideRejected: false })]);
  if (f.minStars) chips.push([`${f.minStars}★ and up`, () => set({ minStars: 0 })]);
  if (f.fav) chips.push(['Favourites', () => set({ fav: false })]);
  if (f.orientation !== 'any') chips.push([f.orientation[0].toUpperCase() + f.orientation.slice(1), () => set({ orientation: 'any' })]);
  if (f.notes !== 'any') chips.push([f.notes === 'has' ? 'Has notes' : 'No notes', () => set({ notes: 'any' })]);
  if (f.label) chips.push([`Label: ${labelOf(f.label)?.name}`, () => set({ label: null })]);
  if (c.includeSub) chips.push(['Incl. subfolders', () => c.setIncludeSub(false)]);
  return chips;
}
