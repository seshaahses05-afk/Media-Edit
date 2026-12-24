// The Auto captions window: language, Translate to English, the Whisper model
// file, and Make captions with progress and Cancel. The listening is done by the user's FFmpeg (main process).
import { CAPTION_LANGS } from '../../../core/reel/captions.js';
import type { CaptionJob } from '../../../core/reel/caption-edit.js';
import { api } from '../../api.js';
import { openModal } from '../../components/modal.js';
import { h } from '../../lib/dom.js';
import { perf } from '../../lib/perf.js';
import { modelTooBig } from '../../../core/perf/light.js';

let onProgress: ((f: number) => void) | null = null;
let listening = false;

/** Opens the window; `apply` gets the SRT text of each part when captions were made. */
export async function openCaptionsDialog(jobs: CaptionJob[], apply: (srt: string[]) => void): Promise<void> {
  if (!listening) { listening = true; api.onCaptionsProgress((f) => onProgress?.(f)); }
  const setup = await api.captionsSetup();
  let model = setup.model, modelBytes = setup.modelBytes, busy = false;
  // On a PC with little memory: a model too big for it is named, with the lighter Base model.
  const warn = h('p', { class: 'cap-warn hidden' });
  const status = h('p', { class: 'cap-status', role: 'status' });
  const bar = h('div', { class: 'cap-bar hidden' }, h('span'));
  const lang = h('select', { class: 'select', 'aria-label': 'Language' },
    CAPTION_LANGS.map(([code, name]) => h('option', { value: code, selected: code === setup.language }, name))) as HTMLSelectElement;
  const translate = h('input', { type: 'checkbox', checked: setup.translate }) as HTMLInputElement;
  const modelName = h('span', { class: 'cap-model mono', title: model ?? '' }, model ? model.split(/[\\/]/).pop() : 'No model chosen');
  const pick = h('button', { class: 'btn sm', onClick: async () => {
    const r = await api.captionsPickModel();
    if (r.error) status.textContent = r.error;
    if (r.model) { model = r.model; modelBytes = r.modelBytes; modelName.textContent = r.model.split(/[\\/]/).pop() ?? r.model; modelName.title = r.model; status.textContent = ''; refresh(); }
  } }, 'Choose model…');
  const make = h('button', { class: 'btn accent' }, 'Make captions') as HTMLButtonElement;
  const cancel = h('button', { class: 'btn' }, 'Cancel') as HTMLButtonElement;
  const why = !setup.ffmpeg ? 'FFmpeg is not installed (Help › FFmpeg Setup).'
    : !setup.whisper ? 'Your FFmpeg has no speech to text (whisper). Install a full FFmpeg build (Help › FFmpeg Setup).' : '';
  const refresh = () => {
    make.disabled = busy || !!why || !model || !jobs.length;
    for (const c of [lang, translate, pick]) (c as HTMLInputElement).disabled = busy;
    const pc = perf(), big = !!modelBytes && modelTooBig(modelBytes, pc.ramGB * 1024 ** 3);
    warn.textContent = big ? `Model may be too big for ${pc.ramGB} GB memory.` : '';
    warn.title = big ? 'It can be very slow or stop. The Base model (ggml-base.bin) is lighter.' : '';
    warn.classList.toggle('hidden', !big);
    if (why) status.textContent = why;
    else if (!jobs.length) status.textContent = 'This reel has no sound to listen to.';
  };
  const m = openModal('Auto captions', h('div', { class: 'cap-dialog' },
    h('label', { class: 'cap-row' }, h('span', null, 'Language'), lang),
    h('label', { class: 'cap-check' }, translate, h('span', null, 'Translate to English')),
    h('div', { class: 'cap-row' }, h('span', null, 'Model'), modelName, pick),
    warn, bar, status), () => [cancel, make], () => !busy);
  cancel.onclick = () => { if (busy) void api.captionsCancel(); else m.close(); };
  make.onclick = async () => {
    busy = true; refresh();
    bar.classList.remove('hidden');
    status.textContent = 'Listening…';
    onProgress = (f) => { (bar.firstChild as HTMLElement).style.width = `${Math.round(f * 100)}%`; };
    const r = await api.captionsMake(jobs, lang.value, translate.checked);
    onProgress = null; busy = false;
    bar.classList.add('hidden');
    if (r.cancelled) { status.textContent = 'Stopped.'; refresh(); return; }
    if (r.error || !r.srt) { status.textContent = r.error ?? 'FFmpeg could not make captions.'; refresh(); return; }
    // Put only on what this window was opened for: it cannot be closed while listening, but check all the same.
    if (!document.body.contains(m.body)) return;
    m.close();
    apply(r.srt);
  };
  refresh();
}
