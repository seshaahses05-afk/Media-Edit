// The Export Settings window, opened from an output in the Export page's queue: the source on the
// left; on the right the format, preset (built-in and the user's own: save, delete), output name, what to export,
// a summary, the Video and Audio tabs and the estimated file size. OK keeps the changes, Cancel or Esc drops them.
import { FORMATS, formatDef, type FormatId } from '../../../core/encode/formats.js';
import { firstPreset } from '../../../core/encode/presets.js';
import { describeEncode, type EncodeSettings } from '../../../core/encode/settings.js';
import { estimateBytes, outputShape, sizeText } from '../../../core/encode/size.js';
import type { FileEntry } from '../../../shared/types.js';
import { api } from '../../api.js';
import { openModal, toast } from '../../components/modal.js';
import { icon } from '../../icons/icons.js';
import { fill, h } from '../../lib/dom.js';
import { deleteOwnPreset, factsOf, hwEncoders, isOwnPreset, knownFacts, presetMenu, saveOwnPreset, type Output } from './encode-state.js';
import { audioTab, videoTab } from './encode-tabs.js';

type Tab = 'video' | 'audio';

export function openEncodeSettings(file: FileEntry, out: Output, done: (o: Output) => void): void {
  let s: EncodeSettings = structuredClone(out.settings), name = out.name, tab: Tab = formatDef(s.format).kind === 'audio' ? 'audio' : 'video';
  let hw: Awaited<ReturnType<typeof hwEncoders>> = [];
  const right = h('div', { class: 'enc-right' });
  const foot = h('div', { class: 'enc-foot' });
  const media = file.kind === 'audio'
    ? h('audio', { controls: true, preload: 'metadata', src: api.mediaUrl(file.path) })
    : h('video', { class: 'enc-video', controls: true, preload: 'metadata', src: api.mediaUrl(file.path) });
  const win = h('div', { class: 'enc-win', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Export Settings' },
    h('header', { class: 'enc-head' }, h('h2', null, 'Export Settings'), h('span', { class: 'muted ell' }, file.name),
      h('button', { class: 'icon-btn sm', 'aria-label': 'Close', title: 'Cancel (Esc)', onClick: () => close() }, icon('x', 14))),
    h('div', { class: 'enc-body' }, h('div', { class: 'enc-left' }, media), right), foot);
  const backdrop = h('div', { class: 'modal-backdrop' }, win);
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && document.querySelectorAll('.modal-backdrop').length === 1) { e.stopPropagation(); close(); } };
  const close = (keep = false) => {
    (media as HTMLMediaElement).pause();
    backdrop.remove();
    document.removeEventListener('keydown', onKey, true);
    if (keep) done({ ...out, settings: s, name: name.trim() || out.name });
  };
  document.addEventListener('keydown', onKey, true);
  document.body.append(backdrop);

  const custom = (next: EncodeSettings) => { s = { ...next, preset: 'Custom' }; draw(); };
  const pickFormat = (id: FormatId) => { s = firstPreset(id); tab = formatDef(id).kind === 'audio' ? 'audio' : 'video'; draw(); };
  const pickPreset = (p: string) => { const found = presetMenu(s.format).find((x) => x.preset === p); if (found) { s = structuredClone(found); draw(); } };

  const draw = () => {
    const f = formatDef(s.format), facts = knownFacts(file.path);
    const presets = presetMenu(s.format), own = isOwnPreset(s);
    const shape = facts && f.kind !== 'audio' ? outputShape(s, facts) : null;
    const bytes = facts ? estimateBytes(s, facts, facts.seconds) : null;
    const tabs: Tab[] = [...(f.kind !== 'audio' ? ['video' as Tab] : []), ...(f.audio.length && f.kind !== 'sequence' ? ['audio' as Tab] : [])];
    if (!tabs.includes(tab)) tab = tabs[0];
    const ctx = { s, facts, hw, video: (c: object) => custom({ ...s, video: { ...s.video, ...c } }), audio: (c: object) => custom({ ...s, audio: { ...s.audio, ...c } }) };
    fill(right,
      h('section', { class: 'enc-box' },
        h('div', { class: 'section-label' }, 'Export settings'),
        h('label', { class: 'enc-row' }, h('span', null, 'Format'), h('select', { class: 'input sm dark', 'aria-label': 'Format', onChange: (e: Event) => pickFormat((e.target as HTMLSelectElement).value as FormatId) },
          FORMATS.map((x) => h('option', { value: x.id, selected: x.id === s.format }, x.label)))),
        h('div', { class: 'enc-row' }, h('span', null, 'Preset'),
          h('select', { class: 'input sm dark', 'aria-label': 'Preset', onChange: (e: Event) => pickPreset((e.target as HTMLSelectElement).value) },
            s.preset === 'Custom' ? h('option', { value: 'Custom', selected: true }, 'Custom') : null,
            presets.map((p) => h('option', { value: p.preset, selected: p.preset === s.preset }, p.preset))),
          h('button', { class: 'icon-btn sm', 'aria-label': 'Save preset', title: 'Save preset', onClick: () => askPresetName(s, (p) => { s = p; draw(); }) }, icon('download', 14)),
          h('button', { class: 'icon-btn sm', 'aria-label': 'Delete preset', title: 'Delete preset', disabled: !own, onClick: () => { deleteOwnPreset(s.format, s.preset); s = { ...s, preset: 'Custom' }; draw(); } }, icon('trash', 14))),
        h('label', { class: 'enc-row' }, h('span', null, 'Output name'),
          h('span', { class: 'enc-name' }, h('input', { class: 'input sm dark', value: name, 'aria-label': 'Output name', onInput: (e: Event) => { name = (e.target as HTMLInputElement).value; } }),
            h('span', { class: 'mono muted' }, f.kind === 'sequence' && s.video.sequence ? `/ ${name}_000000${f.ext}` : f.ext))),
        h('div', { class: 'enc-checks' },
          f.kind !== 'audio' ? h('label', { class: 'fp-check' }, h('input', { type: 'checkbox', checked: s.exportVideo, onChange: (e: Event) => custom({ ...s, exportVideo: (e.target as HTMLInputElement).checked }) }), 'Export video') : null,
          f.audio.length && f.kind !== 'sequence' ? h('label', { class: 'fp-check' }, h('input', { type: 'checkbox', checked: s.exportAudio, onChange: (e: Event) => custom({ ...s, exportAudio: (e.target as HTMLInputElement).checked }) }), 'Export audio') : null),
        h('div', { class: 'enc-summary' },
          h('b', null, 'Output'), h('span', null, `${describeEncode(s)}${shape && !(s.video.width && s.video.height) ? ` · ${shape.w}×${shape.h}` : ''}${shape && !s.video.fps ? ` · ${Math.round(shape.fps * 1000) / 1000} fps` : ''}`),
          h('b', null, 'Source'), h('span', null, facts ? [facts.width ? `${facts.width}×${facts.height}` : '', facts.fps ? `${Math.round(facts.fps * 1000) / 1000} fps` : '', facts.codec ?? '', facts.seconds ? `${facts.seconds.toFixed(1)} s` : '', facts.hasAudio ? 'sound' : 'no sound'].filter(Boolean).join(' · ') : '…'))),
      tabs.length > 1 ? h('div', { class: 'enc-tabs vt-tabs', role: 'tablist' }, tabs.map((t) => h('button', { role: 'tab', 'aria-selected': String(t === tab), onClick: () => { tab = t; draw(); } }, t === 'video' ? 'Video' : 'Audio'))) : null,
      tab === 'video' ? videoTab(ctx) : audioTab(ctx));
    fill(foot,
      h('span', { class: 'muted' }, 'Estimated file size'), h('b', { class: 'mono' }, sizeText(bytes)),
      h('span', { class: 'spacer' }),
      h('button', { class: 'btn', onClick: () => close() }, 'Cancel'),
      h('button', { class: 'btn accent', onClick: () => close(true) }, 'OK'));
  };
  draw();
  void factsOf(file).then(draw);
  void hwEncoders().then((list) => { hw = list; draw(); });
}

/** Asks for a name and saves the settings as the user's own preset. */
function askPresetName(s: EncodeSettings, saved: (p: EncodeSettings) => void): void {
  const input = h('input', { class: 'input dark', value: s.preset === 'Custom' ? '' : `${s.preset} (own)`, 'aria-label': 'Preset name' }) as HTMLInputElement;
  openModal('Save preset', input, (close) => [
    h('button', { class: 'btn', onClick: close }, 'Cancel'),
    h('button', { class: 'btn accent', onClick: () => {
      const n = input.value.trim();
      if (!n || n === 'Custom') { toast('Type a name for the preset.', 2000); return; }
      saved(saveOwnPreset(s, n.slice(0, 80)));
      close();
    } }, 'Save'),
  ]);
}
