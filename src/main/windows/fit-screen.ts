// Window sizes that fit the screen: a window never opens bigger than the screen it opens on
// (small laptop screens), and on big screens it opens bigger than its usual size.
import { screen } from 'electron';

export interface WindowSize { width: number; height: number; minWidth: number; minHeight: number }

/** `want` fitted to the work area of the screen under the mouse: at most all of it, at least `share` of it. */
export function fitToScreen(want: WindowSize, share = 0.8): WindowSize {
  // Developer check runs keep the usual size, so check screenshots look the same on any computer.
  if (process.env.VO_CAPTURE) return want;
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workAreaSize;
  const fit = (w: number, a: number) => Math.min(a, Math.max(w, Math.round(a * share)));
  return {
    width: fit(want.width, area.width),
    height: fit(want.height, area.height),
    minWidth: Math.min(want.minWidth, area.width),
    minHeight: Math.min(want.minHeight, area.height),
  };
}
