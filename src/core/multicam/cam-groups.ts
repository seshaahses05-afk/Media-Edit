// Split screen in Video edit: the selected video clips grouped into cameras. Clips of
// one file that play in step (cut pieces of it) are one camera; photos are left out; the order is by track (V1
// first), then by start.
import type { VideoClip } from '../edit/video-tracks.js';

/** A camera and the timeline clips it is made of; `offset`: where its file's start lies on the timeline. */
export interface CamGroup { id: string; path: string; offset: number; clips: VideoClip[] }

export function camGroups(clips: readonly VideoClip[]): CamGroup[] {
  const sorted = clips.filter((c) => !c.image).sort((a, b) => a.track - b.track || a.start - b.start);
  const groups: CamGroup[] = [];
  for (const c of sorted) {
    const offset = c.start - c.offset;
    const g = groups.find((x) => x.path === c.path && Math.abs(x.offset - offset) < 0.02);
    if (g) { g.clips.push(c); continue; }
    const same = groups.filter((x) => x.path === c.path).length;
    groups.push({ id: same ? `${c.path}#${same + 1}` : c.path, path: c.path, offset, clips: [c] });
  }
  return groups;
}
