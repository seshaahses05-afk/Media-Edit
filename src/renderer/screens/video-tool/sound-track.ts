// Video tool sound preview (tracks): the sound clips heard on the sequence's
// clock — in the sequence the video's own sound is one of them, linked to its picture until Unlink. Every export
// (Cut, Reframe) mixes them. Volumes, Unlink and the rest are in the timeline's right-click menus.
import { valueAt } from '../../../core/edit/pen-points.js';
import { speedOf } from '../../../core/edit/clip-speed.js';
import type { SoundClip } from '../../../core/edit/sound-tracks.js';
import { canPreviewNatively } from '../../../shared/media-types.js';
import { api } from '../../api.js';
import type { SeqClock } from './seq-clock.js';
import { glide, PlayerPool } from './player-pool.js';

let nextId = 1;
export function newSoundId(): number {
  return nextId++;
}

/** Plays the clips in the preview on the sequence's clock (each from the right place, kept in step). */
export class SoundPreview {
  /** Players shared per file: a sound cut into many pieces does not start a new player at every cut. */
  private pool = new PlayerPool<HTMLAudioElement>((path) => ({ el: new Audio(), live: !canPreviewNatively(path) }));
  private jumps = -1;
  private sounds: SoundClip[] = [];

  constructor(private readonly clock: SeqClock) {
    clock.onPlay(() => this.sync());
    clock.onTime(() => this.sync());
  }

  /** The clips to hear, with `volume` already including the track's (silent ones left out). */
  set(sounds: SoundClip[]): void {
    this.sounds = sounds;
    this.pool.keepOnly(new Set(sounds.map((s) => s.path)));
    this.sync();
  }

  stop(): void {
    for (const p of this.pool.all()) p.el.pause();
  }

  private sync(): void {
    const t = this.clock.t, playing = this.clock.playing;
    const on = playing ? this.sounds.filter((s) => t >= s.start && t < s.start + s.length) : [];
    // The next piece of each file, ready on its first sound (within 3 s).
    const next = new Map<string, SoundClip>();
    if (playing) for (const s of this.sounds) if (!on.includes(s) && s.start >= t && s.start - t <= 3) { const n = next.get(s.path); if (!n || s.start < n.start) next.set(s.path, s); }
    this.pool.assign([...on, ...next.values()].map((s) => ({ id: s.id, path: s.path })));
    const jumped = this.jumps !== this.clock.jumps;
    this.jumps = this.clock.jumps;
    for (const s of next.values()) {
      const p = this.pool.get(s.id);
      if (!p || p.live) continue;
      if (!p.el.src) p.el.src = api.mediaUrl(s.path);
      if (Math.abs(p.el.currentTime - s.offset) > 0.05) p.el.currentTime = s.offset;
      if (!p.el.paused) p.el.pause();
    }
    for (const s of on) {
      const p = this.pool.get(s.id);
      if (!p) continue;
      // At another speed: that much more of the file each second, its pitch kept unless asked otherwise.
      const pos = s.offset + (t - s.start) * speedOf(s);
      // Pen points: the volume at this place in the file.
      p.el.volume = Math.max(0, Math.min(1, valueAt(s.pts, pos, s.volume) / 100));
      p.el.playbackRate = this.clock.rate * speedOf(s);
      p.el.preservesPitch = s.keepPitch !== false;
      // Formats the window cannot play are converted live by FFmpeg from the needed point.
      const at = p.live ? p.base + (p.el.currentTime || 0) : p.el.currentTime;
      // In step by gliding (a little faster or slower); a jump only when far out or after the clock jumped.
      if (!p.el.src || (jumped ? Math.abs(at - pos) > 0.04 : glide(p.el, at, pos, this.clock.rate * speedOf(s)))) {
        if (p.live) { p.base = pos; p.el.src = api.liveUrl(s.path, pos, true); }
        else { if (!p.el.src) p.el.src = api.mediaUrl(s.path); p.el.currentTime = pos; }
      }
      if (p.el.paused) void p.el.play().catch(() => undefined);
    }
  }
}
