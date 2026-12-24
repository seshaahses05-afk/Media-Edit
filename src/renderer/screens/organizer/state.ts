// Organizer state, and the pure filter / search / sort rules for the gallery.
import type { FileEntry } from '../../../shared/types.js';
import { library, type LabelId } from '../../lib/library.js';
import { cachedInfo } from '../../lib/media-info.js';
import { cullFor, cullOf } from '../../lib/cull-state.js';
import { hasIssue } from '../../../core/cull/issues.js';
import type { CullIssueKind } from '../../../shared/types.js';

export type ViewMode = 'grid' | 'thumb' | 'details' | 'list';
export type TypeTab = 'all' | 'video' | 'image' | 'audio' | 'other';
export type SortKey = 'name' | 'shoot' | 'modified' | 'created' | 'duration' | 'size' | 'rating' | 'label';
export type SortDir = 'asc' | 'desc';

export type Source =
  | { kind: 'folder'; path: string }
  | { kind: 'favourites' }
  | { kind: 'notes' }
  | { kind: 'label'; id: LabelId }
  | { kind: 'tag'; tag: string };

export interface Filters {
  fav: boolean;
  minStars: number;
  label: LabelId | null;
  notes: 'any' | 'has' | 'none';
  orientation: 'any' | 'landscape' | 'portrait' | 'square';
  /** Culling: kept, rejected, or not marked yet. Videos only. */
  cull: 'any' | 'keep' | 'reject' | 'none';
  /** Culling: only videos with any of these problems; rejected ones hidden from view (never deleted). */
  issues: CullIssueKind[];
  hideRejected: boolean;
}

export const NO_FILTERS: Filters = {
  fav: false, minStars: 0, label: null, notes: 'any', orientation: 'any', cull: 'any', issues: [], hideRejected: false,
};

/** Sort options with the order each one starts in. */
export const SORTS: Array<[SortKey, string, SortDir]> = [
  ['name', 'Name', 'asc'],
  ['shoot', 'Shoot date', 'desc'],
  ['modified', 'Date modified', 'desc'],
  ['created', 'Date created', 'desc'],
  ['duration', 'Duration', 'desc'],
  ['size', 'File size', 'desc'],
  ['rating', 'Rating', 'desc'],
  ['label', 'Label', 'asc'],
];

export function sortLabel(key: SortKey, dir: SortDir): string {
  return `${SORTS.find((x) => x[0] === key)?.[1] ?? 'Name'} ${dir === 'asc' ? '↑' : '↓'}`;
}

export const VIEWS: Array<[ViewMode, string, 'grid' | 'thumbs' | 'details' | 'list']> = [
  ['grid', 'Grid lock', 'grid'],
  ['thumb', 'Thumbnails', 'thumbs'],
  ['details', 'Details', 'details'],
  ['list', 'List', 'list'],
];

export function sameSource(a: Source, b: Source): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'folder' && b.kind === 'folder') return samePath(a.path, b.path);
  if (a.kind === 'label' && b.kind === 'label') return a.id === b.id;
  if (a.kind === 'tag' && b.kind === 'tag') return a.tag === b.tag;
  return true;
}

export function anyFilter(f: Filters): boolean {
  return f.fav || f.minStars > 0 || f.label !== null || f.notes !== 'any' || f.orientation !== 'any' ||
    f.cull !== 'any' || f.issues.length > 0 || f.hideRejected;
}

function orientationOf(path: string): 'landscape' | 'portrait' | 'square' | null {
  const i = cachedInfo(path);
  if (!i?.width || !i.height) return null;
  const rotated = i.rotation === 90 || i.rotation === 270;
  const w = rotated ? i.height : i.width, hh = rotated ? i.width : i.height;
  if (Math.abs(w - hh) / Math.max(w, hh) < 0.05) return 'square';
  return w > hh ? 'landscape' : 'portrait';
}

/** One search box for file name + notes text + tags. */
function matchesSearch(f: FileEntry, q: string): boolean {
  if (!q) return true;
  if (f.name.toLowerCase().includes(q)) return true;
  const m = library.get(f.path);
  return m.tags.some((t) => t.toLowerCase().includes(q)) || m.notes.some((n) => n.text.toLowerCase().includes(q));
}

export function passesFilters(f: FileEntry, filters: Filters): boolean {
  const m = library.get(f.path);
  if (filters.fav && !m.fav) return false;
  if (m.stars < filters.minStars) return false;
  if (filters.label && m.label !== filters.label) return false;
  if (filters.notes === 'has' && m.notes.length === 0) return false;
  if (filters.notes === 'none' && m.notes.length > 0) return false;
  if (filters.orientation !== 'any' && orientationOf(f.path) !== filters.orientation) return false;
  if (filters.cull !== 'any') {
    if (f.kind !== 'video') return false;
    const c = cullOf(f.path);
    if (filters.cull === 'keep' ? c !== 'keep' : filters.cull === 'reject' ? c !== 'reject' : c !== null) return false;
  }
  // Culling: the problems ticked in Filters, and Hide rejected (only hidden from view).
  if (filters.issues.length && (f.kind !== 'video' || !hasIssue(cullFor(f.path), filters.issues))) return false;
  if (filters.hideRejected && f.kind === 'video' && cullOf(f.path) === 'reject') return false;
  return true;
}

const LABEL_ORDER: Record<string, number> = { red: 0, yellow: 1, green: 2, blue: 3, purple: 4 };

/** When a file was shot: the camera's recording time if known, else when the file was created. */
function shootTime(f: FileEntry): number {
  return cachedInfo(f.path)?.creationTime ?? f.created;
}

export function sortFiles(files: FileEntry[], key: SortKey, dir: SortDir = 'asc'): FileEntry[] {
  const byName = (a: FileEntry, b: FileEntry) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  // Each comparison is written smallest-first; "desc" flips it. Unknown values always go last.
  const value: Record<Exclude<SortKey, 'name' | 'label'>, (f: FileEntry) => number | undefined> = {
    shoot: shootTime,
    modified: (f) => f.modified,
    created: (f) => f.created,
    duration: (f) => cachedInfo(f.path)?.durationSec,
    size: (f) => f.size,
    rating: (f) => library.get(f.path).stars,
  };
  const flip = dir === 'desc' ? -1 : 1;
  const cmp = (a: FileEntry, b: FileEntry): number => {
    if (key === 'name') return flip * byName(a, b);
    if (key === 'label') return flip * ((LABEL_ORDER[library.get(a.path).label ?? ''] ?? 9) - (LABEL_ORDER[library.get(b.path).label ?? ''] ?? 9));
    const va = value[key](a), vb = value[key](b);
    if (va === undefined || vb === undefined) return va === vb ? 0 : va === undefined ? 1 : -1;
    return flip * (va - vb);
  };
  return [...files].sort((a, b) => cmp(a, b) || byName(a, b));
}

/** "Media only": videos and sounds; no folders, photos or other files. */
export const isMediaOnlyKind = (kind: FileEntry['kind']) => kind === 'video' || kind === 'audio';

/**
 * What the gallery shows: folders first (as in Explorer), then files.
 * Folders show on the All tab when no rating/label/notes filter is on and Media only is off; search matches their
 * names. With Media only on, the All tab shows videos and sounds only; a chosen Type shows that type.
 */
export function visibleFiles(items: FileEntry[], search: string, tab: TypeTab, filters: Filters, sort: SortKey, dir: SortDir = 'asc', mediaOnly = false): FileEntry[] {
  const q = search.trim().toLowerCase();
  const showFolders = tab === 'all' && !anyFilter(filters) && !mediaOnly;
  const folders = items.filter((f) => f.kind === 'folder' && showFolders && (!q || f.name.toLowerCase().includes(q)));
  const kindOk = (f: FileEntry) => (tab !== 'all' ? f.kind === tab : !mediaOnly || isMediaOnlyKind(f.kind));
  const files = items.filter((f) => f.kind !== 'folder' && kindOk(f) && matchesSearch(f, q) && passesFilters(f, filters));
  return [...sortFiles(folders, sort === 'modified' ? 'modified' : 'name', sort === 'modified' ? dir : 'asc'), ...sortFiles(files, sort, dir)];
}

/** Splits a path into breadcrumb parts: E:\Shoot\Day 1 → E:, Shoot, Day 1. */
export function pathParts(path: string): Array<{ name: string; path: string }> {
  const win = path.includes('\\') || /^[A-Za-z]:/.test(path);
  const sep = win ? '\\' : '/';
  const parts: Array<{ name: string; path: string }> = [];
  if (win) {
    const segs = path.split('\\').filter(Boolean);
    let acc = '';
    segs.forEach((s, i) => {
      acc = i === 0 ? s + '\\' : (acc.endsWith('\\') ? acc : acc + '\\') + s;
      parts.push({ name: s, path: acc });
    });
  } else {
    parts.push({ name: 'Computer', path: '/' });
    let acc = '';
    for (const s of path.split(sep).filter(Boolean)) {
      acc += '/' + s;
      parts.push({ name: s, path: acc });
    }
  }
  return parts;
}

export function parentPath(path: string): string | null {
  const parts = pathParts(path);
  return parts.length > 1 ? parts[parts.length - 2].path : null;
}

export function samePath(a: string, b: string): boolean {
  return a.replace(/[\\/]+$/, '').toLowerCase() === b.replace(/[\\/]+$/, '').toLowerCase();
}

