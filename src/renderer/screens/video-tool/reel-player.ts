// Reel edit's player: one reel clock drives everything — the video being
// reframed (the Video tool's sequence: its clock follows this one and its picture comes from the Video tool's preview,
// framing included), added clips and photos (filled to the frame, centred), the layers and the music.
// Media are kept in step with the clock, as the sound tracks are elsewhere.
import { locate, partStart, reelLength, type ReelPart } from '../../../core/reel/reel.js';
import type { ReelMusic } from '../../../core/reel/reel-items.js';
import type { ReelLayer } from '../../../core/reel/reel-layer.js';
import { canPreviewNatively } from '../../../shared/media-types.js';
import { api } from '../../api.js';
import type { Preview } from './preview.js';

export interface PlayerState { parts: ReelPart[]; music: ReelMusic[]; layers: ReelLayer[]; videoVolume: number }

type ClipMedia = HTMLVideoElement | HTMLImageElement;

export class ReelPlayer {
  t = 0;
  playing = false;
  private last = 0;
  private clips = new Map<string, ClipMedia>();
  private music = new Map<number, { el: HTMLAudioElement; path: string }>();
  /** Each layer's own picture (a video layer plays at its own time, so it never shares one). */
  private layerEls = new Map<number, { m: ClipMedia; path: string }>();
  /** An added clip's sound fixed in the Audio tool: heard instead of the clip's own. */
  private partSound: { el: HTMLAudioElement; path: string } | null = null;

  /**
   * `seq`: the sequence shown at `src` (its own time) at `speed`, playing or not; null while an added clip shows
   * instead.
   */
  /** Smooth preview: the sequence time of the picture on screen, for the clock to follow (null: real time). */
  pictureAt: (() => number | null) | null = null;
  /** After a jump the picture catches up first; then it leads again. */
  private holdUntil = 0;

  constructor(private readonly preview: Preview, private readonly state: () => PlayerState, private readonly redraw: () => void,
    private readonly seq: (src: number | null, speed: number, playing: boolean, next?: number | null) => void) {
    // A new picture after a jump or while loading is drawn at once.
    for (const e of ['seeked', 'loadeddata']) preview.video.addEventListener(e, () => this.redraw());
  }

  get length(): number { return reelLength(this.state().parts); }

  play(): void {
    if (this.t >= this.length - 0.05) this.t = 0;
    this.playing = true;
    this.last = performance.now();
    this.sync(true);
  }

  pause(): void {
    this.playing = false;
    this.sync(true);
  }

  seek(t: number): void {
    this.t = Math.max(0, Math.min(this.length, t));
    this.last = performance.now();
    this.holdUntil = this.last + 350;
    this.sync(true);
    this.redraw();
  }

  /** Each screen frame: the clock moves on while playing, and every medium follows it. */
  tick(): void {
    if (this.playing) {
      const now = performance.now(), wall = this.t + (now - this.last) / 1000;
      this.last = now;
      // Smooth preview: on the reframed video the clock follows its picture, so it never runs ahead of it.
      const pic = now > this.holdUntil ? this.reelTimeOfPicture() : null;
      this.t = pic !== null && Math.abs(pic - wall) < 0.75 ? Math.max(this.t, Math.min(pic, wall + 0.1)) : wall;
      if (this.t >= this.length) { this.t = this.length; this.playing = false; }
    }
    this.sync(false);
  }

  /** Reel time of the sequence picture on screen (the part playing now is the reframed video's), or null. */
  private reelTimeOfPicture(): number | null {
    const parts = this.state().parts, at = locate(parts, Math.min(this.t, Math.max(0, this.length - 1e-3)));
    if (!at || parts[at.index].src) return null;
    const p = parts[at.index], pic = this.pictureAt?.() ?? null;
    return pic === null ? null : partStart(parts, at.index) + (pic - p.start) / p.speed;
  }

  stop(): void {
    this.playing = false;
    this.seq(null, 1, false);
    this.preview.video.pause();
    for (const m of this.clips.values()) if (m instanceof HTMLVideoElement) m.pause();
    for (const l of this.layerEls.values()) if (l.m instanceof HTMLVideoElement) l.m.pause();
    for (const m of this.music.values()) m.el.pause();
  }

  /** What to draw now: the part and the source time in it. */
  current(): { part: ReelPart; src: number; media: ClipMedia | null } | null {
    const { parts } = this.state();
    const at = locate(parts, Math.min(this.t, Math.max(0, this.length - 1e-3)));
    if (!at) return null;
    const part = parts[at.index];
    return { part, src: at.src, media: part.src ? this.clipMedia(part) : null };
  }

  private clipMedia(p: ReelPart): ClipMedia {
    const key = p.src!;
    let m = this.clips.get(key);
    if (!m) { m = this.load(key, !!p.image); this.clips.set(key, m); }
    return m;
  }

  /** A layer's picture (made when first asked for). */
  layerMedia(l: ReelLayer): ClipMedia {
    let e = this.layerEls.get(l.id);
    if (!e || e.path !== l.path) { e = { m: this.load(l.path, l.image), path: l.path }; this.layerEls.set(l.id, e); }
    return e.m;
  }

  private load(path: string, image: boolean): ClipMedia {
    if (image) { const m = new Image(); m.src = api.mediaUrl(path); m.onload = () => this.redraw(); return m; }
    const v = document.createElement('video');
    v.preload = 'auto';
    v.playsInline = true;
    v.src = canPreviewNatively(path) ? api.mediaUrl(path) : api.liveUrl(path, 0, false);
    for (const e of ['seeked', 'loadeddata']) v.addEventListener(e, () => this.redraw());
    return v;
  }

  /** Keeps the main video, the added clips and the music where the clock says (`hard`: after a jump). */
  private sync(hard: boolean): void {
    const st = this.state(), cur = this.current();
    const follow = (v: HTMLVideoElement, src: number, speed: number) => {
      v.playbackRate = speed;
      v.volume = Math.min(1, st.videoVolume);
      if (Math.abs((v.currentTime || 0) - src) > (this.playing && !hard ? 0.3 : 0.04)) v.currentTime = src;
      if (this.playing && v.paused) void v.play().catch(() => undefined);
      if (!this.playing && !v.paused) v.pause();
    };
    for (const [key, m] of this.clips) if (m instanceof HTMLVideoElement && (!cur?.part.src || cur.part.src !== key || cur.part.image)) m.pause();
    // The next part, when it is the reframed video too, is made ready.
    const parts = st.parts, idx = cur ? parts.indexOf(cur.part) : -1, nx = idx >= 0 ? parts[idx + 1] : undefined;
    if (cur && !cur.part.src) this.seq(cur.src, cur.part.speed, this.playing, nx && !nx.src ? nx.start : null);
    else this.seq(null, 1, false);
    if (cur?.media instanceof HTMLVideoElement) { follow(cur.media, cur.src, cur.part.speed); cur.media.muted = !!cur.part.sound; }
    this.syncPartSound(cur?.part.sound && cur.media instanceof HTMLVideoElement ? cur.part : null, cur?.src ?? 0, st.videoVolume, hard);
    this.syncMusic(st.music, hard);
    this.syncLayers(st.layers, hard);
  }

  /** Video layers play their own part of their file while the clock is inside them, at their volume. */
  private syncLayers(list: ReelLayer[], hard: boolean): void {
    for (const [id, e] of this.layerEls) {
      if (list.some((x) => x.id === id)) continue;
      if (e.m instanceof HTMLVideoElement) { e.m.pause(); e.m.removeAttribute('src'); }
      this.layerEls.delete(id);
    }
    for (const l of list) {
      if (l.image) continue;
      const inside = this.t >= l.start && this.t < l.start + l.length, v = this.layerMedia(l) as HTMLVideoElement;
      v.volume = l.hasAudio ? Math.max(0, Math.min(1, l.volume / 100)) : 0;
      const pos = l.offset + Math.max(0, Math.min(l.length, this.t - l.start));
      if (hard || Math.abs((v.currentTime || 0) - pos) > (this.playing ? 0.3 : 0.04)) v.currentTime = pos;
      if (this.playing && inside && v.paused) void v.play().catch(() => undefined);
      if ((!this.playing || !inside) && !v.paused) v.pause();
    }
  }

  /** The fixed sound of the added clip showing now (`part`, null: none), at its time and speed. */
  private syncPartSound(part: ReelPart | null, src: number, volume: number, hard: boolean): void {
    const path = part?.sound?.path;
    if (!path) { this.partSound?.el.pause(); return; }
    if (this.partSound?.path !== path) {
      this.partSound?.el.pause();
      this.partSound = { el: new Audio(api.mediaUrl(path)), path };
    }
    const el = this.partSound.el;
    el.volume = Math.max(0, Math.min(1, volume));
    el.playbackRate = part!.speed;
    if (!this.playing) { if (!el.paused) el.pause(); return; }
    if (hard || Math.abs(el.currentTime - src) > 0.3) el.currentTime = src;
    if (el.paused) void el.play().catch(() => undefined);
  }

  private syncMusic(list: ReelMusic[], hard: boolean): void {
    for (const [id, m] of this.music) if (!list.some((x) => x.id === id && x.path === m.path)) { m.el.pause(); m.el.removeAttribute('src'); this.music.delete(id); }
    for (const m of list) {
      const inside = this.t >= m.start && this.t < m.start + m.length;
      let p = this.music.get(m.id);
      if (!p) {
        if (!inside) continue;
        const el = new Audio(canPreviewNatively(m.path) ? api.mediaUrl(m.path) : api.liveUrl(m.path, 0, true));
        p = { el, path: m.path };
        this.music.set(m.id, p);
      }
      const local = this.t - m.start;
      const fade = Math.min(1, m.fadeIn > 0 ? local / m.fadeIn : 1, m.fadeOut > 0 ? (m.length - local) / m.fadeOut : 1);
      p.el.volume = Math.max(0, Math.min(1, (m.volume / 100) * fade));
      if (!this.playing || !inside) { if (!p.el.paused) p.el.pause(); continue; }
      const pos = m.offset + local;
      if (hard || Math.abs(p.el.currentTime - pos) > 0.3) p.el.currentTime = pos;
      if (p.el.paused) void p.el.play().catch(() => undefined);
    }
  }
}
