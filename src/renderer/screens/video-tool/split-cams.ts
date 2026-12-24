// Split screen in Video edit: the selected video clips become the cameras.
// Clips of one file that play in step (cut pieces of it) are one camera; the order is by track (V1 first), then by
// start, and the user can change it (it is the order of the grid's boxes). The cameras are only read — their sound
// for Auto sync and Auto edit — the timeline itself plays the picture.
import type { VideoClip } from '../../../core/edit/video-tracks.js';
import { camGroups, type CamGroup } from '../../../core/multicam/cam-groups.js';
import { Camera } from '../multicam/camera.js';

export class CamSet {
  private ctx: AudioContext | null = null;
  private byId = new Map<string, Camera>();
  private groups: CamGroup[] = [];
  /** Camera ids in the user's order (↑ ↓); new cameras go last. */
  order: string[] = [];
  private loading = new Map<string, Promise<void>>();

  constructor(private readonly loaded: () => void) {}

  /** The cameras, in order. */
  get cams(): Camera[] { return this.order.map((id) => this.byId.get(id)).filter((c): c is Camera => !!c); }

  /** The timeline clips of camera `id`. */
  clipsOf(id: string): VideoClip[] { return this.groups.find((g) => g.id === id)?.clips ?? []; }

  /** The camera a clip belongs to, or null. */
  camOf(clipId: number): string | null { return this.groups.find((g) => g.clips.some((c) => c.id === clipId))?.id ?? null; }

  /** The cameras made again from the selected clips: kept ones stay loaded; their place follows the clips. */
  update(selected: readonly VideoClip[]): void {
    this.groups = camGroups(selected);
    const ids = this.groups.map((g) => g.id);
    for (const [id, c] of this.byId) if (!ids.includes(id)) { c.dispose(); this.byId.delete(id); this.loading.delete(id); }
    for (const g of this.groups) {
      let c = this.byId.get(g.id);
      if (!c) {
        this.ctx ??= new AudioContext();
        c = new Camera(g.id, g.path, this.byId.size, this.ctx);
        c.setAudible(false);
        this.byId.set(g.id, c);
        const cam = c;
        this.loading.set(g.id, cam.load().then(() => cam.loadWave(false)).catch(() => undefined).finally(() => this.loaded()));
      }
      c.offset = g.offset;
    }
    this.order = this.order.filter((id) => ids.includes(id)).concat(ids.filter((id) => !this.order.includes(id)));
    this.cams.forEach((c, i) => { c.label = `CAM ${i + 1}`; });
  }

  /** Every camera's file and sound read (or failed). */
  async ready(): Promise<void> { await Promise.all(this.loading.values()); }

  move(id: string, by: -1 | 1): void {
    const i = this.order.indexOf(id), j = i + by;
    if (i < 0 || j < 0 || j >= this.order.length) return;
    [this.order[i], this.order[j]] = [this.order[j], this.order[i]];
    this.cams.forEach((c, k) => { c.label = `CAM ${k + 1}`; });
  }

  dispose(): void {
    for (const c of this.byId.values()) c.dispose();
    this.byId.clear();
    this.loading.clear();
    this.groups = [];
    this.order = [];
  }
}
