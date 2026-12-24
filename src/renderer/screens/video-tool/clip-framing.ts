// Reframe per clip in the Video tool: each video clip's
// pose at a time — its own framing (Centre, Manual with keyframes on its own clock, Auto · follow person), or, for a
// clip without one, the pose its place and size give — and Auto · follow person kept per file (each file is analysed
// on its own; the path follows its people in the file's time).
import { clipClock, framePoseAt, layerPose, CENTRE } from '../../../core/edit/clip-frame.js';
import type { FramePose } from '../../../core/edit/reframe.js';
import type { Motion } from '../../../core/edit/motion.js';
import type { VideoClip } from '../../../core/edit/video-tracks.js';
import type { SeqFrame } from '../../../shared/types.js';
import { AutoPerson } from './auto-person.js';

export interface FramingHost {
  /** The output size, and Crop (false) or Fit. */
  out(): { w: number; h: number; fit: boolean };
  smooth(): number;
  /** A clip's natural picture size, once known. */
  sizeOf(c: VideoClip): { w: number; h: number } | null;
  /** The clips of a file whose framing is shown (for Auto's zoom): the framed one first. */
  clipOf(path: string): VideoClip | null;
  keepBoth(): boolean;
  setKeepBoth(on: boolean): void;
  refresh(): void;
  /** Auto's path became keyframes (Manual) for the framed clip. */
  convert(keys: Motion['pos']): void;
}

export class ClipFraming {
  private autos = new Map<string, AutoPerson>();

  constructor(private readonly host: FramingHost) {}

  /** A new video was opened: earlier analyses are read again when asked for. */
  reset(): void { this.autos.clear(); }

  /** Auto · follow person for a file (made when first asked for; it reads an earlier analysis). */
  auto(path: string): AutoPerson {
    let a = this.autos.get(path);
    if (!a) {
      a = new AutoPerson({
        shape: () => {
          const o = this.host.out(), c = this.host.clipOf(path), s = (c && this.host.sizeOf(c)) || { w: 16, h: 9 };
          // A grid-box clip is framed inside its box, always covering it.
          const W = c?.cell ? (o.w * c.cell.w) / 100 : o.w, H = c?.cell ? (o.h * c.cell.h) / 100 : o.h;
          return { W, H, vw: s.w, vh: s.h, zoom: c?.frame?.pose.z ?? 100, smooth: this.host.smooth(), fit: c?.cell ? false : o.fit };
        },
        keepBoth: () => this.host.keepBoth(),
        setKeepBoth: (on) => this.host.setKeepBoth(on),
        refresh: () => this.host.refresh(),
        convert: (keys) => this.host.convert(keys.map((k) => ({ id: 0, t: k.t, x: k.x, y: k.y ?? k.x }))),
      });
      this.autos.set(path, a);
      a.ready = a.open(path);
    }
    return a;
  }

  /** Auto's path for a clip's file, as Position keyframes on its clock. */
  autoMotion(c: VideoClip): Motion {
    // The clip's offset moves the followed frame, still following.
    const sx = c.frame?.shift?.x ?? 0, sy = c.frame?.shift?.y ?? 0, lim = (v: number) => Math.max(0, Math.min(100, v));
    return { pos: this.auto(c.path).result().keys.map((k) => ({ id: 0, t: k.t, x: lim(k.x + sx), y: lim((k.y ?? k.x) + sy) })), scale: [], rot: [] };
  }

  /** The pose a clip without its own framing has: where its place and size put it (Centre before its size is known). */
  layerPoseOf(c: VideoClip): FramePose {
    // A grid-box clip without its own framing is centred in its box.
    if (c.cell) return { ...CENTRE };
    const o = this.host.out(), s = this.host.sizeOf(c);
    return s?.w && s.h ? layerPose(c, s.w, s.h, o.w, o.h, o.fit) : { ...CENTRE };
  }

  /** The clip's pose at sequence time `t`. */
  poseAt(c: VideoClip, t: number): FramePose {
    if (!c.frame) return this.layerPoseOf(c);
    // Auto's keyframes are already smooth and close together: straight between them, so the frame does not
    // slow down at each one and fall behind the person. Manual keyframes still ease by the Smoothness slider.
    return framePoseAt(c.frame, clipClock(c, t), c.frame.mode === 'auto' ? 0 : this.host.smooth(), c.frame.mode === 'auto' ? this.autoMotion(c) : null);
  }

  /** A clip's framing for an export (null: laid by its place and size, as in the preview). */
  out(c: VideoClip): SeqFrame | null {
    const f = c.frame;
    if (!f) return null;
    const s = this.host.sizeOf(c), centre = f.mode === 'centre';
    return {
      fit: c.cell ? false : this.host.out().fit, x: centre ? 50 : f.mode === 'auto' ? 50 : f.pose.x, y: centre ? 50 : f.mode === 'auto' ? 50 : f.pose.y,
      z: centre ? 100 : f.pose.z, r: centre ? 0 : f.pose.r, smooth: f.mode === 'auto' ? 0 : this.host.smooth(),
      motion: centre ? { pos: [], scale: [], rot: [] } : f.mode === 'auto' ? this.autoMotion(c) : f.motion,
      ...(s?.w && s.h ? { srcW: s.w, srcH: s.h } : {}),
    };
  }
}
