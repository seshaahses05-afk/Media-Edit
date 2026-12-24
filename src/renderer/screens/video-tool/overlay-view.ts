// The sequence's picture in the Video tool preview (drawn from every clip):
// each clip that shows at the playhead is drawn on a canvas, lowest track first, where the export puts it
// (core/edit/video-tracks.ts overlayBox), with its opacity and fades; where nothing is, the picture is black. The
// selected clip can be dragged to move it and resized from its corner. In Reframe each clip is framed by its own
// pose on the Output preview and moved there. Every clip's picture follows the
// sequence's clock.
import { canPreviewNatively } from '../../../shared/media-types.js';
import { speedOf } from '../../../core/edit/clip-speed.js';
import { clipText, opacityAt, overlayBox, SIZE_MAX, SIZE_MIN, type VideoClip, type VideoTrack } from '../../../core/edit/video-tracks.js';
import { textAnimAt } from '../../../core/reel/text-anim.js';
import { drawReelText } from './text-draw.js';
import { api } from '../../api.js';
import { drawBlurCover, pixelScale } from '../../lib/perf.js';
import { placePicture, type FramePose } from '../../../core/edit/reframe.js';
import { h } from '../../lib/dom.js';
import type { SeqClock } from './seq-clock.js';
import { glide, PlayerPool, seekCancel, seekTo } from './player-pool.js';


/**
 * A screen point on `canvas` in its own layout pixels, and that layout's size: Cut's rotation turns the picture on
 * screen, so a point (and a move) is turned back before it is used.
 */
export function localPoint(canvas: HTMLElement, x: number, y: number): { x: number; y: number; w: number; h: number } {
  const r = canvas.getBoundingClientRect(), t = getComputedStyle(canvas).transform;
  if (!t || t === 'none') return { x: x - r.left, y: y - r.top, w: r.width, h: r.height };
  const w = canvas.offsetWidth || r.width, h = canvas.offsetHeight || r.height;
  const p = new DOMMatrixReadOnly(t).inverse().transformPoint(new DOMPoint(x - (r.left + r.width / 2), y - (r.top + r.height / 2)));
  return { x: p.x + w / 2, y: p.y + h / 2, w, h };
}

export interface OverlayEvents {
  select(id: number): void;
  /** The selected clip moved or resized (`done` when let go, for Undo). */
  place(id: number, p: { x: number; y: number; size: number }, done: boolean): void;
}

type Media = { el: HTMLVideoElement | HTMLImageElement; live: boolean; base: number; path: string };

/** Reframe's way of placing clips: each clip's pose at a sequence time, Crop or Fit, and Fit · blur. */
export interface Framer { poseAt(c: VideoClip, t: number): FramePose; fit: boolean; blur: boolean }
/** What a drawing holds: everything, only the fill under the clips (Fit · blur), or only the clips. */
export type DrawPart = 'all' | 'fill' | 'picture';
/** Where a clip's picture is, and (Split screen's grid) the box it is cut off at. */
type Box = { left: number; top: number; w: number; h: number; r: number; cell?: { x: number; y: number; w: number; h: number } };

/** How long the last picture stays while the next one does not come (ms). */
const HOLD_MS = 5000;

const natural = (m: Media) => (m.el instanceof HTMLVideoElement ? [m.el.videoWidth, m.el.videoHeight] : [m.el.naturalWidth, m.el.naturalHeight]);

export class OverlayView {
  /** Cut's picture: the sequence drawn over the frame. */
  readonly layer = h('canvas', { class: 'vt-layers', 'aria-label': 'Picture' }) as HTMLCanvasElement;
  /** Photos, one each; videos share players per file, the next clip of each file made ready. */
  private pics = new Map<number, Media>();
  private pool = new PlayerPool<HTMLVideoElement>((path) => {
    const el = h('video', { muted: true, preload: 'auto', playsInline: true }) as HTMLVideoElement;
    el.addEventListener('loadeddata', () => this.paintSoon());
    // At once, before the player goes on to the next place asked for: each picture reached is seen.
    el.addEventListener('seeked', () => { this.paint(); this.onPicture?.(); this.afterPaint?.(); });
    return { el, live: !canPreviewNatively(path) };
  });
  private jumps = -1;
  /** The leading picture's last time and when it last moved (a player that cannot play does not hold the clock). */
  private lead = { id: -1, at: 0, since: 0 };
  private clips: VideoClip[] = [];
  private tracks: VideoTrack[] = [];
  private pick: number | null = null;
  private frame = { x: 0, y: 0, w: 1, h: 1 };
  private raf = 0;
  /** When a whole picture was last painted, and the repaint waiting in case a player never gets ready. */
  private painted = 0;
  private holdTimer = 0;
  /** Where a file plays from (the opened video's small editing copy in Light mode). */
  urlFor: (path: string) => string = (p) => api.mediaUrl(p);
  /** Called when a new picture is there (a jump finished, a file loaded): the Output preview redraws too. */
  onPicture: (() => void) | null = null;
  /** After each painting of Cut's picture: the transform box follows. */
  afterPaint: (() => void) | null = null;
  /** Reframe's placing for the Output preview (null: Cut's places and sizes). */
  framer: Framer | null = null;
  /**
   * Smooth preview: a sequence time Reel will jump to next (its next part), made ready on a second player so
   * the jump shows at once; null: none.
   */
  hint: number | null = null;
  /** A grid-box clip's framing inside its box, in Cut too; none: centred. */
  cellPose: ((c: VideoClip, t: number) => FramePose) | null = null;

  /** Times are the sequence's: every clip follows the Video tool's clock. */
  constructor(private readonly clock: SeqClock, private readonly ev: OverlayEvents) {
    this.layer.addEventListener('mousedown', (e) => this.grabOnCanvas(e, this.layer));
    this.layer.addEventListener('mousemove', (e) => { this.layer.style.cursor = this.hitAt(e, this.layer) ? 'move' : ''; });
  }

  set(clips: VideoClip[], tracks: VideoTrack[], pick: number | null): void {
    // Another video altogether: its old picture is not kept while the new one loads.
    if (!clips.some((c) => this.clips.some((o) => o.path === c.path))) this.painted = 0;
    this.clips = clips;
    this.tracks = tracks;
    this.pick = pick;
    for (const [id, m] of this.pics) if (!clips.some((c) => c.id === id && c.path === m.path)) this.pics.delete(id);
    this.pool.keepOnly(new Set(clips.filter((c) => !c.image).map((c) => c.path)));
    this.sync();
  }

  /** Where the output frame is on screen, in the layer's parent (Cut). */
  setFrame(f: { x: number; y: number; w: number; h: number }): void {
    this.frame = f;
    Object.assign(this.layer.style, { left: `${f.x}px`, top: `${f.y}px`, width: `${f.w}px`, height: `${f.h}px` });
    const pw = Math.max(1, Math.round(f.w * pixelScale())), ph = Math.max(1, Math.round(f.h * pixelScale()));
    if (this.layer.width !== pw || this.layer.height !== ph) { this.layer.width = pw; this.layer.height = ph; }
    this.sync();
  }

  /** The clips showing at the playhead, bottom track first. */
  private showing(t: number): VideoClip[] {
    return this.clips
      .filter((c) => !this.tracks[c.track]?.hidden && t >= c.start && t < c.start + c.length)
      .sort((a, b) => a.track - b.track);
  }

  /** A clip's picture: its photo, or the shared player it has now (none yet: not drawn this time). */
  private mediaFor(c: VideoClip): Media | undefined {
    if (!c.image) return this.pool.get(c.id);
    let m = this.pics.get(c.id);
    if (!m) {
      const el = h('img', { draggable: false, src: api.mediaUrl(c.path) }) as HTMLImageElement;
      el.addEventListener('load', () => this.paintSoon());
      m = { el, live: false, base: 0, path: c.path };
      this.pics.set(c.id, m);
    }
    return m;
  }

  /** The clips of each file to get ready next: the first one starting within 3 s, not on screen. */
  private upcoming(t: number, on: readonly VideoClip[]): VideoClip[] {
    const next = new Map<string, VideoClip>();
    for (const c of this.clips) {
      if (c.image || on.includes(c) || this.tracks[c.track]?.hidden || c.start < t || c.start - t > 3) continue;
      const n = next.get(c.path);
      if (!n || c.start < n.start) next.set(c.path, c);
    }
    return [...next.values()];
  }

  /**
   * Smooth preview: the time of the bottom clip's picture now playing, for the clock to follow; null when no
   * video plays there (or its player has not moved for a while: real time carries on).
   */
  leaderTime(): number | null {
    const c = this.showing(this.clock.t).find((x) => !x.image), p = c ? this.pool.get(c.id) : undefined;
    if (!c || !p || !p.el.src) return null;
    const at = p.live ? p.base + (p.el.currentTime || 0) : p.el.currentTime, now = performance.now();
    if (this.lead.id !== c.id || Math.abs(this.lead.at - at) > 1e-4) this.lead = { id: c.id, at, since: now };
    if (now - this.lead.since > 1500) return null;
    return c.start + (at - c.offset) / speedOf(c);
  }

  /** Keeps every clip's picture at the right time (each frame while playing, and after changes), then draws. */
  sync(): void {
    const t = this.clock.t, playing = this.clock.playing, show = this.showing(t);
    const jumped = this.jumps !== this.clock.jumps;
    // While the playhead is dragged the file's decoder is left to the picture on screen.
    const vis = show.filter((c) => !c.image), next = jumped && !playing ? [] : this.upcoming(t, vis);
    // Reel's next part: the clip there gets a second player, waiting at that place (its own id, negated).
    const hc = this.hint === null ? undefined : this.showing(this.hint).find((c) => !c.image);
    const hid = hc ? -(hc.id + 1) : 0;
    // A jump to where that player waits: it takes over (no seeking, no freeze).
    for (const c of vis) {
      const mine = this.pool.get(c.id), ready = this.pool.get(-(c.id + 1)), pos = c.offset + Math.max(0, Math.min(c.length, t - c.start)) * speedOf(c);
      const at = (p: typeof mine) => (p ? (p.live ? p.base + (p.el.currentTime || 0) : p.el.currentTime) : NaN);
      if (mine && ready && Math.abs(at(mine) - pos) > 0.3 && Math.abs(at(ready) - pos) < 0.25 && ready.el.readyState >= 2) this.pool.swap(c.id, -(c.id + 1));
    }
    // Players shared per file: the clips on screen first, then the next ones made ready on their first frame.
    this.pool.assign([...vis.map((c) => ({ id: c.id, path: c.path })), ...(hc ? [{ id: hid, path: hc.path }] : []), ...next.map((c) => ({ id: c.id, path: c.path }))]);
    if (hc) { const p = this.pool.get(hid); if (p) this.syncVideo(p, p.el, hc, this.hint!, false, false, false); }
    this.jumps = this.clock.jumps;
    for (const c of vis) { const p = this.pool.get(c.id); if (p) this.syncVideo(p, p.el, c, t, playing, c === vis[0], jumped); }
    for (const c of next) { const p = this.pool.get(c.id); if (p) this.syncVideo(p, p.el, c, c.start, false, false, false); }
    this.paint();
  }

  /**
   * One clip's player at time `t`. Paused: exactly there. Playing: the bottom clip leads (the clock follows it), the
   * others glide into step (a little faster or slower) and jump only when far out or after a jump of the clock.
   */
  private syncVideo(m: Media, v: HTMLVideoElement, c: VideoClip, t: number, play: boolean, lead: boolean, jumped: boolean): void {
    // At another speed the clip shows that much more of its file each second.
    const pos = c.offset + Math.max(0, Math.min(c.length, t - c.start)) * speedOf(c);
    const at = m.live ? m.base + (v.currentTime || 0) : v.currentTime, rate = this.clock.rate * speedOf(c);
    let jump = !v.src || Math.abs(at - pos) > 0.04;
    // The bottom clip leads the clock (a second's slack); when Reel drives the clock it follows it closely instead.
    if (play && v.src && !jumped) jump = lead ? Math.abs(at - pos) > (this.clock.isDriven ? 0.3 : 1) : glide(v, at, pos, rate);
    if (!play || lead) v.playbackRate = rate;
    if (jump) {
      // Formats the window cannot play are converted live by FFmpeg from the needed point.
      if (m.live) { m.base = pos; v.src = api.liveUrl(c.path, pos, false); }
      else { if (!v.src) v.src = this.urlFor(c.path); seekTo(v, pos); }
    } else seekCancel(v);
    if (play && v.paused) void v.play().catch(() => undefined);
    else if (!play && !v.paused) v.pause();
  }

  /** The editing copy is ready: clips of that file play from it now. */
  reload(path: string): void {
    for (const m of this.pool.all()) {
      if (m.path !== path || m.live) continue;
      const t = m.el.currentTime;
      m.el.src = this.urlFor(path);
      m.el.currentTime = t;
    }
  }

  private paintSoon(): void {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => { this.raf = 0; this.paint(); this.onPicture?.(); this.afterPaint?.(); });
  }

  /** Cut's picture: black, then every clip showing (Reframe draws on its Output preview instead). */
  private paint(): void {
    if (this.layer.classList.contains('hidden')) return;
    if (this.holding()) return;
    const ctx = this.layer.getContext('2d')!;
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, this.layer.width, this.layer.height);
    this.drawOn(ctx, this.layer.width, this.layer.height);
  }

  /**
   * Dragging the playhead: while a picture on screen is
   * still on its way, what is on the canvas stays, instead of black. Real black (no clip there) is painted at once. A
   * player that never gets ready lets go after HOLD_MS.
   */
  holding(): boolean {
    if (!this.painted || performance.now() - this.painted > HOLD_MS) return false;
    const wait = this.showing(this.clock.t).some((c) => {
      if (c.image) return false;
      const m = this.pool.get(c.id);
      return !m || (!m.el.error && (m.el.seeking || m.el.readyState < 2));
    });
    if (wait && !this.holdTimer) this.holdTimer = window.setTimeout(() => { this.holdTimer = 0; this.paintSoon(); }, HOLD_MS + 50);
    return wait;
  }

  /** Drag a clip (move) or its corner (size) on `canvas`, in the picture's own directions. */
  private grab(e: MouseEvent, id: number, what: 'size' | null, canvas: HTMLElement): void {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const c = this.clips.find((x) => x.id === id);
    if (!c) return;
    this.ev.select(id);
    if (this.tracks[c.track]?.locked) return;
    const p0 = localPoint(canvas, e.clientX, e.clientY), fw = p0.w, fh = p0.h;
    const start = { x: c.x, y: c.y, size: c.size };
    // Resizing scales by how far the mouse is from the clip's centre, compared with where the drag began.
    const mid = { x: (fw * c.x) / 100, y: (fh * c.y) / 100 };
    const d0 = Math.max(4, Math.hypot(p0.x - mid.x, p0.y - mid.y));
    let last = start;
    const move = (m: MouseEvent) => {
      const p = localPoint(canvas, m.clientX, m.clientY);
      last = what === 'size'
        ? { ...start, size: Math.max(SIZE_MIN, Math.min(SIZE_MAX, (start.size * Math.hypot(p.x - mid.x, p.y - mid.y)) / d0)) }
        : { ...start, x: start.x + ((p.x - p0.x) / fw) * 100, y: start.y + ((p.y - p0.y) / fh) * 100 };
      last = { x: Math.round(last.x * 10) / 10, y: Math.round(last.y * 10) / 10, size: Math.round(last.size) };
      this.ev.place(id, last, false);
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      this.ev.place(id, last, true);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }

  /** A clip's natural picture size (0 × 0 until it has loaded). */
  sizeOf(c: VideoClip): { w: number; h: number } {
    const m = this.mediaFor(c), [w, h] = m ? natural(m) : [0, 0];
    return { w, h };
  }

  /** Where clip `c` (natural size nw × nh) is on a W × H picture at time `t`: Cut's place and size, or its pose. */
  private boxOf(c: VideoClip, nw: number, nh: number, W: number, H: number, t: number): Box {
    if (c.cell) {
      // Split screen's grid: the picture covers its box, framed inside it.
      const cell = { x: (W * c.cell.x) / 100, y: (H * c.cell.y) / 100, w: (W * c.cell.w) / 100, h: (H * c.cell.h) / 100 };
      const pose = this.framer ? this.framer.poseAt(c, t) : this.cellPose?.(c, t) ?? { x: 50, y: 50, z: 100, r: 0 };
      const p = placePicture(nw, nh, cell.w, cell.h, false, pose);
      return { left: cell.x + p.left, top: cell.y + p.top, w: p.w, h: p.h, r: pose.r, cell };
    }
    if (!this.framer) return { ...overlayBox(c, nw, nh, W, H), r: c.r ?? 0 };
    const pose = this.framer.poseAt(c, t), p = placePicture(nw, nh, W, H, this.framer.fit, pose);
    return { left: p.left, top: p.top, w: p.w, h: p.h, r: pose.r };
  }

  /**
   * Draws the clips showing now onto a W × H canvas (Cut's picture, Reframe's Output preview; `marks`: the
   * selection). In Reframe with Fit · blur a V1 clip has a blurred copy of itself under it (`part`: see DrawPart).
   */
  drawOn(ctx: CanvasRenderingContext2D, W: number, H: number, marks = true, part: DrawPart = 'all'): void {
    const t = this.clock.t;
    // Cut's picture or Reframe's Output preview: whichever is on screen.
    this.painted = performance.now();
    for (const c of this.showing(t)) {
      // A text clip: its words, in its track's place among the pictures.
      if (c.text) {
        if (part === 'fill') continue;
        const tx = clipText(c)!;
        ctx.globalAlpha = opacityAt(c, t);
        const box = drawReelText(ctx, tx, W, H, textAnimAt(tx, t));
        if (marks && c.id === this.pick) { ctx.globalAlpha = 1; ctx.strokeStyle = '#45E397'; ctx.lineWidth = 2 * devicePixelRatio; ctx.strokeRect(box.x, box.y, box.w, box.h); }
        continue;
      }
      const m = this.mediaFor(c);
      if (!m) continue;
      const [nw, nh] = natural(m);
      if (!nw || !nh || (m.el instanceof HTMLVideoElement && m.el.readyState < 2)) continue;
      ctx.globalAlpha = opacityAt(c, t);
      if (this.framer?.blur && c.track === 0 && part !== 'picture') drawBlurCover(ctx, m.el, nw, nh, W, H);
      if (part === 'fill') continue;
      const b = this.boxOf(c, nw, nh, W, H, t);
      ctx.save();
      if (b.cell) { ctx.beginPath(); ctx.rect(b.cell.x, b.cell.y, b.cell.w, b.cell.h); ctx.clip(); }
      ctx.translate(b.left + b.w / 2, b.top + b.h / 2);
      ctx.rotate((b.r * Math.PI) / 180);
      ctx.drawImage(m.el, -b.w / 2, -b.h / 2, b.w, b.h);
      // In Cut the selected clip has its transform box instead of these marks.
      if (marks && c.id === this.pick && this.framer && !b.cell) {
        ctx.globalAlpha = 1; ctx.strokeStyle = '#45E397'; ctx.lineWidth = 2 * devicePixelRatio; ctx.strokeRect(-b.w / 2, -b.h / 2, b.w, b.h);
        // The resize corner (Cut), where a drag from it changes the size.
        if (!this.framer && !this.tracks[c.track]?.locked) { const k = 5 * devicePixelRatio; ctx.fillStyle = '#45E397'; ctx.fillRect(b.w / 2 - k, b.h / 2 - k, 2 * k, 2 * k); }
      }
      ctx.restore();
      // The selected grid-box clip: its box is outlined.
      if (marks && b.cell && c.id === this.pick) {
        ctx.globalAlpha = 1; ctx.strokeStyle = '#45E397'; ctx.lineWidth = 2 * devicePixelRatio;
        ctx.strokeRect(b.cell.x + ctx.lineWidth / 2, b.cell.y + ctx.lineWidth / 2, b.cell.w - ctx.lineWidth, b.cell.h - ctx.lineWidth);
      }
    }
    ctx.globalAlpha = 1;
  }

  /** The top clip under the mouse on `canvas`, and its box there (screen pixels; turned clips by their unturned box). */
  hitAt(e: MouseEvent, canvas: HTMLCanvasElement): { c: VideoClip; b: Box; p: { x: number; y: number } } | null {
    const p = localPoint(canvas, e.clientX, e.clientY);
    for (const c of this.showing(this.clock.t).reverse()) {
      if (c.text) {
        const b = this.textBox(c, p.w, p.h);
        if (p.x >= b.left - 6 && p.x <= b.left + b.w + 6 && p.y >= b.top - 6 && p.y <= b.top + b.h + 6) return { c, b, p };
        continue;
      }
      const m = this.mediaFor(c);
      const [nw, nh] = m ? natural(m) : [16, 9];
      const b = this.boxOf(c, nw || 16, nh || 9, p.w, p.h, this.clock.t);
      // A clip turned on its own is hit inside its turned box.
      const a = (-b.r * Math.PI) / 180, dx = p.x - (b.left + b.w / 2), dy = p.y - (b.top + b.h / 2);
      const lx = dx * Math.cos(a) - dy * Math.sin(a), ly = dx * Math.sin(a) + dy * Math.cos(a);
      // A grid-box clip only where its box is.
      if (b.cell && (p.x < b.cell.x || p.x > b.cell.x + b.cell.w || p.y < b.cell.y || p.y > b.cell.y + b.cell.h)) continue;
      if (Math.abs(lx) <= b.w / 2 + 6 && Math.abs(ly) <= b.h / 2 + 6) return { c, b, p };
    }
    return null;
  }

  /** Where a text clip's words are on a W × H picture (measured by drawing them out of sight). */
  private measure = document.createElement('canvas');
  private textBox(c: VideoClip, W: number, H: number): Box {
    this.measure.width = Math.max(1, Math.round(W)); this.measure.height = Math.max(1, Math.round(H));
    const b = drawReelText(this.measure.getContext('2d')!, clipText(c)!, W, H);
    return { left: b.x, top: b.y, w: b.w, h: b.h, r: 0 };
  }

  /**
   * Mouse down on a picture canvas: true when it landed on a clip, which is then dragged (Cut). In Reframe the clip
   * is selected and false is given back: the preview moves it by its pose, like the picture.
   */
  grabOnCanvas(e: MouseEvent, canvas: HTMLCanvasElement): boolean {
    const hit = this.hitAt(e, canvas);
    if (!hit) return false;
    // A text clip is moved on the picture in Reframe too: it is placed on the output frame, not framed.
    if (this.framer && !hit.c.text) { if (e.button === 0 && hit.c.id !== this.pick) this.ev.select(hit.c.id); return false; }
    const { c, b, p } = hit;
    // A grid-box clip is placed by its box; it is framed in Reframe.
    if (c.cell) { if (e.button === 0) this.ev.select(c.id); return true; }
    // The bottom-right corner of the selected clip resizes it.
    const corner = c.id === this.pick && !b.r && Math.hypot(p.x - (b.left + b.w), p.y - (b.top + b.h)) < 12;
    this.grab(e, c.id, corner ? 'size' : null, canvas);
    return true;
  }
}
