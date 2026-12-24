// Caption & export all: one window (language, Translate to English, caption
// style), then every ticked Cut part in turn — listened to by the user's FFmpeg (unless it already has captions,
// which are kept), captioned in that style, and added to the export queue. Without `exportPart` it is Cut's Auto
// captions: the same, with nothing exported.
import { CAPTION_LANGS } from '../../../core/reel/captions.js';
import { captionJobs, withCaptions } from '../../../core/reel/caption-edit.js';
import type { seqSounds } from '../../../core/edit/seq-out.js';
import { settleRows } from '../../../core/reel/rows.js';
import { TEXT_PRESETS } from '../../../core/reel/text-styles.js';
import { api } from '../../api.js';
import { openModal } from '../../components/modal.js';
import { h } from '../../lib/dom.js';
import { saveToRow } from '../../lib/save-folder.js';
import type { ReelState } from './reel-actions.js';
import { applyPreset, pcFonts } from './reel-text.js';

export interface BatchHost<P> {
  parts(): P[];
  label(p: P): string;
  reel(p: P): ReelState;
  setReel(p: P, r: ReelState): void;
  source(): string;
  sourceHasSound(): boolean;
  /** The timeline's sounds: the video's parts listen to what plays there. */
  sounds(): ReturnType<typeof seqSounds>;
  /** Adds the part to the export queue; the reason when it could not. None: captions only. */
  exportPart?(p: P): Promise<string | null>;
  /** The original's folder (where files go when Save to is next to the original). */
  sourceFolder(): string;
}

let onProgress: ((f: number) => void) | null = null;
let listening = false;

export async function captionAndExportAll<P>(host: BatchHost<P>): Promise<void> {
  if (!listening) { listening = true; api.onCaptionsProgress((f) => onProgress?.(f)); }
  const [setup, fonts] = await Promise.all([api.captionsSetup(), pcFonts()]);
  const parts = host.parts(), has = (p: P) => host.reel(p).texts.some((t) => t.caption);
  const toListen = parts.filter((p) => !has(p)).length;
  const lang = h('select', { class: 'select', 'aria-label': 'Language' },
    CAPTION_LANGS.map(([code, n]) => h('option', { value: code, selected: code === setup.language }, n))) as HTMLSelectElement;
  const translate = h('input', { type: 'checkbox', checked: setup.translate }) as HTMLInputElement;
  const style = h('select', { class: 'select', 'aria-label': 'Caption style' },
    TEXT_PRESETS.map((p) => h('option', { value: p.id, selected: p.id === 'subtitle' }, p.name))) as HTMLSelectElement;
  const rows = parts.map((p) => h('li', null, host.label(p), h('span', { class: 'muted' }, has(p) ? ' — has captions (kept)' : '')));
  const bar = h('div', { class: 'cap-bar hidden' }, h('span'));
  const status = h('p', { class: 'cap-status', role: 'status' });
  const start = h('button', { class: 'btn accent' }, 'Start') as HTMLButtonElement;
  const cancel = h('button', { class: 'btn' }, 'Cancel') as HTMLButtonElement;
  const why = !toListen ? '' : !setup.ffmpeg ? 'FFmpeg is not installed (Help › FFmpeg Setup).'
    : !setup.whisper ? 'Your FFmpeg has no speech to text (whisper). Install a full FFmpeg build (Help › FFmpeg Setup).'
      : !setup.model ? 'Choose a Whisper model first (Text › Auto captions › Choose model…).' : '';
  status.textContent = why || `${parts.length} part${parts.length === 1 ? '' : 's'} · ${toListen} to listen to · ${parts.length - toListen} kept`;
  start.disabled = !!why || !parts.length;
  const exporting = !!host.exportPart;
  const m = openModal(exporting ? 'Caption & export all' : 'Auto captions · ticked parts', h('div', { class: 'cap-dialog' },
    h('label', { class: 'cap-row' }, h('span', null, 'Language'), lang),
    h('label', { class: 'cap-check' }, translate, h('span', null, 'Translate to English')),
    h('label', { class: 'cap-row' }, h('span', null, 'Style'), style),
    exporting ? saveToRow(host.sourceFolder()) : null,
    h('ol', { class: 'cap-batch-list' }, rows), bar, status), () => [cancel, start], () => !running);
  let running = false, stop = false;
  cancel.onclick = () => { if (running) { stop = true; void api.captionsCancel(); } else m.close(); };
  start.onclick = async () => {
    running = true;
    start.disabled = true;
    for (const c of [lang, translate, style]) c.disabled = true;
    bar.classList.remove('hidden');
    const preset = TEXT_PRESETS.find((p) => p.id === style.value)!, font = fonts.includes('Segoe UI') ? 'Segoe UI' : fonts[0];
    const n = { captioned: 0, kept: 0, silent: 0, queued: 0, failed: 0 };
    for (const [i, p] of parts.entries()) {
      if (stop) break;
      const mark = (text: string) => { rows[i].lastChild!.textContent = ` — ${text}`; };
      onProgress = (f) => { (bar.firstChild as HTMLElement).style.width = `${Math.round(((i + f) / parts.length) * 100)}%`; };
      if (has(p)) { n.kept++; }
      else {
        mark('listening…');
        status.textContent = `Listening to part ${i + 1} of ${parts.length}…`;
        const reel = host.reel(p), { jobs, index } = captionJobs(reel.parts, host.source(), host.sourceHasSound(), host.sounds());
        const r = jobs.length ? await api.captionsMake(jobs, lang.value, translate.checked) : { srt: [] as string[] };
        if (r.cancelled || stop) { mark('stopped'); break; }
        if (r.error || !r.srt) { mark(r.error ?? 'could not listen'); n.failed++; continue; }
        const made = withCaptions(reel.texts, reel.parts, r.srt, index, font);
        if (made.added.length) {
          // The new captions get their row: one row of their own over the video.
          const next = { ...reel, texts: made.texts.map((t) => (t.caption ? { ...t, ...applyPreset(preset) } : t)) };
          host.setReel(p, { ...next, ...settleRows(next) });
          n.captioned++;
        } else n.silent++;
      }
      if (!host.exportPart) { mark(has(p) ? 'has captions' : 'no speech'); continue; }
      mark('adding to the export queue…');
      const err = await host.exportPart(p);
      if (err) { mark(err); n.failed++; } else { mark('in the export queue'); n.queued++; }
    }
    onProgress = null;
    running = false;
    (bar.firstChild as HTMLElement).style.width = '100%';
    status.textContent = `${stop ? 'Stopped. ' : ''}${n.captioned} captioned · ${n.kept} kept · ${n.silent} no speech${exporting ? ` · ${n.queued} in the export queue` : ''}${n.failed ? ` · ${n.failed} failed` : ''}`;
    cancel.textContent = 'Close';
  };
}
