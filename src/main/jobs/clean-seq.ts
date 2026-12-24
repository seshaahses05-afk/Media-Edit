// The sequence in an export request from the window, checked like the rest of the request: files
// must exist, numbers are kept in range, and nothing else comes through.
import { existsSync } from 'node:fs';
import { speedFromSaved } from '../../core/edit/clip-speed.js';
import { cellFromSaved } from '../../core/edit/grid-cells.js';
import type { ExportRequest, SeqFrame, SeqOut } from '../../shared/types.js';

const finite = (n: unknown, lo: number, hi: number, dflt: number) => (typeof n === 'number' && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt);
const list = (v: unknown, max: number) => (Array.isArray(v) ? v.slice(0, max) : []) as Array<Record<string, unknown>>;

/** Pen points: factors at places in the file. */
export function cleanPts(raw: unknown): Array<{ t: number; v: number }> | undefined {
  const pts = list(raw, 500).map((p) => ({ t: finite(p?.t, 0, 1e7, 0), v: finite(p?.v, 0, 4, 1) }));
  return pts.length ? pts : undefined;
}

function cleanFrame(raw: unknown): SeqFrame | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const f = raw as Record<string, unknown>, m = (f.motion ?? {}) as Record<string, unknown>;
  return {
    fit: f.fit === true, x: finite(f.x, -1000, 1000, 50), y: finite(f.y, -1000, 1000, 50), z: finite(f.z, 1, 400, 100), r: finite(f.r, -180, 180, 0),
    smooth: finite(f.smooth, 0, 100, 50),
    motion: {
      pos: list(m.pos, 2000).map((k) => ({ t: finite(k?.t, 0, 1e7, 0), x: finite(k?.x, 0, 100, 50), y: finite(k?.y, 0, 100, 50) })),
      scale: list(m.scale, 2000).map((k) => ({ t: finite(k?.t, 0, 1e7, 0), v: finite(k?.v, 20, 400, 100) })),
      rot: list(m.rot, 2000).map((k) => ({ t: finite(k?.t, 0, 1e7, 0), v: finite(k?.v, -180, 180, 0) })),
    },
    srcW: finite(f.srcW, 0, 16384, 0) || undefined, srcH: finite(f.srcH, 0, 16384, 0) || undefined,
  };
}

export function cleanSeq(raw: ExportRequest['seq']): SeqOut | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const clips = list(raw.clips, 200)
    // A text's animation frames are name_%03d.png: the first one must be there.
    .filter((c) => c && typeof c.path === 'string' && (c.frames === true
      ? c.image === true && /_%03d\.png$/i.test(c.path) && existsSync(c.path.replace('%03d', '000'))
      : existsSync(c.path)))
    .map((c) => {
      const pts = cleanPts(c.pts), frame = cleanFrame(c.frame), cell = cellFromSaved(c.cell);
      return {
        path: c.path as string, image: c.image === true, track: Math.round(finite(c.track, 0, 7, 0)),
        start: finite(c.start, 0, 1e7, 0), offset: finite(c.offset, 0, 1e7, 0), length: finite(c.length, 0, 1e7, 0),
        x: finite(c.x, -50, 150, 50), y: finite(c.y, -50, 150, 50), size: finite(c.size, 5, 400, 100), opacity: finite(c.opacity, 0, 1, 1),
        fadeIn: finite(c.fadeIn, 0, 10, 0), fadeOut: finite(c.fadeOut, 0, 10, 0), ...(pts ? { pts } : {}), ...(frame ? { frame } : {}),
        ...speedFromSaved(c.speed), ...(cell ? { cell } : {}), ...(c.frames === true ? { frames: true } : {}),
        ...(typeof c.r === 'number' && Number.isFinite(c.r) && Math.abs(c.r) > 1e-3 ? { r: Math.max(-180, Math.min(180, c.r)) } : {}),
      };
    })
    .filter((c) => c.length > 0.01)
    .sort((a, b) => a.track - b.track || a.start - b.start);
  return {
    width: Math.round(finite(raw.width, 16, 8192, 1920)), height: Math.round(finite(raw.height, 16, 8192, 1080)), fps: finite(raw.fps, 1, 240, 25),
    fill: (['crop', 'blur', 'color', 'black'] as const).includes(raw.fill) ? raw.fill : 'black',
    color: /^#[0-9a-f]{6}$/i.test(String(raw.color)) ? raw.color : '#000000',
    clips,
  };
}
