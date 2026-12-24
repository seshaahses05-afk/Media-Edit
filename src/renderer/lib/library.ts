// Notes, tags, labels, stars and favourites for each file.
// Kept in memory only, while the app is open — never saved to disk.
import type { FileEntry } from '../../shared/types.js';

export type LabelId = 'red' | 'yellow' | 'green' | 'blue' | 'purple';

export interface Label { id: LabelId; name: string; color: string }

/** Default label names; the names can be edited in Settings. */
export const LABELS: Label[] = [
  { id: 'red', name: 'Reject', color: '#E5534B' },
  { id: 'yellow', name: 'Review', color: '#E3B341' },
  { id: 'green', name: 'Approved', color: '#3FB950' },
  { id: 'blue', name: 'B-roll', color: '#4C9EFF' },
  { id: 'purple', name: 'Client pick', color: '#A371F7' },
];

export function labelOf(id: LabelId | null | undefined): Label | undefined {
  return LABELS.find((l) => l.id === id);
}

export interface Note {
  id: string;
  text: string;
  created: number;
  edited?: number;
}

export interface FileMeta {
  stars: number;
  fav: boolean;
  label: LabelId | null;
  tags: string[];
  notes: Note[];
}

const empty = (): FileMeta => ({ stars: 0, fav: false, label: null, tags: [], notes: [] });

type Listener = () => void;

class Library {
  private meta = new Map<string, FileMeta>();
  /** Every file the user has seen this session, so Library views can list them. */
  private known = new Map<string, FileEntry>();
  private listeners = new Set<Listener>();
  private nextNote = 1;

  remember(files: FileEntry[]): void {
    for (const f of files) this.known.set(f.path, f);
  }

  get(path: string): FileMeta {
    return this.meta.get(path) ?? empty();
  }

  /** Applies a change to one or many files (bulk editing), then tells listeners. */
  update(paths: Iterable<string>, change: (m: FileMeta) => void): void {
    for (const p of paths) {
      const m = structuredClone(this.get(p));
      change(m);
      this.meta.set(p, m);
    }
    this.emit();
  }

  addNote(path: string, text: string): void {
    const note: Note = { id: String(this.nextNote++), text, created: Date.now() };
    this.update([path], (m) => { m.notes.push(note); });
  }

  /** Files with metadata matching `test`, among the files seen this session. */
  find(test: (m: FileMeta) => boolean): FileEntry[] {
    const out: FileEntry[] = [];
    for (const [p, m] of this.meta) {
      const f = this.known.get(p);
      if (f && test(m)) out.push(f);
    }
    return out;
  }

  count(test: (m: FileMeta) => boolean): number {
    let n = 0;
    for (const [p, m] of this.meta) if (this.known.has(p) && test(m)) n++;
    return n;
  }

  allTags(): string[] {
    const s = new Set<string>();
    for (const m of this.meta.values()) for (const t of m.tags) s.add(t);
    return [...s].sort((a, b) => a.localeCompare(b));
  }

  onChange(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }
}

export const library = new Library();
