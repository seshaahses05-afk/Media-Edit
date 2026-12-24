// The Audio tool's right rail, like the Organizer's: the Waveform and Spectral
// views, then the side panel's parts — Sound, Fades, Edits, Save — each opened on its own; clicking the open one
// again hides the panel. Spectral also opens its view settings (frequency scale, hide quiet sounds, level).
import { iconRail } from '../../components/icon-rail.js';
import type { AudioView } from './lanes-view.js';

export type AudioPanel = 'sound' | 'fades' | 'edits' | 'save' | 'view';
type Id = AudioView | Exclude<AudioPanel, 'view'>;

export function audioRail(mode: AudioView, panel: AudioPanel | null, pickView: (m: AudioView) => void, pickPanel: (p: AudioPanel | null) => void): HTMLElement {
  return iconRail<Id>('Audio tool', [
    { id: 'waveform', label: 'Waveform view', glyph: 'wave' },
    { id: 'spectral', label: 'Spectral view', glyph: 'spectral' },
    'divider',
    { id: 'sound', label: 'Sound', glyph: 'info' },
    { id: 'fades', label: 'Fades', glyph: 'fade' },
    { id: 'edits', label: 'Edits', glyph: 'heal' },
    { id: 'save', label: 'Save', glyph: 'download' },
  ], (id) => (id === 'waveform' || id === 'spectral' ? mode === id : panel === id), (id) => {
    if (id === 'waveform') { pickView('waveform'); if (panel === 'view') pickPanel('sound'); return; }
    if (id === 'spectral') { if (mode === 'spectral' && panel === 'view') pickPanel(null); else { pickView('spectral'); pickPanel('view'); } return; }
    pickPanel(panel === id ? null : id);
  });
}
