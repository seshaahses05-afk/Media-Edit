// Split screen as a grid on the clips themselves: each selected clip gets a box (`cell`) in the output frame; its picture
// covers that box (cropped to fill it) and is framed inside it like Reframe frames a picture; and the speaker cut
// ("Cut by who talks"). Split screen's panel was taken out; saved boxes still play and export. Pure; tested.

/** A clip's box in the output frame: left, top, width, height in % of the frame. */
export interface Cell { x: number; y: number; w: number; h: number }

/** A box read back from saved marks or a request (none when missing, malformed or too small). */
export function cellFromSaved(raw: unknown): Cell | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const c = raw as Record<string, unknown>, fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  if (!fin(c.x) || !fin(c.y) || !fin(c.w) || !fin(c.h)) return undefined;
  const x = Math.min(100, Math.max(0, c.x)), y = Math.min(100, Math.max(0, c.y));
  const w = Math.min(100 - x, Math.max(0, c.w)), h = Math.min(100 - y, Math.max(0, c.h));
  return w >= 1 && h >= 1 ? { x, y, w, h } : undefined;
}

/** A box in pixels of a W × H frame (whole pixels; even sizes, as encoders need). */
export function cellPixels(c: Cell, W: number, H: number): { x: number; y: number; w: number; h: number } {
  const ev = (v: number) => Math.max(2, Math.round(v / 2) * 2);
  const x = Math.round((W * c.x) / 100), y = Math.round((H * c.y) / 100);
  return { x, y, w: Math.min(ev((W * c.w) / 100), Math.max(2, W - x)), h: Math.min(ev((H * c.h) / 100), Math.max(2, H - y)) };
}

/** One shot of a speaker cut: from … to (s, sequence time) and the cameras seen (their ids). */
export interface IdShot { from: number; to: number; ids: string[] }

interface CutClip { id: number; start: number; offset: number; length: number; speed?: number; link?: number; cell?: Cell; pts?: Array<{ t: number; v: number }> }

/** A sound piece's short fade in and out (s) at a cut, as Pen points (no click where the mic changes). */
export const CUT_FADE = 0.04;

/** Pen points that fade a sound piece in and out at its ends (file time); a piece with its own points keeps them. */
export function cutFade<C extends CutClip>(c: C): C {
  if (c.pts?.length || c.length <= 3 * CUT_FADE) return c;
  const sp = c.speed ?? 1, a = c.offset, b = c.offset + c.length * sp, f = CUT_FADE * sp;
  return { ...c, pts: [{ t: a, v: 0 }, { t: a + f, v: 100 }, { t: b - f, v: 100 }, { t: b, v: 0 }] };
}

/**
 * "Cut by who talks": each camera's clips are cut at the shot changes; a piece is kept only while its camera is
 * seen — alone, it fills the frame (its box goes); with others, it keeps its box. Pieces outside every shot stay as
 * they are. Pieces lose their link to their sound. New pieces get ids from `newId`. The same for the cameras' sound
 * clips (the sound follows the picture): `fade` gives each piece inside the shots a short fade at its ends.
 */
export function cutByShots<C extends CutClip>(clips: readonly C[], camOf: (c: C) => string | null, shots: readonly IdShot[], newId: () => number, fade = false): C[] {
  if (!shots.length) return clips.slice();
  const from = shots[0].from, to = shots[shots.length - 1].to;
  const out: C[] = [];
  for (const c of clips) {
    const cam = camOf(c);
    if (cam === null) { out.push(c); continue; }
    const end = c.start + c.length, sp = c.speed ?? 1;
    // Where the clip is cut: its own ends and every shot change inside it.
    const marks = [c.start, ...shots.flatMap((s) => [s.from, s.to]).filter((t) => t > c.start + 1e-6 && t < end - 1e-6), end];
    const cuts = [...new Set(marks.map((t) => Math.round(t * 1e6) / 1e6))].sort((a, b) => a - b);
    const pieces: C[] = [];
    for (let i = 0; i + 1 < cuts.length; i++) {
      const a = cuts[i], b = cuts[i + 1];
      // Slivers shorter than a frame (the cameras' ends a few ms apart) are dropped.
      if (b - a < 0.05) continue;
      const mid = (a + b) / 2, inside = mid >= from && mid < to;
      const shot = inside ? shots.find((s) => mid >= s.from && mid < s.to) : undefined;
      if (inside && (!shot || !shot.ids.includes(cam))) continue;
      const alone = !!shot && shot.ids.length === 1;
      const { cell, link, ...rest } = c;
      const piece = { ...rest, start: a, offset: c.offset + (a - c.start) * sp, length: b - a, ...(alone || !cell ? {} : { cell }) } as C;
      if (!inside && link !== undefined) (piece as CutClip).link = link;
      pieces.push(inside && fade ? cutFade(piece) : piece);
    }
    // The first piece keeps the clip's id (the selection and Undo follow it); the others get new ones.
    pieces.forEach((p, k) => { (p as CutClip).id = k === 0 ? c.id : newId(); out.push(p); });
  }
  return out;
}
