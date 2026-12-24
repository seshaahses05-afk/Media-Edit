// The Video tool's own clock for the sequence: the timeline's time, which is no
// longer the opened video's. Playing moves it on with real time up to the sequence's end; every picture and sound
// follows it (as Reel's player does).

type Listener = () => void;

export class SeqClock {
  private now = 0;
  private on = false;
  private last = 0;
  private timeFns: Listener[] = [];
  /** Reel edit drives the clock with its own: the sequence is the video it shows. */
  private driven = false;
  private playFns: Listener[] = [];
  /** Where playing stops (the sequence's end), and the speed. */
  end = 0;
  rate = 1;
  /**
   * Smooth preview: the time of the picture actually on screen while playing, or null (no video there). The
   * clock follows it, so the timeline never runs ahead of a picture that is still loading; real time fills the gaps.
   */
  leader: (() => number | null) | null = null;
  /** Counts jumps (seek), so the players know to jump with it. */
  jumps = 0;
  private holdUntil = 0;

  constructor() {
    const tick = () => { this.step(); requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }

  get t(): number { return this.now; }
  /** Reel edit drives this clock (the picture follows it then, rather than leading it). */
  get isDriven(): boolean { return this.driven; }
  get playing(): boolean { return this.on; }

  /** Called every screen frame while playing, and after every jump. */
  onTime(fn: Listener): void { this.timeFns.push(fn); }
  /** Called when playing starts or stops. */
  onPlay(fn: Listener): void { this.playFns.push(fn); }

  seek(t: number): void {
    this.now = Math.max(0, t);
    this.last = performance.now();
    this.jumps++;
    // The players jump to the new place first; the picture leads again once it plays from there.
    this.holdUntil = this.last + 350;
    this.emit(this.timeFns);
  }

  play(): void {
    if (this.on) return;
    if (this.now >= this.end - 0.05) this.now = 0;
    this.on = true;
    this.last = performance.now();
    this.emit(this.playFns);
  }

  pause(): void {
    if (!this.on) return;
    this.on = false;
    this.emit(this.playFns);
  }

  toggle(): void { if (this.on) this.pause(); else this.play(); }

  /** Reel edit's clock sets the time, the speed and whether it plays (each screen frame); `release` gives it back. */
  drive(t: number, playing: boolean, rate: number): void {
    this.driven = true;
    const was = this.on;
    this.now = Math.max(0, t);
    this.on = playing;
    this.rate = rate;
    if (was !== playing) this.emit(this.playFns);
    this.emit(this.timeFns);
  }

  release(): void {
    if (!this.driven) return;
    this.driven = false;
    this.rate = 1;
    this.pause();
  }

  private step(): void {
    if (!this.on || this.driven) return;
    const now = performance.now(), wall = this.now + ((now - this.last) / 1000) * this.rate;
    this.last = now;
    const pic = now > this.holdUntil ? this.leader?.() ?? null : null;
    // With a picture: its time (never back, so the playhead does not twitch); else real time.
    this.now = pic !== null && Math.abs(pic - wall) < 0.75 ? Math.max(this.now, Math.min(pic, wall + 0.1)) : wall;
    if (this.now >= this.end) { this.now = this.end; this.on = false; this.emit(this.playFns); }
    this.emit(this.timeFns);
  }

  private emit(list: Listener[]): void { for (const f of list) f(); }
}
