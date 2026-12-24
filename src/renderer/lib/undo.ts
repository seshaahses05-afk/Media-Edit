// Undo / Redo history for one screen: up to 200 steps,
// kept only while the app is open. Each step is a copy of the state before a change.

export class UndoHistory<T> {
  private undoStack: T[] = [];
  private redoStack: T[] = [];

  constructor(private readonly max = 200) {}

  /** Call before a change with the state as it is now. */
  record(before: T): void {
    this.undoStack.push(before);
    if (this.undoStack.length > this.max) this.undoStack.shift();
    this.redoStack = [];
  }

  /** Returns the state to go back to, or null. `current` is kept for Redo. */
  undo(current: T): T | null {
    const s = this.undoStack.pop();
    if (s === undefined) return null;
    this.redoStack.push(current);
    return s;
  }

  redo(current: T): T | null {
    const s = this.redoStack.pop();
    if (s === undefined) return null;
    this.undoStack.push(current);
    return s;
  }

  get canUndo(): boolean { return this.undoStack.length > 0; }
  get canRedo(): boolean { return this.redoStack.length > 0; }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }
}
