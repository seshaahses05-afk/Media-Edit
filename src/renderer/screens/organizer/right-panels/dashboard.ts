// Metadata dashboard (compact layout brief §7.4): an overview of the whole current folder
// (C6 — not the active filters). Durations, resolutions and cameras are read from the
// files' headers in the background, a few at a time.
import type { FileEntry, MediaProbe } from '../../../../shared/types.js';
import { api } from '../../../api.js';
import { h, fill } from '../../../lib/dom.js';
import { bytes } from '../../../lib/format.js';
import { cachedInfo } from '../../../lib/media-info.js';
import { cachedQuick, requestQuick } from '../../../lib/metadata-cache.js';

const PARALLEL = 6;
const probes = new Map<string, MediaProbe | null>();

function durationText(sec: number): string {
  const s = Math.round(sec), hrs = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return hrs ? `${hrs}h ${m}m` : m ? `${m}m ${s % 60}s` : `${s}s`;
}

function bars(title: string, counts: Map<string, number>, max = 6): HTMLElement | null {
  if (!counts.size) return null;
  const rows = [...counts].sort((a, b) => b[1] - a[1]);
  const top = rows.slice(0, max);
  const rest = rows.slice(max).reduce((n, [, c]) => n + c, 0);
  if (rest) top.push(['Other', rest]);
  const most = Math.max(...top.map(([, n]) => n));
  return h('div', null,
    h('div', { class: 'section-label fp-label' }, title),
    h('div', { class: 'dash-bars' }, top.map(([name, n]) => h('div', { class: 'dash-bar' },
      h('span', { class: 'ell', title: name }, name),
      h('span', { class: 'track', 'aria-hidden': 'true' }, h('span', { style: { width: `${(n / most) * 100}%` } })),
      h('span', { class: 'mono n' }, String(n))))));
}

export class Dashboard {
  readonly el = h('div', { class: 'dash' });
  private files: FileEntry[] = [];
  private title = '';
  private scope = '';
  private pending = 0;
  private drawTimer = 0;
  private generation = 0;

  /** Shows totals for `files` (the whole folder). Missing details are read in the background. */
  show(files: FileEntry[], title: string, scope: string): void {
    this.files = files.filter((f) => f.kind !== 'folder');
    this.title = title;
    this.scope = scope;
    const gen = ++this.generation;
    const media = this.files.filter((f) => f.kind === 'video' || f.kind === 'audio' || f.kind === 'image');
    const needProbe = media.filter((f) => f.kind !== 'image' && !probes.has(f.path) && cachedInfo(f.path)?.durationSec === undefined);
    const needCamera = media.filter((f) => f.kind !== 'audio' && cachedQuick(f.path) === undefined);
    this.pending = needProbe.length + needCamera.length;
    let i = 0;
    const next = () => {
      if (gen !== this.generation) return;
      const f = needProbe[i++];
      if (!f) return;
      api.probe(f.path).catch(() => null).then((p) => { probes.set(f.path, p); this.done(gen); next(); });
    };
    for (let k = 0; k < PARALLEL; k++) next();
    for (const f of needCamera) requestQuick(f.path, () => this.done(gen));
    this.draw();
  }

  private done(gen: number): void {
    if (gen !== this.generation) return;
    this.pending = Math.max(0, this.pending - 1);
    clearTimeout(this.drawTimer);
    this.drawTimer = window.setTimeout(() => this.draw(), this.pending ? 250 : 0);
  }

  private duration(f: FileEntry): number | undefined {
    return cachedInfo(f.path)?.durationSec ?? probes.get(f.path)?.durationSec ?? undefined;
  }

  private resolution(f: FileEntry): string | undefined {
    const i = cachedInfo(f.path), p = probes.get(f.path);
    const w = i?.width ?? p?.width, hh = i?.height ?? p?.height;
    return w && hh ? `${w}×${hh}` : undefined;
  }

  draw(): void {
    const files = this.files;
    const media = files.filter((f) => f.kind === 'video' || f.kind === 'audio' || f.kind === 'image');
    let total = 0, size = 0;
    for (const f of files) size += f.size;
    for (const f of media) total += this.duration(f) ?? 0;
    const byType = new Map<string, number>(), byCamera = new Map<string, number>(), byRes = new Map<string, number>();
    const add = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
    for (const f of files) add(byType, f.kind === 'video' ? 'Video' : f.kind === 'image' ? 'Image' : f.kind === 'audio' ? 'Audio' : 'Other');
    for (const f of media) {
      if (f.kind !== 'audio') { const cam = cachedQuick(f.path)?.camera; if (cam) add(byCamera, cam); else if (cachedQuick(f.path) === null) add(byCamera, 'Unknown'); }
      const r = this.resolution(f);
      if (r) add(byRes, r);
    }
    fill(this.el,
      h('div', { class: 'muted dash-scope' }, `Folder: ${this.title} · ${this.scope}`),
      h('div', { class: 'dash-stats' },
        h('div', null, h('span', null, 'Files'), h('b', null, files.length.toLocaleString())),
        h('div', null, h('span', null, 'Duration'), h('b', null, total ? durationText(total) : '—')),
        h('div', null, h('span', null, 'Size'), h('b', null, bytes(size)))),
      this.pending ? h('div', { class: 'muted dash-reading' }, `Reading details… ${this.pending} left`) : null,
      bars('By type', byType),
      bars('By camera', byCamera),
      bars('By resolution', byRes));
  }
}
