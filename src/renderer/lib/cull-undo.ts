// Undo for culling marks made in the gallery: every mark (one clip or many at
// once) is one step; Ctrl+Z puts the marks back as they were, Ctrl+Y does it again. Marks only — files are never
// touched.
import type { CullInfo, CullState } from '../../shared/types.js';
import { cullFor, saveCull } from './cull-state.js';

type Step = Array<{ path: string; before: CullInfo; after: CullInfo }>;

const undoStack: Step[] = [];
const redoStack: Step[] = [];
const LIMIT = 200;

const copy = (i: CullInfo): CullInfo => ({ ...i, parts: i.parts.map((p) => ({ ...p })) });

/** Marks whole clips Kept / Rejected (or clears them with null) as one Undo step; marked parts stay. */
export function markClips(paths: readonly string[], state: CullState | null): void {
  const step: Step = paths.map((path) => {
    const before = copy(cullFor(path));
    return { path, before, after: { ...before, state } };
  }).filter((x) => x.before.state !== x.after.state);
  if (!step.length) return;
  for (const s of step) saveCull(s.path, s.after);
  undoStack.push(step);
  if (undoStack.length > LIMIT) undoStack.shift();
  redoStack.length = 0;
}

/** Ctrl+Z / Ctrl+Y; false when there is nothing to undo or redo. */
export function undoCull(which: 'undo' | 'redo'): boolean {
  const from = which === 'undo' ? undoStack : redoStack, to = which === 'undo' ? redoStack : undoStack;
  const step = from.pop();
  if (!step) return false;
  for (const s of step) saveCull(s.path, which === 'undo' ? s.before : s.after);
  to.push(step);
  return true;
}
