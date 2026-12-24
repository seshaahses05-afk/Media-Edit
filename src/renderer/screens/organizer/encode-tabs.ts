// The Export Settings window's Video and Audio tabs: only the settings the chosen format and codec
// have. Each change goes back through `set`, which marks the preset as Custom.
import { AUDIO_CODECS, formatDef, HW_NAMES, VIDEO_CODECS, type HwEncoder } from '../../../core/encode/formats.js';
import { FPS_CHOICES, H264_LEVELS, HEVC_LEVELS, RATE_CHOICES, type AudioSettings, type EncodeSettings, type VideoSettings } from '../../../core/encode/settings.js';
import { h } from '../../lib/dom.js';
import type { SourceFacts } from './encode-state.js';

export interface TabCtx {
  s: EncodeSettings;
  facts: SourceFacts | undefined;
  hw: HwEncoder[];
  video(change: Partial<VideoSettings>): void;
  audio(change: Partial<AudioSettings>): void;
}

type Opt = [string, string];
const row = (label: string, ...control: Array<HTMLElement | null>) => h('label', { class: 'enc-row' }, h('span', null, label), ...control);
function select(label: string, value: string, opts: Opt[], pick: (v: string) => void): HTMLElement {
  return row(label, h('select', { class: 'input sm dark', 'aria-label': label, onChange: (e: Event) => pick((e.target as HTMLSelectElement).value) },
    opts.map(([v, text]) => h('option', { value: v, selected: v === value }, text))));
}
function number(label: string, value: number, lo: number, hi: number, step: number, unit: string, set: (v: number) => void, disabled = false): HTMLElement {
  return row(label, h('span', { class: 'enc-num' },
    h('input', { class: 'input sm dark mono', type: 'number', min: String(lo), max: String(hi), step: String(step), value: String(value), disabled, 'aria-label': label,
      onChange: (e: Event) => { const v = Number((e.target as HTMLInputElement).value); if (Number.isFinite(v)) set(Math.min(hi, Math.max(lo, v))); } }),
    h('span', { class: 'muted' }, unit)));
}
function check(label: string, on: boolean, set: (v: boolean) => void): HTMLElement {
  return h('label', { class: 'fp-check' }, h('input', { type: 'checkbox', checked: on, onChange: (e: Event) => set((e.target as HTMLInputElement).checked) }), label);
}
const section = (title: string, ...children: Array<HTMLElement | null>) => h('section', { class: 'enc-sec' }, h('div', { class: 'section-label' }, title), ...children);

export function videoTab(c: TabCtx): HTMLElement {
  const f = formatDef(c.s.format), v = c.s.video, codec = VIDEO_CODECS[v.codec];
  const x26x = v.codec === 'h264' || v.codec === 'hevc';
  const src = c.facts?.width ? `${c.facts.width}×${c.facts.height}` : '';
  const sized = !!(v.width || v.height);
  return h('div', { class: 'enc-tab' },
    section('Basic video settings',
      f.video.length > 1 ? select('Codec', v.codec, f.video.map((id): Opt => [id, VIDEO_CODECS[id].label]), (id) => c.video({ codec: id as VideoSettings['codec'] })) : null,
      x26x ? select('Encoding', v.hw, [['software', 'Software'], ...c.hw.map((k): Opt => [k, HW_NAMES[k as Exclude<HwEncoder, 'software'>].label])], (k) => c.video({ hw: k as HwEncoder })) : null,
      v.codec === 'dvd' ? select('TV standard', v.tv, [['pal', 'PAL (25 fps, 720×576)'], ['ntsc', 'NTSC (29.97 fps, 720×480)']], (t) => c.video({ tv: t as VideoSettings['tv'] })) : null,
      v.codec === 'dvd' ? select('Aspect', v.wide ? '16:9' : '4:3', [['16:9', '16:9'], ['4:3', '4:3']], (a) => c.video({ wide: a === '16:9' })) : null,
      v.codec !== 'dvd' && v.codec !== 'xdcam422' ? check(`Match source size${src ? ` (${src})` : ''}`, !sized, (on) => c.video(on ? { width: 0, height: 0 } : { width: c.facts?.width || 1920, height: c.facts?.height || 1080 })) : null,
      v.codec !== 'dvd' && sized ? number('Width', v.width, 0, 8192, 2, 'px', (w) => c.video({ width: w })) : null,
      v.codec !== 'dvd' && sized ? number('Height', v.height, 0, 8192, 2, 'px', (hh) => c.video({ height: hh })) : null,
      v.codec !== 'dvd' ? select('Frame rate', String(v.fps), FPS_CHOICES.map((r): Opt => [String(r), r ? `${r} fps` : `Match source${c.facts?.fps ? ` (${Math.round(c.facts.fps * 1000) / 1000})` : ''}`]), (r) => c.video({ fps: Number(r) })) : null,
      f.kind === 'video' && v.codec !== 'gif' ? select('Field order', v.field, [['progressive', 'Progressive'], ['tff', 'Upper first'], ['bff', 'Lower first']], (o) => c.video({ field: o as VideoSettings['field'] })) : null,
      x26x ? select('Profile', v.profile, v.codec === 'h264' ? [['', 'Automatic'], ['baseline', 'Baseline'], ['main', 'Main'], ['high', 'High']] : [['', 'Main'], ['main10', 'Main 10 (10-bit)']], (p) => c.video({ profile: p })) : null,
      x26x ? select('Level', v.level, (v.codec === 'h264' ? H264_LEVELS : HEVC_LEVELS).map((l): Opt => [l, l || 'Automatic']), (l) => c.video({ level: l })) : null,
      f.kind === 'sequence' ? check('Export as sequence', v.sequence, (on) => c.video({ sequence: on })) : null),
    !codec.fixedRate && f.kind === 'video' ? rateSection(c) : null,
    f.kind === 'video' && !codec.fixedRate && v.codec !== 'dvd' ? section('Advanced settings',
      check('Keyframe distance', v.keyint > 0, (on) => c.video({ keyint: on ? Math.round((c.facts?.fps || 25) * 2) : 0 })),
      v.keyint > 0 ? number('Every', v.keyint, 1, 1000, 1, 'frames', (k) => c.video({ keyint: k })) : null) : null);
}

function rateSection(c: TabCtx): HTMLElement {
  const v = c.s.video;
  const modes: Opt[] = [['quality', 'Quality'], ['cbr', 'CBR'], ['vbr1', 'VBR, 1 pass'], ...(v.hw === 'intel' || v.hw === 'amd' ? [] : [['vbr2', 'VBR, 2 pass'] as Opt])];
  return section('Bitrate settings',
    v.codec === 'dvd' ? null : select('Bitrate encoding', v.rate, modes, (m) => c.video({ rate: m as VideoSettings['rate'] })),
    v.rate === 'quality' && v.codec !== 'dvd' ? number('Quality', v.quality, 1, 100, 1, '/ 100', (q) => c.video({ quality: q })) : null,
    v.rate !== 'quality' || v.codec === 'dvd' ? number('Target bitrate', v.target, 0.1, v.codec === 'dvd' ? 9.8 : 800, 0.5, 'Mbps', (t) => c.video({ target: t, max: Math.max(v.max, t) })) : null,
    v.rate === 'vbr1' || v.rate === 'vbr2' ? number('Maximum bitrate', v.max, 0.1, 800, 0.5, 'Mbps', (m) => c.video({ max: Math.max(m, v.target) })) : null);
}

export function audioTab(c: TabCtx): HTMLElement {
  const f = formatDef(c.s.format), a = c.s.audio, ac = AUDIO_CODECS[a.codec];
  const kbps = a.codec === 'mp3' ? [96, 128, 160, 192, 256, 320] : a.codec === 'ac3' ? [128, 192, 256, 384, 448] : a.codec === 'mp2' ? [128, 192, 224, 256, 384] : [96, 128, 160, 192, 256, 320];
  return h('div', { class: 'enc-tab' },
    section('Audio format settings',
      f.audio.length > 1 ? select('Codec', a.codec, f.audio.map((id): Opt => [id, AUDIO_CODECS[id].label]), (id) => c.audio({ codec: id as AudioSettings['codec'] })) : null),
    section('Basic audio settings',
      select('Sample rate', String(a.rate), RATE_CHOICES.map((r): Opt => [String(r), r ? `${r / 1000} kHz` : 'Match source']), (r) => c.audio({ rate: Number(r) })),
      select('Channels', a.channels, [['source', 'Match source'], ['mono', 'Mono'], ['stereo', 'Stereo'], ['5.1', '5.1']], (ch) => c.audio({ channels: ch as AudioSettings['channels'] })),
      ac.pcm ? null : select('Bitrate', String(a.kbps), kbps.map((k): Opt => [String(k), `${k} kbps`]), (k) => c.audio({ kbps: Number(k) }))));
}
