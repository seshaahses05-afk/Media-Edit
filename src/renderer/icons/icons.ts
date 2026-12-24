// Our own simple line icons (drawn for this app, from the approved design).
// Each icon is the inner SVG of a 24×24 box.

const STROKE: Record<string, string> = {
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  sliders: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
  back: '<path d="M15 18l-6-6 6-6"/>',
  forward: '<path d="M9 6l6 6-6 6"/>',
  up: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  thumbs: '<rect x="3" y="4" width="11" height="7" rx="1"/><rect x="16" y="4" width="5" height="7" rx="1"/><rect x="3" y="14" width="6" height="6" rx="1"/><rect x="11" y="14" width="10" height="6" rx="1"/>',
  details: '<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M3 9h18M3 14h18M9 4v16"/>',
  list: '<path d="M9 6h12M9 12h12M9 18h12"/><rect x="3" y="5" width="2" height="2"/><rect x="3" y="11" width="2" height="2"/><rect x="3" y="17" width="2" height="2"/>',
  multicam: '<rect x="3" y="4" width="8" height="7" rx="1"/><rect x="13" y="4" width="8" height="7" rx="1"/><rect x="3" y="13" width="18" height="7" rx="1"/>',
  convert: '<path d="M4 7h14l-3-3M20 17H6l3 3"/>',
  chevDown: '<path d="M6 9l6 6 6-6"/>',
  chevRight: '<path d="M9 6l6 6-6 6"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  drive: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 14h.01M11 14h6"/>',
  heart: '<path d="M12 20s-7-4.4-9-8.6C1.6 8.2 3.6 5 6.8 5c2 0 3.4 1.1 5.2 3 1.8-1.9 3.2-3 5.2-3 3.2 0 5.2 3.2 3.8 6.4C19 15.6 12 20 12 20z"/>',
  notes: '<path d="M5 4h14v16H5z"/><path d="M9 9h6M9 13h6M9 17h3"/>',
  filter: '<path d="M4 5h16l-6 8v6l-4-2v-4z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  video: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 5v14M17 5v14M3 9h4M3 15h4M17 9h4M17 15h4"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>',
  audio: '<path d="M9 18V6l10-2v12"/><circle cx="6" cy="18" r="3"/><circle cx="16" cy="16" r="3"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  edit: '<path d="M4 20h4L20 8l-4-4L4 16z"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  star: '<path d="M12 3l2.8 5.8 6.2.8-4.5 4.4 1.1 6.2-5.6-2.9-5.6 2.9 1.1-6.2L3 9.6l6.2-.8z"/>',
  muted: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M17 9l4 6M21 9l-4 6"/>',
  speaker: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11"/>',
  rotate: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  unlock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.5-2"/>',
  chevLeft: '<path d="M15 6l-6 6 6 6"/>',
  transition: '<rect x="3" y="6" width="11" height="12" rx="2"/><rect x="10" y="6" width="11" height="12" rx="2" stroke-dasharray="2.5 2"/><path d="M13 12h4M15.5 10l2 2-2 2"/>',
  captions: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M10.5 10a2.2 2.2 0 1 0 0 4M17 10a2.2 2.2 0 1 0 0 4"/>',
  animation: '<circle cx="14.5" cy="12" r="5.5"/><path d="M2.5 8.5h5M2 12h4.5M2.5 15.5h5"/>',
  split: '<path d="M12 3v18"/><path d="M8 8l-4 4 4 4"/><path d="M16 8l4 4-4 4"/>',
  speed: '<path d="M4 16a8 8 0 1 1 16 0"/><path d="M12 16l4-5"/><circle cx="12" cy="16" r="1"/>',
  look: '<circle cx="12" cy="12" r="8"/><path d="M12 4v16"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" stroke="none"/>',
  reel: '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M10 9l4 3-4 3z"/>',
  // Reframe: a frame with its corner handles and a smaller picture inside it.
  reframe: '<path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4"/><rect x="8" y="8" width="8" height="8" rx="1"/>',
  eye: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.5"/>',
  eyeOff: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><path d="M4 4l16 16"/>',
  camera: '<path d="M3 7h12v10H3z"/><path d="M15 10l6-3v10l-6-3z"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
  redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/>',
  folderOpen: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1H7l-4 9z"/><path d="M3 19l4-9h15l-4 9z"/>',
  snapshot: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  zoomIn: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4M11 8v6M8 11h6"/>',
  zoomOut: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4M8 11h6"/>',
  zoomSel: '<path d="M4 7V4h3M17 4h3v3M20 17v3h-3M7 20H4v-3"/><path d="M9 12h6M9 9v6M15 9v6"/>',
  zoomFull: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
  loop: '<path d="M17 3l3 3-3 3"/><path d="M4 11V9a3 3 0 0 1 3-3h13"/><path d="M7 21l-3-3 3-3"/><path d="M20 13v2a3 3 0 0 1-3 3H4"/>',
  home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
  monitor: '<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M9 20h6M12 16v4"/>',
  document: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5"/><path d="M5 20h14"/>',
  pin: '<path d="M9 4h6l-1 6 3 3H7l3-3z"/><path d="M12 13v7"/>',
  network: '<rect x="3" y="4" width="18" height="9" rx="2"/><path d="M7 9h.01M12 13v4M5 20h14M12 17v3"/>',
  file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>',
  bookmark: '<path d="M6 3h12v18l-6-4-6 4z"/>',
  // Split into parts: a video in equal parts, each marked.
  splitParts: '<rect x="2" y="8" width="6" height="9" rx="1"/><rect x="9" y="8" width="6" height="9" rx="1"/><rect x="16" y="8" width="6" height="9" rx="1"/><path d="M5 4.5v1.5M12 4.5v1.5M19 4.5v1.5"/>',
  scissors: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8.6 7.6L20 18M8.6 16.4L20 6"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M5 20h14"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  sortArrows: '<path d="M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4"/>',
  noteLines: '<path d="M6 3h9l4 4v14H6z"/><path d="M9 11h7M9 15h7M9 7h4"/>',
  marquee: '<rect x="4" y="5" width="16" height="14" rx="1" stroke-dasharray="3 2.2"/>',
  lasso: '<ellipse cx="12.5" cy="9.5" rx="8" ry="5.5" stroke-dasharray="3 2.2"/><path d="M7 13.5c-1.6 1.6-.8 3.5 1.2 3.5 1.6 0 2 1.7.8 3.5"/>',
  brush: '<path d="M14 4.5l5.5 5.5-7.5 7.5-5.5-5.5z"/><path d="M6.4 12.2c-2.2.6-2.9 3.3-3.4 7.8 4.4-.4 7.1-1.2 7.8-3.4"/>',
  heal: '<rect x="2.8" y="8.4" width="18.4" height="7.2" rx="3.6" transform="rotate(-45 12 12)"/><path d="M10.6 10.6h.01M13.4 13.4h.01M10.6 13.4h.01M13.4 10.6h.01"/>',
  // Scene split, drawn for this app: a film strip cut in two.
  scenes: '<rect x="3" y="6" width="7.5" height="12" rx="1.2"/><rect x="13.5" y="6" width="7.5" height="12" rx="1.2"/><path d="M12 3.5v17" stroke-dasharray="2 2"/>',
  shotsToClips: '<path d="M3 6h9M3 12h9M3 18h6"/><path d="M14 15l4 4 4-4M18 19V8"/>',
  // Markers and Snapshot all, drawn for this app: a marker pin; a picture with others behind it.
  marker: '<path d="M7 4h10v9.5L12 19l-5-5.5z"/>',
  snapshots: '<rect x="7" y="8.5" width="14" height="11" rx="2"/><circle cx="14" cy="14" r="2.6"/><path d="M3.5 15.5V7a2.5 2.5 0 0 1 2.5-2.5h11"/>',
  // Culling problems on tiles, drawn for this app.
  issueBlur: '<circle cx="12" cy="12" r="7" stroke-dasharray="2 2.2"/><circle cx="12" cy="12" r="2.5"/>',
  issueShaky: '<path d="M3 12l3-5 3 10 3-10 3 10 3-10 3 5"/>',
  issueDark: '<path d="M19 14.5A7.5 7.5 0 1 1 9.5 5a6 6 0 0 0 9.5 9.5z"/>',
  issueBright: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/>',
  issueBlack: '<rect x="5" y="5" width="14" height="14" rx="2" fill="currentColor"/>',
  issueFrozen: '<path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9"/><path d="M9.5 4.5L12 7l2.5-2.5M9.5 19.5L12 17l2.5 2.5"/>',
  hideRejected: '<path d="M3 12s3.5-6 9-6c2 0 3.7.8 5 1.8M21 12s-3.5 6-9 6c-2 0-3.7-.8-5-1.8"/><path d="M4 20L20 4"/>',
  // The preview's icon bar, drawn for this app.
  markIn: '<path d="M11 4H7v16h4"/>',
  markOut: '<path d="M13 4h4v16h-4"/>',
  // Clear In and Out: both brackets with a cross between them.
  clearInOut: '<path d="M7 4H4v16h3M17 4h3v16h-3"/><path d="M10 10l4 4M14 10l-4 4"/>',
  goIn: '<path d="M8 5H5v14h3"/><path d="M20 12H10.5M14 8.5L10.5 12l3.5 3.5"/>',
  goOut: '<path d="M16 5h3v14h-3"/><path d="M4 12h9.5M10 8.5l3.5 3.5-3.5 3.5"/>',
  addPart: '<rect x="3" y="7" width="12" height="10" rx="1.5"/><path d="M19.5 9v6M16.5 12h6"/>',
  keyAdd: '<path d="M9 5l5 7-5 7-5-7z"/><path d="M18.5 9v6M15.5 12h6"/>',
  loopAB: '<path d="M4 12a5 5 0 0 1 5-5h8"/><path d="M14.5 4.5L17 7l-2.5 2.5"/><path d="M20 12a5 5 0 0 1-5 5H7"/><path d="M9.5 19.5L7 17l2.5-2.5"/>',
  // Timeline tools, drawn for this app.
  pointer: '<path d="M6 3l12 9.5-5.2.8 2.9 6.2-2.4 1.1-2.9-6.2L6 18.5z"/>',
  trackFwd: '<path d="M3 6h3M3 12h3M3 18h3"/><rect x="9" y="4" width="12" height="16" rx="1.5" stroke-dasharray="2.5 2"/><path d="M12 12h6M16 9.5l2.5 2.5-2.5 2.5"/>',
  ripple: '<path d="M4 5v14"/><rect x="8" y="8" width="12" height="8" rx="1"/><path d="M11 12h6M15 10l2 2-2 2"/>',
  razor: '<path d="M7 21l4-9"/><path d="M11 12l6.5-8.5 3 2-6.5 8.5z"/><path d="M14 9.5l2 1.4"/>',
  slip: '<rect x="7" y="6" width="10" height="12" rx="1"/><path d="M2.5 12h3M18.5 12h3M4 10.5L2.5 12 4 13.5M20 10.5l1.5 1.5-1.5 1.5"/>',
  pen: '<path d="M4 20l4.5-1L19 8.5 15.5 5 5 15.5z"/><path d="M13.5 7l3.5 3.5"/><circle cx="7" cy="17" r="0.8"/>',
  typeT: '<path d="M5 7V4.5h14V7M12 4.5v15M9 19.5h6"/>',
  shapes: '<rect x="3" y="11" width="9" height="9" rx="1"/><circle cx="16" cy="8" r="5"/>',
  hand: '<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V12"/><path d="M11 11.5v-7a1.5 1.5 0 0 1 3 0V12"/><path d="M14 6.5a1.5 1.5 0 0 1 3 0V13"/><path d="M17 9.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-1.5a6 6 0 0 1-4.6-2.2L4.5 14.6a1.6 1.6 0 0 1 2.4-2.1L8 13.6"/>',
  timeSel: '<path d="M9 4h6M9 20h6M12 4v16"/><path d="M4 9l-2 3 2 3M20 9l2 3-2 3"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  cullCheck: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 15l3-4 2.5 2.5L17 8"/><circle cx="17" cy="8" r="0.6"/>',
  // Audio tool rail: waveform view, spectral view (frequency bands), fades (a rising ramp and a falling one).
  wave: '<path d="M3 12h2M7 8v8M11 5v14M15 9v6M19 7v10M21 12h0"/>',
  // Remove silence: sound on both sides of a flat, silent gap.
  silence: '<path d="M3 10v4M6 7v10M9 9v6M15 9v6M18 7v10M21 10v4"/><path d="M11 12h2"/>',
  spectral: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M3 14h18" stroke-dasharray="2 2"/><path d="M7 18l3-6 3 3 4-8"/>',
  fade: '<path d="M3 19L9 7h6l6 12"/><path d="M3 19h18"/>',
  // Export queue toolbar: remove, and add an output (settings lines with a plus).
  minus: '<path d="M5 12h14"/>',
  addOutput: '<path d="M4 6h10M4 12h7M4 18h7"/><circle cx="17" cy="6" r="2"/><path d="M17 12v8M13 16h8"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
};

const FILL: Record<string, string> = {
  play: '<path d="M8 5l11 7-11 7z"/>',
  stop: '<path d="M6 6h12v12H6z"/>',
  toStart: '<path d="M5 5h2v14H5zM19 5v14L8 12z"/>',
  toEnd: '<path d="M17 5h2v14h-2zM5 5v14l11-7z"/>',
  rewind: '<path d="M11 6v12L3 12zM20 6v12l-8-6z"/>',
  ffwd: '<path d="M13 6v12l8-6zM4 6v12l8-6z"/>',
  pause: '<path d="M6 5h4v14H6zM14 5h4v14h-4z"/>',
  stepBack: '<path d="M6 5h2v14H6zM20 5v14L9 12z"/>',
  stepFwd: '<path d="M16 5h2v14h-2zM4 5v14l11-7z"/>',
  /** Snapping: a magnet. */
  magnet: '<path d="M6 4v7a6 6 0 0 0 12 0V4"/><path d="M6 4h4v7a2 2 0 0 0 4 0V4h4"/><path d="M6 8h4M14 8h4"/>',
  heartFill: '<path d="M12 20s-7-4.4-9-8.6C1.6 8.2 3.6 5 6.8 5c2 0 3.4 1.1 5.2 3 1.8-1.9 3.2-3 5.2-3 3.2 0 5.2 3.2 3.8 6.4C19 15.6 12 20 12 20z"/>',
};

export type IconName = keyof typeof STROKE | keyof typeof FILL;

export function icon(name: IconName, size = 16, opts: { stroke?: number; fill?: string; color?: string } = {}): SVGSVGElement {
  const tpl = document.createElement('template');
  const isFill = name in FILL;
  const body = isFill ? FILL[name] : STROKE[name];
  const paint = isFill
    ? `fill="currentColor"`
    : `fill="${opts.fill ?? 'none'}" stroke="currentColor" stroke-width="${opts.stroke ?? 1.8}" stroke-linecap="round" stroke-linejoin="round"`;
  tpl.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 24 24" ${paint} aria-hidden="true">${body}</svg>`;
  const svg = tpl.content.firstElementChild as SVGSVGElement;
  if (opts.color) svg.style.color = opts.color;
  return svg;
}

export const FOLDER_COLOR = '#E3B341';

/**
 * A solid, two-tone folder (our own drawing): a darker back with a tab and a lighter front.
 * `size` is the width; the folder is a little wider than tall.
 */
export function folderIcon(size = 16): SVGSVGElement {
  const tpl = document.createElement('template');
  tpl.innerHTML = `<svg width="${size}" height="${Math.round(size * 0.82)}" viewBox="0 0 48 40" aria-hidden="true">` +
    '<path d="M2 6.5A3.5 3.5 0 0 1 5.5 3H17l4.5 4.5h21A3.5 3.5 0 0 1 46 11v24.5a3.5 3.5 0 0 1-3.5 3.5h-37A3.5 3.5 0 0 1 2 35.5z" fill="#D9982B"/>' +
    '<path d="M2 14.5A3.5 3.5 0 0 1 5.5 11h37a3.5 3.5 0 0 1 3.5 3.5v21a3.5 3.5 0 0 1-3.5 3.5h-37A3.5 3.5 0 0 1 2 35.5z" fill="#F4BE4F"/>' +
    '<path d="M5.5 11h37a3.5 3.5 0 0 1 3.5 3.5v1H2v-1A3.5 3.5 0 0 1 5.5 11z" fill="#FAD47E"/>' +
    '</svg>';
  return tpl.content.firstElementChild as SVGSVGElement;
}

export function kindIcon(kind: 'video' | 'image' | 'audio' | 'other' | 'folder', size = 16): SVGSVGElement {
  if (kind === 'folder') return folderIcon(size);
  return icon(kind === 'other' ? 'file' : kind, size, { stroke: 1.6 });
}
