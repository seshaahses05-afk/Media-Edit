// Reel's free rows in exports: the rows' pictures (texts, stickers) and layers
// (photos, videos) are laid on the joined parts lowest row first. With something under the main video, the parts are
// made twice from the same inputs: once as Reframe's fill only ([fc]) and once as the picture with see-through around
// it ([vc]); then the fill, the rows under, the picture and the rows over are laid in that order. Pure; used by
// reel-graph.ts and edit.ts.
import { join } from 'node:path';
import { pieceTree } from '../../core/edit/expr-tree.js';
import type { ExportRequest } from '../../shared/types.js';
import { num } from './filter-text.js';

export type RowEntry = NonNullable<NonNullable<ExportRequest['reel']>['texts']>[number];

/** Does anything sit under the main video (so the parts are made with see-through around the picture)? */
export const reelUnder = (req: ExportRequest): boolean => !!req.reframe && !!req.reel?.texts?.some((t) => t.under);

/**
 * The look for a picture with see-through (the look's steps drop it): its see-through is kept aside and put back.
 * Written as part of a filter chain (`…,<this>,…`) for part `i`; `look` is lookFilter's chain ('' = none).
 */
export function lookKeepingAlpha(look: string, i: number): string {
  const tail = 'format=yuva420p';
  if (!look) return tail;
  return `format=yuva420p,split=2[lc${i}][la${i}];[la${i}]alphaextract[lm${i}];[lc${i}]${look}[lk${i}];[lk${i}][lm${i}]alphamerge,${tail}`;
}

/** A layer (a photo or a video, its place worked out by the app in the reel's pixels) as input `n`, shown for its time. */
function layerOn(cur: string, t: RowEntry, n: number, inputs: string[], graph: string[]): string {
  const l = t.layer!, len = Math.max(0.04, t.end - t.start);
  if (l.image) inputs.push('-loop', '1', '-framerate', '30', '-t', num(len), '-i', t.path);
  else inputs.push('-ss', num(l.offset), '-t', num(len), '-i', t.path);
  const even = (v: number) => Math.max(2, Math.round(v / 2) * 2);
  const turn = Math.abs(l.r) > 1e-6 ? `,rotate=a=${num((l.r * Math.PI) / 180)}:c=none:ow='hypot(iw,ih)':oh='hypot(iw,ih)'` : '';
  const fade = l.opacity < 100 ? `,colorchannelmixer=aa=${num(Math.max(0, l.opacity) / 100)}` : '';
  graph.push(`[${n}:v:0]scale=${even(l.w)}:${even(l.h)}:flags=bicubic,setsar=1,format=rgba${turn}${fade},setpts=PTS-STARTPTS+${num(t.start)}/TB[ly${n}]`);
  graph.push(`[${cur}][ly${n}]overlay=x='${num(l.cx)}-w/2':y='${num(l.cy)}-h/2':eof_action=pass:enable='gte(t,${num(t.start)})*lt(t,${num(t.end)})'[lv${n}]`);
  return `lv${n}`;
}

/** A text or sticker picture (or the frames of a text coming in or going out) as input `n`, shown for its time. */
function pictureOn(cur: string, t: RowEntry, n: number, total: number, inputs: string[], graph: string[]): string {
  // A still repeated only for its own time (so many captions stay light), or (`seq`) the frames of a text coming
  // in or going out, 30 a second; both moved to start at the text's time and shown only then.
  if (t.seq) inputs.push('-framerate', '30', '-start_number', '0', '-i', t.path);
  else inputs.push('-loop', '1', '-framerate', '30', '-t', num(Math.max(0.04, Math.min(t.end, total) - t.start)), '-i', t.path);
  graph.push(`[${n}:v:0]format=rgba,setpts=PTS-STARTPTS+${num(t.start)}/TB[tx${n}]`);
  graph.push(`[${cur}][tx${n}]overlay=0:0:enable='gte(t,${num(t.start)})*lt(t,${num(t.end)})'[tv${n}]`);
  return `tv${n}`;
}

/** A still text or sticker picture (not a layer, not the frames of an animation). */
const isStill = (t: RowEntry) => !t.layer && !t.seq;

/** Shortest run of back-to-back stills read as one list (audit fix, 16 Nov 2026). */
export const RUN_MIN = 3;

/**
 * Back-to-back stills on one side of the main video (captions), from `i`: how many follow, each starting at or after
 * the one before ends. Drawn as one input they look exactly the same, since they never show at the same time.
 */
export function runLength(items: readonly RowEntry[], i: number): number {
  if (!isStill(items[i])) return 1;
  let j = i + 1;
  while (j < items.length && isStill(items[j]) && !!items[j].under === !!items[i].under && items[j].start >= items[j - 1].end - 1e-6) j++;
  return j - i;
}

/**
 * A run of stills as one input (audit fix, 16 Nov 2026): a list file of the pictures, each held until the next one
 * starts, shown only during the pictures' own times. Before, every caption was its own input, so FFmpeg's command
 * was too long for Windows past about 150 captions and the rest were dropped.
 */
function runOn(cur: string, run: readonly RowEntry[], n: number, total: number, list: string, inputs: string[], graph: string[], files: Array<{ path: string; content: string }>): string {
  const q = (p: string) => `'${p.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`;
  const lines = ['ffconcat version 1.0'];
  run.forEach((t, k) => {
    const until = k < run.length - 1 ? run[k + 1].start : Math.min(t.end, total);
    lines.push(`file ${q(t.path)}`, `duration ${num(Math.max(0.04, until - t.start))}`);
  });
  lines.push(`file ${q(run[run.length - 1].path)}`);
  files.push({ path: list, content: lines.join('\n') + '\n' });
  inputs.push('-f', 'concat', '-safe', '0', '-i', list);
  // Shown inside each picture's own time only (0 before the first, 1 inside, 0 between and after).
  const bounds = run.flatMap((t) => [num(t.start), num(Math.max(t.start, t.end))]);
  const on = pieceTree('t', bounds, bounds.map((_b, k) => (k % 2 ? '1' : '0')).concat('0'));
  graph.push(`[${n}:v:0]format=rgba,setpts=PTS-STARTPTS+${num(run[0].start)}/TB[tx${n}]`);
  graph.push(`[${cur}][tx${n}]overlay=0:0:eof_action=repeat:enable='${on}'[tv${n}]`);
  return `tv${n}`;
}

/**
 * The rows on the joined parts, into [v]: from [vc] alone, or (something under the video) from the fill [fc] with
 * the rows under, then [vc], then the rows over. `first` is the next free input. With `tempDir`, runs of
 * back-to-back captions are read from a list file there (returned in `files`, to be written before the export).
 */
export function rowsOn(req: ExportRequest, total: number, first: number, tempDir?: string): { inputs: string[]; graph: string[]; next: number; files: Array<{ path: string; content: string }> } {
  const inputs: string[] = [], graph: string[] = [], files: Array<{ path: string; content: string }> = [];
  const split = reelUnder(req);
  const items = req.reel?.texts ?? [];
  let n = first, cur = split ? 'fc' : 'vc', main = !split;
  for (let i = 0; i < items.length;) {
    const t = items[i];
    if (!main && !t.under) { graph.push(`[${cur}][vc]overlay=0:0[vm]`); cur = 'vm'; main = true; }
    const len = tempDir ? runLength(items, i) : 1;
    if (len >= RUN_MIN) cur = runOn(cur, items.slice(i, i + len), n, total, join(tempDir!, `rows-${n}.txt`), inputs, graph, files);
    else cur = t.layer ? layerOn(cur, t, n, inputs, graph) : pictureOn(cur, t, n, total, inputs, graph);
    n++;
    i += len >= RUN_MIN ? len : 1;
  }
  if (!main) { graph.push(`[${cur}][vc]overlay=0:0[vm]`); cur = 'vm'; }
  graph.push(`[${cur}]null[v]`);
  return { inputs, graph, next: n, files };
}
