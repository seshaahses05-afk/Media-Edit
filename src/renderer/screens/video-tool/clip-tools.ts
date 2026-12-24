// The timeline tools' edits on one editor's clips (the video tracks and the sound tracks each have one). While a tool
// is dragged every change starts from the clips as they were when it began, so letting go makes
// one Undo step.
import { clipsAt, clipsFrom, moveTogether, rippleTrim, slipClip, splitClip, type TrackClip } from '../../../core/edit/timeline-edits.js';

export interface ClipStore<T> {
  get(): T[];
  set(clips: T[]): void;
  newId(): number;
  /** A finished change (Undo step, saved); `redraw` while dragging. */
  changed(): void;
  redraw(): void;
  locked(track: number): boolean;
}

/** What a clip block's tool drag calls (clip-drag.ts). */
export interface ClipToolOps {
  split(t: number, all: boolean): void;
  slip(dt: number, done: boolean): void;
  ripple(edge: 'start' | 'end', dt: number, done: boolean): void;
  forward(dt: number, all: boolean, done: boolean): void;
}

export class ClipTools<T extends TrackClip> {
  private base: T[] | null = null;

  constructor(private readonly s: ClipStore<T>) {}

  private drag(done: boolean, f: (base: T[]) => T[]): void {
    this.base ??= this.s.get().map((x) => ({ ...x }));
    this.s.set(f(this.base));
    if (!done) { this.s.redraw(); return; }
    this.base = null;
    this.s.changed();
  }

  split(id: number, t: number): void {
    const before = this.s.get(), next = splitClip(before, id, t, this.s.newId());
    if (next.length === before.length) return;
    this.s.set(next);
    this.s.changed();
  }

  /** Every clip under time `t` split (locked tracks left alone); true when one was. Nothing is saved yet. */
  splitAllAt(t: number): boolean {
    let clips = this.s.get();
    const n = clips.length;
    for (const c of clipsAt(clips, t)) if (!this.s.locked(c.track)) clips = splitClip(clips, c.id, t, this.s.newId());
    this.s.set(clips);
    return clips.length !== n;
  }

  slip(id: number, dt: number, done: boolean): void { this.drag(done, (b) => b.map((x) => (x.id === id ? slipClip(x, dt) : x))); }
  ripple(id: number, edge: 'start' | 'end', dt: number, done: boolean): void { this.drag(done, (b) => rippleTrim(b, id, edge, dt)); }
  moveFrom(id: number, dt: number, done: boolean): void { this.drag(done, (b) => moveTogether(b, clipsFrom(b, id, false), dt)); }

  /** Every clip starting at or after time `t`, on every track, moved by `dt` (Shift + Track select). */
  moveAfter(t: number, dt: number, done: boolean): void {
    this.drag(done, (b) => moveTogether(b, b.filter((x) => x.start >= t - 1e-6 && !this.s.locked(x.track)).map((x) => x.id), dt));
  }
}
