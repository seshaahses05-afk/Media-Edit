// The Advanced timeline's tools column: one tool at a time, each with its key —
// the clip rows, the V1 strip and the picture ask which one is on. Selection is the normal tool.
import { h, fill } from '../../lib/dom.js';
import { icon, type IconName } from '../../icons/icons.js';
import { withKey } from '../../lib/shortcuts.js';

export type TlTool = 'select' | 'track' | 'ripple' | 'razor' | 'slip' | 'pen' | 'hand' | 'zoom' | 'type' | 'shape';

/** Each tool: its icon, name and key (Shapes has none). */
export const TL_TOOLS: Array<[TlTool, IconName, string, string]> = [
  ['select', 'pointer', 'Selection', 'V'], ['track', 'trackFwd', 'Track select — this clip and all after it (Shift: all tracks)', 'A'],
  ['ripple', 'ripple', 'Ripple edit — trim, the clips after move along', 'B'], ['razor', 'razor', 'Razor — split a clip (Shift: all tracks)', 'C'],
  ['slip', 'slip', 'Slip — show another part of the clip’s file', 'Y'], ['pen', 'pen', 'Pen — volume / opacity points', 'P'],
  ['hand', 'hand', 'Hand — move the timeline', 'H'], ['zoom', 'zoomIn', 'Zoom — click: in, Alt-click: out', 'Z'],
  ['type', 'typeT', 'Type — click the picture to add a text', 'T'], ['shape', 'shapes', 'Shapes — click the picture to add a shape', ''],
];

let current: TlTool = 'select';
const listeners = new Set<(t: TlTool) => void>();

export const tlTool = (): TlTool => current;

export function setTlTool(t: TlTool): void {
  if (t === current) return;
  current = t;
  for (const fn of listeners) fn(t);
}

export function onTlTool(fn: (t: TlTool) => void): void {
  listeners.add(fn);
}

/** Each tool's key action in the shortcut list (Shapes has none). */
const KEY_OF: Partial<Record<TlTool, string>> = {
  select: 'edit.toolSelect', track: 'edit.toolTrack', ripple: 'edit.toolRipple', razor: 'edit.toolRazor', slip: 'edit.toolSlip',
  pen: 'edit.toolPen', hand: 'edit.toolHand', zoom: 'edit.toolZoom', type: 'edit.toolType',
};

/** The column of tool buttons; `only` limits it to the tools built so far. */
export function toolColumn(only?: readonly TlTool[]): HTMLElement {
  const el = h('div', { class: 'tl-tools', role: 'toolbar', 'aria-orientation': 'vertical', 'aria-label': 'Timeline tools' });
  const render = () => fill(el, TL_TOOLS.filter(([id]) => !only || only.includes(id)).map(([id, glyph, name]) => h('button', {
    class: 'tl-tool', 'aria-pressed': String(current === id), title: KEY_OF[id] ? withKey(name, KEY_OF[id]) : name, 'aria-label': name,
    onClick: () => setTlTool(id),
  }, icon(glyph, 17))));
  onTlTool(render);
  render();
  return el;
}
