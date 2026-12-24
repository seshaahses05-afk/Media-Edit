// The Thunglish caption window: Tamil words in Tamil letters and English words in
// English letters, 1–4 words at a time. It needs Whisper's Large model: when none is found it says so and opens the
// official model page in the browser (the app itself downloads nothing), or lets the user choose the file. Auto
// captions' window (captions-dialog.ts) is not touched.
import type { CaptionJob } from '../../../core/reel/caption-edit.js';
import type { CapWord } from '../../../core/reel/thunglish.js';
import { api } from '../../api.js';
import { openModal, toast } from '../../components/modal.js';
import { h, fill } from '../../lib/dom.js';
import { perf } from '../../lib/perf.js';

/** Below this much memory the Large model is very slow and can stop. */
const LOW_RAM_GB = 8;

/** What to caption: a reel (Reframe, Reel edit) or each ticked Cut part. `apply` returns how many captions it added. */
export interface ThunglishTarget { label: string; jobs: CaptionJob[]; apply(words: CapWord[][], n: number): number }

let onProgress: ((f: number) => void) | null = null;
let listening = false;

/** `done` runs once after captions were added (the caller records one Undo step for all of them). */
export async function openThunglish(targets: ThunglishTarget[], done?: () => void): Promise<void> {
  if (!listening) { listening = true; api.onThunglishProgress((f) => onProgress?.(f)); }
  let setup = await api.thunglishSetup(), busy = false;
  const work = targets.filter((t) => t.jobs.length);
  const words = h('select', { class: 'select', 'aria-label': 'Words at a time' },
    [1, 2, 3, 4].map((n) => h('option', { value: String(n), selected: n === setup.words }, n === 1 ? '1 word (pop)' : `${n} words`))) as HTMLSelectElement;
  const modelRow = h('div', { class: 'thg-model' });
  const bar = h('div', { class: 'cap-bar hidden' }, h('span'));
  const lowRam = h('p', { class: 'cap-warn hidden' });
  const status = h('p', { class: 'cap-status', role: 'status' });
  const make = h('button', { class: 'btn accent' }, 'Make captions') as HTMLButtonElement;
  const cancel = h('button', { class: 'btn' }, 'Cancel') as HTMLButtonElement;
  const pick = async () => {
    const r = await api.thunglishPickModel();
    if (r.error) status.textContent = r.error;
    if (r.model) { setup = { ...setup, model: r.model, modelBytes: r.modelBytes, large: !!r.large }; status.textContent = ''; render(); }
  };
  const render = () => {
    const why = !setup.ffmpeg ? 'FFmpeg is not installed (Help › FFmpeg Setup).'
      : !setup.whisper ? 'Your FFmpeg has no speech to text (whisper). Install a full FFmpeg build (Help › FFmpeg Setup).' : '';
    fill(modelRow, setup.model
      ? [h('div', { class: 'cap-row' }, h('span', null, 'Model'), h('span', { class: 'cap-model mono', title: setup.model }, setup.model.split(/[\\/]/).pop()), h('button', { class: 'btn sm', onClick: () => void pick() }, 'Choose…')),
        setup.large ? null : h('p', { class: 'cap-warn', title: 'Smaller models get Tamil words wrong. Choose ggml-large-v3-q5_0.bin (about 1.1 GB).' }, 'Tamil needs a Large model.')]
      : [h('p', { class: 'thg-need', title: 'Whisper Large v3 (free, about 1.1 GB). Leave it in Downloads (or C:\\Users\\Public\\whisper-models): Visai finds it there.' }, h('b', null, 'Speech model needed: '), h('span', { class: 'mono' }, 'ggml-large-v3-q5_0.bin')),
        h('div', { class: 'row-gap' },
          h('button', { class: 'btn sm accent', onClick: () => void api.thunglishModelPage() }, 'Open download page'),
          h('button', { class: 'btn sm', onClick: () => void api.thunglishSetup().then((s) => { setup = s; if (!s.model) status.textContent = 'Not found yet: is the download finished?'; render(); }) }, 'Look again'),
          h('button', { class: 'btn sm', onClick: () => void pick() }, 'Choose file…'))]);
    make.disabled = busy || !!why || !setup.model || !work.length;
    const ram = perf().ramGB;
    lowRam.textContent = ram && ram < LOW_RAM_GB ? `${ram} GB memory (needs ${LOW_RAM_GB} GB): may be very slow or stop.` : '';
    lowRam.classList.toggle('hidden', !lowRam.textContent);
    words.disabled = busy;
    if (why) status.textContent = why;
    else if (!work.length) status.textContent = 'There is no sound to listen to.';
  };
  const m = openModal('Thunglish caption', h('div', { class: 'cap-dialog' },
    h('label', { class: 'cap-row' }, h('span', null, 'Words'), words),
    targets.length > 1 ? h('p', { class: 'muted' }, `${work.length} part${work.length === 1 ? '' : 's'} to caption.`) : null,
    modelRow, lowRam, bar, status), () => [cancel, make], () => !busy);
  m.body.closest('.modal')?.classList.add('ai-modal');
  cancel.onclick = () => { if (busy) void api.thunglishCancel(); else m.close(); };
  make.onclick = async () => {
    busy = true; render();
    bar.classList.remove('hidden');
    const n = Number(words.value) || 1;
    let added = 0, slow = 0, missed = 0;
    const sum = { seconds: 0, pieces: 0, card: 0, chip: 0, processor: 0 };
    for (const [i, t] of work.entries()) {
      status.textContent = work.length > 1 ? `Listening to ${t.label} (${i + 1} of ${work.length})…` : 'Listening…';
      onProgress = (f) => { (bar.firstChild as HTMLElement).style.width = `${Math.round(((i + f) / work.length) * 100)}%`; };
      const r = await api.thunglishMake(t.jobs, n);
      if (r.cancelled) { if (added) done?.(); onProgress = null; busy = false; bar.classList.add('hidden'); status.textContent = added ? `Stopped. ${added} captions were added before that.` : 'Stopped. Nothing was changed.'; render(); return; }
      if (r.error || !r.words) { if (added) done?.(); onProgress = null; busy = false; bar.classList.add('hidden'); status.textContent = r.error ?? 'FFmpeg could not make captions.'; render(); return; }
      slow += r.processorPieces ?? 0;
      missed += r.missed ?? 0;
      if (r.report) for (const k of Object.keys(sum) as Array<keyof typeof sum>) sum[k] += r.report[k];
      added += t.apply(r.words, n);
    }
    onProgress = null; busy = false;
    m.close();
    if (added) done?.();
    // The speed report: how long, and what did the listening.
    const mm = `${Math.floor(sum.seconds / 60)}:${String(sum.seconds % 60).padStart(2, '0')}`;
    const ways = [sum.card ? `${sum.card} graphics card` : '', sum.chip ? `${sum.chip} second chip` : '', sum.processor ? `${sum.processor} processor` : ''].filter(Boolean).join(', ');
    const report = sum.pieces ? ` Done in ${mm} · ${sum.pieces} piece${sum.pieces === 1 ? '' : 's'}: ${ways}.` : '';
    // Short stretches heard nowhere are left without captions (the rest is kept; audit fix, 16 Nov 2026).
    const gaps = missed ? ` ${missed} short stretch${missed === 1 ? ' was' : 'es were'} too hard to hear and ${missed === 1 ? 'has' : 'have'} no captions.` : '';
    toast(added ? `${added} Thunglish captions added.${report}${gaps}` : `No speech was found.${report}${gaps}`, 6000);
    if (slow) console.log(`[thunglish] ${slow} pieces heard by the processor`);
  };
  render();
}
