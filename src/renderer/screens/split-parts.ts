// Split into parts: a long video cut into equal parts for Reels, in order, saved in
// a "<video> - parts" folder next to it as <video>_Part_01, _Part_02… through the export queue. Optional Reel layout:
// the whole picture fitted into 9:16 (no crop), the space above and below blurred, black or white, a title on top
// and "Part {part} of {total}" at the bottom of every part. Set once: the choices are remembered for the next video.
// Fast cuts copy (no quality loss, cuts on keyframes); Exact and the Reel layout re-encode at high quality.
import { api } from '../api.js';
import { openModal, toast } from '../components/modal.js';
import { h, fill } from '../lib/dom.js';
import { ffmpeg } from '../lib/ffmpeg-state.js';
import { openFfmpegSetup } from './settings/ffmpeg-setup.js';
import { SPLIT_LENGTHS, clockText, parseLength, partFileName, partText, splitPlan, type LastPart, type SplitPart } from '../../core/media/split-parts.js';
import type { ExportRequest } from '../../shared/types.js';
import { drawSplitFrame as drawFrame, loadSplitPrefs as loadPrefs, saveSplitPrefs as savePrefs, splitReframe, splitTextOverlay, splitTextPicture, type SplitPrefs, type SplitSpace } from './split-layout.js';

export interface SplitTarget { path: string; name: string; size: number; range?: { a: number; b: number } }
type Space = SplitSpace;
type Prefs = SplitPrefs;

interface Fact { seconds: number; w: number; h: number }

/**
 * The window. `picture` gives a still of the first video for the preview (a URL), or null. `done` is told when the
 * parts are in the export queue.
 */
export function openSplitParts(targets: SplitTarget[], picture: () => Promise<string | null>, done?: () => void): void {
  const videos = targets.slice(0, 50);
  if (!videos.length) { toast('Choose one or more videos first.', 2200); return; }
  const p = loadPrefs();
  const facts = new Map<string, Fact>();
  let img: HTMLImageElement | null = null;

  const custom = h('input', { class: 'input dark spl-custom', placeholder: '0:45', 'aria-label': 'Custom part length (minutes:seconds)', value: SPLIT_LENGTHS.includes(p.len as never) ? '' : clockText(p.len) }) as HTMLInputElement;
  const chips = h('div', { class: 'spl-chips' });
  const sel = <T extends string>(value: T, options: Array<[T, string]>, set: (v: T) => void) =>
    h('select', { class: 'select', onChange: (e: Event) => { set((e.target as HTMLSelectElement).value as T); refresh(); } },
      options.map(([v, l]) => h('option', { value: v, selected: v === value }, l))) as HTMLSelectElement;
  const title = h('input', { class: 'input dark', value: p.title, placeholder: 'Title', 'aria-label': 'Top text', onInput: (e: Event) => { p.title = (e.target as HTMLInputElement).value; refresh(); } }) as HTMLInputElement;
  const bottom = h('input', { class: 'input dark', value: p.bottom, 'aria-label': 'Bottom text', onInput: (e: Event) => { p.bottom = (e.target as HTMLInputElement).value; refresh(); } }) as HTMLInputElement;
  const reelBox = h('div', { class: 'spl-reel' },
    h('label', { class: 'spl-label' }, 'Background'),
    sel<Space>(p.space, [['blur', 'Blurred video'], ['black', 'Black'], ['white', 'White']], (v) => { p.space = v; }),
    h('label', { class: 'spl-label' }, 'Top text'), title,
    h('label', { class: 'spl-label', title: '{part} and {total} are filled in' }, 'Bottom text'), bottom,
    h('label', { class: 'spl-label' }, 'Text size'),
    sel<Prefs['textSize']>(p.textSize, [['s', 'Small'], ['m', 'Medium'], ['l', 'Large']], (v) => { p.textSize = v; }));
  const qualitySel = sel<Prefs['quality']>(p.quality, [['fast', 'Fast'], ['exact', 'Exact']], (v) => { p.quality = v; });
  qualitySel.title = 'Fast: no quality loss, cuts on the nearest keyframe. Exact: every part exactly that long (re-encoded).';
  const cutNote = h('div', { class: 'muted spl-note', title: 'Re-encoded at high quality, every part exactly that long' }, 'Exact');
  const preview = h('canvas', { class: 'spl-preview', 'aria-label': 'Preview of part 1' }) as HTMLCanvasElement;
  const previewLabel = h('div', { class: 'spl-label' }, 'Preview · Part 1');
  const summary = h('div', { class: 'spl-summary' });
  const list = h('div', { class: 'spl-list' });
  const make = h('button', { class: 'btn accent' }, 'Export all parts') as HTMLButtonElement;

  const plans = () => videos.map((v) => {
    const f = facts.get(v.path);
    const from = v.range ? v.range.a : 0, to = v.range ? v.range.b : (f?.seconds ?? 0);
    return { v, f, parts: f ? splitPlan(from, to, p.len, p.last) : [] as SplitPart[] };
  });

  const refresh = () => {
    fill(chips, ...SPLIT_LENGTHS.map((s) => h('button', { class: 'chip' + (p.len === s ? ' on' : ''), type: 'button', onClick: () => { p.len = s; custom.value = ''; refresh(); } }, `${s} s`)), custom);
    reelBox.classList.toggle('off', p.shape !== 'reel');
    qualitySel.classList.toggle('hidden', p.shape === 'reel');
    cutNote.classList.toggle('hidden', p.shape !== 'reel');
    const all = plans(), first = all[0];
    const f0 = first?.f;
    if (p.shape === 'reel') {
      previewLabel.textContent = 'Preview · Part 1';
      drawFrame(preview, 1 / 6, img, f0 ? f0.w / f0.h : 16 / 9, p.title, partText(p.bottom, 1, first?.parts.length || 1), p, false);
    } else {
      previewLabel.textContent = 'Preview';
      const a = f0 ? f0.w / f0.h : 16 / 9;
      preview.width = 180; preview.height = Math.round(180 / a);
      const ctx = preview.getContext('2d')!;
      if (img) ctx.drawImage(img, 0, 0, preview.width, preview.height); else { ctx.fillStyle = '#334'; ctx.fillRect(0, 0, preview.width, preview.height); }
    }
    const loading = all.some((x) => !x.f);
    const total = all.reduce((n, x) => n + x.parts.length, 0);
    fill(summary, loading ? 'Reading the video…'
      : all.length === 1
        ? [h('b', null, `${total} part${total === 1 ? '' : 's'}`), ` of ${p.len} s`, first.parts.length && (first.parts[first.parts.length - 1].end - first.parts[first.parts.length - 1].start) !== p.len ? ` · last part ${Math.round(first.parts[first.parts.length - 1].end - first.parts[first.parts.length - 1].start)} s` : '']
        : [h('b', null, `${total} parts`), ` from ${all.length} videos, ${p.len} s each`]);
    const shown = first ? first.parts : [];
    const rows = shown.length > 6 ? [...shown.slice(0, 4), null, shown[shown.length - 1]] : shown;
    fill(list, rows.map((x) => x
      ? h('div', { class: 'spl-row' }, h('span', null, `Part ${String(x.n).padStart(2, '0')}`), h('span', { class: 'muted' }, `${clockText(x.start)} – ${clockText(x.end)}`),
        h('span', { class: 'muted spl-file' }, `${partFileName(first.v.name.replace(/\.[^.]+$/, ''), x.n, shown.length).replace(/\s+/g, '_')}`))
      : h('div', { class: 'spl-row muted' }, '…')));
    make.disabled = loading || !total;
  };
  custom.addEventListener('input', () => { const s = parseLength(custom.value); if (s) { p.len = s; refresh(); } });

  const body = h('div', { class: 'spl' },
    h('div', { class: 'spl-grid' },
      h('div', { class: 'spl-left' },
        h('label', { class: 'spl-label' }, 'Part length'), chips,
        h('label', { class: 'spl-label' }, 'Last part'),
        sel<LastPart>(p.last, [['keep', 'Keep it as its own part'], ['join', 'Join to the part before'], ['drop', 'Leave it out']], (v) => { p.last = v; }),
        h('label', { class: 'spl-label' }, 'Shape'),
        sel<Prefs['shape']>(p.shape, [['orig', 'Original'], ['reel', 'Reel 9:16']], (v) => { p.shape = v; }),
        h('label', { class: 'spl-label' }, 'Cut'), qualitySel, cutNote,
        reelBox),
      h('div', { class: 'spl-right' }, previewLabel, preview)),
    summary, list);
  make.title = `Saved in a “${videos[0].name.replace(/\.[^.]+$/, '')} - parts” folder next to ${videos.length === 1 ? 'the video' : 'each video'}`;

  openModal('Split into parts', body, (close) => {
    make.onclick = () => void run(close);
    return [h('button', { class: 'btn', onClick: close }, 'Cancel'), make];
  }).body.closest('.modal')?.classList.add('spl-modal');
  refresh();

  // Facts (length, picture size) and the preview picture.
  void Promise.all(videos.map(async (v) => {
    const pr = (await api.probe(v.path).catch(() => null)) ?? (await api.probeFull(v.path).catch(() => null)) ?? {};
    const turned = pr.rotation === 90 || pr.rotation === 270;
    facts.set(v.path, { seconds: pr.durationSec ?? 0, w: (turned ? pr.height : pr.width) ?? 1920, h: (turned ? pr.width : pr.height) ?? 1080 });
    refresh();
  }));
  void picture().then((url) => {
    if (!url) return;
    const im = new Image();
    im.onload = () => { img = im; refresh(); };
    im.src = url;
  });

  const run = async (close: () => void) => {
    if (!ffmpeg().found) { toast('Splitting needs FFmpeg.', 2400); openFfmpegSetup(); return; }
    savePrefs(p);
    make.disabled = true;
    make.textContent = 'Adding…';
    let added = 0;
    const problems: string[] = [];
    for (const { v, f, parts } of plans()) {
      if (!f || !parts.length) { problems.push(`${v.name}: nothing to split`); continue; }
      const span = parts[parts.length - 1].end - parts[0].start;
      const need = f.seconds ? v.size * (span / f.seconds) : v.size;
      const fold = await api.splitFolder(v.path, need);
      if (!fold.folder) { problems.push(`${v.name}: ${fold.error ?? 'the folder could not be made'}`); continue; }
      const base = v.name.replace(/\.[^.]+$/, '');
      const reqs: ExportRequest[] = [];
      for (const part of parts) {
        const common = {
          source: v.path, segments: [{ start: part.start, end: part.end }], format: 'same' as const, fadeIn: 0, fadeOut: 0, volume: 1, mute: false, rotate: 0,
          outDir: fold.folder, name: partFileName(base, part.n, parts.length),
        };
        if (p.shape !== 'reel') { reqs.push({ ...common, kind: 'trim', save: p.quality }); continue; }
        const top = p.title.trim(), bot = partText(p.bottom, part.n, parts.length).trim();
        const png = await splitTextPicture(f.w / f.h, top, bot, p);
        reqs.push({
          ...common, kind: 'reframe', save: 'exact', reframe: splitReframe(p, f.w, f.h),
          ...(png ? { overlays: [splitTextOverlay(png, part.start, part.end - part.start)] } : {}),
        });
      }
      const r = await api.exportAdd(reqs).catch((e: Error) => ({ items: [], error: e.message }));
      if (r.error) problems.push(`${v.name}: ${r.error}`);
      added += r.items.length;
    }
    if (!added) { fill(body, h('p', null, 'Nothing was added.'), h('ul', null, problems.map((x) => h('li', null, x)))); make.style.display = 'none'; return; }
    close();
    toast(`${added} part${added === 1 ? '' : 's'} added to the export queue.${problems.length ? ` ${problems.length} video${problems.length === 1 ? '' : 's'} could not be split: ${problems[0]}` : ''}`, 5000);
    done?.();
  };
}
