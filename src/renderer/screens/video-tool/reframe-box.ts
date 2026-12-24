// The move / scale / turn box for the video being reframed: the picture's place in the output frame
// (core/edit/reframe.ts, as the export does it) as a box, and a drag on it as a new Reframe pose. The pose goes
// through Reframe's own handling, so its keyframe rules apply (none: the whole video; some: the ◆ at the playhead).
// Used on the Output preview and on Reel edit's picture (the framing is shared).
import { placePicture, poseForPlace, ZOOM_MAX, ZOOM_MIN, type FramePose } from '../../../core/edit/reframe.js';
import type { PoseBoxHost } from './pose-box.js';
import { frameArea, type ReframeView } from './preview.js';

export interface ReframeSource {
  /** The framing and the video's size; null outside Reframe or before the video has loaded. */
  reframePlace(): { rf: ReframeView; vw: number; vh: number } | null;
  applyPose(p: FramePose, done: boolean): void;
}

const CENTRE: FramePose = { x: 50, y: 50, z: 100, r: 0 };

export function reframeBoxHost(src: ReframeSource): PoseBoxHost {
  return {
    frame: () => { const s = src.reframePlace(); return s ? { w: s.rf.w, h: s.rf.h } : null; },
    placed: () => {
      const s = src.reframePlace();
      if (!s) return null;
      // A grid-box clip is framed inside its box: placed there, offset by the box's corner.
      const a = frameArea(s.rf), p = placePicture(s.vw, s.vh, a.w, a.h, a.fit, s.rf.pose);
      return { cx: a.x + p.left + p.w / 2, cy: a.y + p.top + p.h / 2, w: p.w, h: p.h, r: s.rf.pose.r, s: s.rf.pose.z };
    },
    change: (to, _from, done) => {
      const s = src.reframePlace();
      if (!s) return;
      const { rf, vw, vh } = s, a = frameArea(rf);
      const z = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, to.s));
      // The centre stays where the box puts it, whatever the new size.
      const q = placePicture(vw, vh, a.w, a.h, a.fit, { x: 0, y: 0, z });
      src.applyPose(poseForPlace(vw, vh, a.w, a.h, a.fit, z, to.cx - a.x - q.w / 2, to.cy - a.y - q.h / 2, { ...rf.pose, r: to.r }), done);
    },
    reset: () => src.applyPose(CENTRE, true),
  };
}
