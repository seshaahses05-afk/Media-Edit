// The Video tool's right rail. In the editor: the editor and Advanced (the
// Cut and Reframe screens, for exact work). In Advanced: Cut, Reframe and back to the editor.
import type { RailItem } from '../../components/icon-rail.js';

export type VideoScreen = 'cut' | 'reframe' | 'reel' | 'parts';

// Video edit's three panels: Cut, Split into parts and Reframe, each only changing the
// right side of the one Video edit screen, named under their icons; then Reel edit. Split screen's button was taken
// out; a saved edit that uses its layout still plays
// and exports the same.
export const VIDEO_RAIL: Array<RailItem<VideoScreen> | 'divider'> = [
  { id: 'cut', label: 'Cut — In / Out parts, fades, rotation, text on each part', glyph: 'scissors', short: 'Cut' },
  { id: 'parts', label: 'Split into parts — equal parts for Reels, with text', glyph: 'splitParts', short: 'Parts' },
  { id: 'reframe', label: 'Reframe — the video in another shape: Portrait, Landscape…', glyph: 'reframe', short: 'Reframe' },
  'divider',
  { id: 'reel', label: 'Reel edit', glyph: 'reel', short: 'Reel' },
];

export const EDITOR_RAIL: Array<RailItem<VideoScreen>> = [
  { id: 'reel', label: 'Reel', glyph: 'reel' },
  { id: 'cut', label: 'Video edit — Cut, Parts and Reframe panels, for exact work', glyph: 'sliders' },
];
