// Smooth preview: players are shared per file, not made per clip. A timeline cut
// into many pieces (Remove silence, Scene split) used to open and decode its file once per piece, and each new piece
// froze the picture while its player started. Now each file has a couple of players: one plays the clip on screen,
// the other is already waiting on the first frame of the next clip, so a cut switches at once.

export interface Player<E extends HTMLMediaElement> {
  el: E;
  path: string;
  /** Converted live by FFmpeg (formats the window cannot play): `base` is the file time the stream starts at. */
  live: boolean;
  base: number;
  /** The clip it plays or gets ready for, or null when free. */
  owner: number | null;
}

/** At most this many players for one file are kept beyond the ones in use. */
const SPARE = 1;

export class PlayerPool<E extends HTMLMediaElement> {
  private byPath = new Map<string, Array<Player<E>>>();
  private owned = new Map<number, Player<E>>();

  constructor(private readonly make: (path: string) => { el: E; live: boolean }) {}

  get(id: number): Player<E> | undefined { return this.owned.get(id); }
  all(): Array<Player<E>> { return [...this.byPath.values()].flat(); }

  /**
   * Gives each wanted clip a player — the one it had, else a free one of the same file, else a new one — and frees
   * the rest (paused). Clips come in order of need: those on screen first, then the next ones to get ready.
   */
  assign(want: ReadonlyArray<{ id: number; path: string }>): void {
    const next = new Map<number, Player<E>>(), used = new Set<Player<E>>();
    for (const w of want) {
      const p = this.owned.get(w.id);
      if (p && p.path === w.path && !used.has(p)) { next.set(w.id, p); used.add(p); }
    }
    for (const w of want) {
      if (next.has(w.id)) continue;
      let list = this.byPath.get(w.path);
      if (!list) { list = []; this.byPath.set(w.path, list); }
      // A free player of this file: the one nobody had, else any not needed now.
      let p = list.find((x) => !used.has(x) && x.owner === null) ?? list.find((x) => !used.has(x));
      if (!p) { const m = this.make(w.path); p = { el: m.el, live: m.live, base: 0, path: w.path, owner: null }; list.push(p); }
      next.set(w.id, p);
      used.add(p);
    }
    for (const p of this.all()) {
      if (used.has(p)) continue;
      p.owner = null;
      if (!p.el.paused) p.el.pause();
    }
    for (const [id, p] of next) p.owner = id;
    this.owned = next;
    // Keep a spare or so per file; let the rest go.
    for (const [path, list] of this.byPath) {
      const busy = list.filter((p) => used.has(p)).length;
      // One spare stays even when none is in use (paused), so playing again starts at once.
      const keep = list.filter((p) => used.has(p)).concat(list.filter((p) => !used.has(p)).slice(0, busy ? SPARE : 1));
      for (const p of list) if (!keep.includes(p)) this.drop(p);
      if (keep.length) this.byPath.set(path, keep); else this.byPath.delete(path);
    }
  }

  /** Two clips (or a clip and its ready-made next place) trade players: the one waiting there takes over at once. */
  swap(a: number, b: number): void {
    const pa = this.owned.get(a), pb = this.owned.get(b);
    if (!pa || !pb) return;
    this.owned.set(a, pb); this.owned.set(b, pa);
    pb.owner = a; pa.owner = b;
  }

  /** Lets every player of files no longer on the timeline go. */
  keepOnly(paths: ReadonlySet<string>): void {
    for (const [path, list] of this.byPath) {
      if (paths.has(path)) continue;
      for (const p of list) this.drop(p);
      this.byPath.delete(path);
    }
    for (const [id, p] of this.owned) if (!paths.has(p.path)) this.owned.delete(id);
  }

  private drop(p: Player<E>): void {
    p.el.pause();
    p.el.removeAttribute('src');
    p.el.load();
    for (const [id, x] of this.owned) if (x === p) this.owned.delete(id);
  }
}

/** The latest place each player was asked for while it was still busy seeking. */
const asked = new WeakMap<HTMLMediaElement, number>();

/**
 * Dragging the playhead: a new seek cancels the one still running, so a player asked on every mouse move never
 * finishes one and shows nothing. Here a player finishes its seek first, then goes to the latest place asked for.
 */
export function seekTo(el: HTMLMediaElement, pos: number): void {
  if (!el.seeking) { asked.delete(el); el.currentTime = pos; return; }
  if (!asked.has(el)) {
    el.addEventListener('seeked', () => {
      const p = asked.get(el);
      asked.delete(el);
      if (p !== undefined && Math.abs(el.currentTime - p) > 1e-3) seekTo(el, p);
    }, { once: true });
  }
  asked.set(el, pos);
}

/** The player is where it should be: a place asked for earlier no longer counts. */
export function seekCancel(el: HTMLMediaElement): void { asked.delete(el); }

/**
 * Keeps a following player in step with the clock without jumps while playing: a little faster or slower (up to
 * 8 %) for a small drift, a jump only when it is more than a second out. Returns true when it jumped.
 */
export function glide(el: HTMLMediaElement, at: number, pos: number, rate: number): boolean {
  const drift = at - pos;
  if (Math.abs(drift) > 1) return true;
  const fix = Math.abs(drift) > 0.03 ? Math.max(-0.08, Math.min(0.08, drift * 0.5)) : 0;
  el.playbackRate = rate * (1 - fix);
  return false;
}
