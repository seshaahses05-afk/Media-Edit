// Which panels are open and pinned, plus view, tile size and sort — remembered between launches
// (compact layout brief §8) in the app's settings file.
import { api } from '../../../api.js';
import type { SortDir, SortKey, ViewMode } from '../state.js';

export type LeftPanel = 'folders' | 'library';
export type RightPanel = 'meta' | 'dash' | 'filters' | 'sort' | 'notes';
export type ToolScreen = 'video' | 'audio' | 'export';

export interface LayoutState {
  left: LeftPanel | null;
  leftPin: boolean;
  right: RightPanel | null;
  rightPin: boolean;
  view: ViewMode;
  size: number;
  sort: SortKey;
  sortDir: SortDir;
  /** Media only: videos and sounds only; off shows every file and folder. */
  mediaOnly: boolean;
}

export const DEFAULT_LAYOUT: LayoutState = {
  left: null, leftPin: false, right: 'meta', rightPin: true, view: 'grid', size: 3, sort: 'name', sortDir: 'asc', mediaOnly: true,
};

const LEFTS: LeftPanel[] = ['folders', 'library'];
const RIGHTS: RightPanel[] = ['meta', 'dash', 'filters', 'sort', 'notes'];
const VIEWS: ViewMode[] = ['grid', 'thumb', 'details', 'list'];
const SORT_KEYS: SortKey[] = ['name', 'shoot', 'modified', 'created', 'duration', 'size', 'rating', 'label'];

/** Reads the remembered layout, ignoring anything unknown (e.g. from an older version). */
export async function loadLayout(): Promise<LayoutState> {
  const raw = await api.uiGet().catch(() => ({} as Record<string, unknown>));
  const pick = <T>(v: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(v as T) ? (v as T) : fallback);
  /** A panel name, or null when it was saved as closed. */
  const panel = <T>(v: unknown, allowed: readonly T[], fallback: T | null): T | null =>
    (v === null ? null : allowed.includes(v as T) ? (v as T) : fallback);
  const d = DEFAULT_LAYOUT;
  return {
    left: panel(raw.left, LEFTS, d.left),
    leftPin: typeof raw.leftPin === 'boolean' ? raw.leftPin : d.leftPin,
    right: panel(raw.right, RIGHTS, d.right),
    rightPin: typeof raw.rightPin === 'boolean' ? raw.rightPin : d.rightPin,
    view: pick(raw.view, VIEWS, d.view),
    size: typeof raw.size === 'number' && raw.size >= 1 && raw.size <= 5 ? Math.round(raw.size) : d.size,
    sort: pick(raw.sort, SORT_KEYS, d.sort),
    sortDir: raw.sortDir === 'desc' ? 'desc' : raw.sortDir === 'asc' ? 'asc' : d.sortDir,
    mediaOnly: typeof raw.mediaOnly === 'boolean' ? raw.mediaOnly : d.mediaOnly,
  };
}

let timer = 0;
/** Saves shortly after the last change (several clicks in a row are written once). */
export function saveLayout(s: LayoutState): void {
  clearTimeout(timer);
  timer = window.setTimeout(() => { void api.uiSet({ ...s }); }, 400);
}
