// Reel edit text animations: how a text comes in and goes out — Fade, Typewriter,
// Slide up / down / left, Pop, Bounce, Zoom, Flip, Drop, Spin — each 0.3, 0.5, 1 or 1.5 s. The app draws the moving
// text itself (preview and the export's pictures), so these are plain numbers. Pure.
import { animDurs, animFromSaved, stateOf, STILL, type AnimState } from './anim.js';

export type TextAnimKind = 'fade' | 'typewriter' | 'slideup' | 'slidedown' | 'slideleft' | 'pop' | 'bounce' | 'zoom' | 'flip' | 'drop' | 'spin';
export interface TextAnim { kind: TextAnimKind; dur: number }

export const TEXT_ANIMS: Array<[TextAnimKind, string]> = [
  ['fade', 'Fade'], ['typewriter', 'Typewriter'], ['slideup', 'Slide up'], ['slidedown', 'Slide down'], ['slideleft', 'Slide left'],
  ['pop', 'Pop'], ['bounce', 'Bounce'], ['zoom', 'Zoom'], ['flip', 'Flip'], ['drop', 'Drop'], ['spin', 'Spin'],
];

/** As a part's state (moves are parts of the frame), plus how much of the words is typed (0 … 1). */
export interface TextAnimState extends AnimState { chars: number }

/** p runs 0 → 1 coming in, 1 → 0 going out (slides leave the way they move). */
export function textStateOf(kind: TextAnimKind, out: boolean, p: number): TextAnimState {
  p = Math.max(0, Math.min(1, p));
  const u = 1 - p, u2 = u * u, sg = out ? -1 : 1, s: TextAnimState = { ...STILL, chars: 1 };
  switch (kind) {
    case 'fade': s.alpha = p; break;
    case 'typewriter': s.chars = p; break;
    case 'slideup': s.dy = 0.08 * sg * u2; s.alpha = p; break;
    case 'slidedown': s.dy = -0.08 * sg * u2; s.alpha = p; break;
    case 'slideleft': s.dx = 0.12 * sg * u2; s.alpha = p; break;
    case 'bounce': s.dy = -0.15 * u2 * Math.abs(Math.cos(2.5 * Math.PI * p)); s.alpha = Math.min(1, p * 4); break;
    case 'zoom': s.sx = s.sy = 1 + 1.5 * u2; s.alpha = p; break;
    case 'drop': s.dy = -0.4 * u2; s.alpha = Math.min(1, p * 3); break;
    // The same movement as the part animations of that name.
    case 'pop': case 'flip': case 'spin': return { ...stateOf(kind, out, 1, p), chars: 1 };
  }
  return s;
}

/** The state of text `t` at reel time `now` (still when it has no animation there). */
export function textAnimAt(t: { start: number; length: number; animIn?: TextAnim; animOut?: TextAnim }, now: number): TextAnimState {
  const local = now - t.start, { din, dout } = animDurs(t, t.length);
  if (t.animIn && din > 0 && local < din) return textStateOf(t.animIn.kind, false, local / din);
  if (t.animOut && dout > 0 && local > t.length - dout) return textStateOf(t.animOut.kind, true, (t.length - local) / dout);
  return { ...STILL, chars: 1 };
}

export const textAnimFromSaved = (raw: unknown): TextAnim | undefined => animFromSaved(raw, TEXT_ANIMS) as TextAnim | undefined;
