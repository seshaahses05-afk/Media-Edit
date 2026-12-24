// AAC sound swapped for plain samples inside an MP4 / MOV, without writing anything. The app's
// patent-free playback file has no AAC decoder, so the player is given a stream that looks like the same file with
// 16-bit sound: the picture's bytes come straight from the original, the sound from Windows' own decoder. This module
// only plans it (pure, no files): the new header, and which byte of the stream comes from where.
import type { ByteReader } from './mp4.js';

const MAX_MOOV = 256 * 1024 * 1024;

interface Box { type: string; start: number; body: number; end: number }
export interface AacFormat { rate: number; channels: number; samples: number }
export interface AacTrack {
  /** AudioSpecificConfig, and what it says. */
  config: Uint8Array;
  rate: number;
  channels: number;
  /** What the decoder gives, when the config alone says it for sure (plain AAC-LC); else it is tried first. */
  format: AacFormat | null;
  /** Where each AAC piece is in the original file. */
  at: Float64Array;
  len: Uint32Array;
  /** First piece of each chunk (and, last, the number of pieces). */
  chunkFirst: Uint32Array;
  chunkAt: Float64Array;
}
export interface AacFile { ftyp: Uint8Array; moov: Uint8Array; track: AacTrack }
export type AacRead = AacFile | 'no-aac' | 'cannot';

const text = (b: Uint8Array, at: number) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);
const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const u64 = (v: DataView, at: number) => v.getUint32(at) * 2 ** 32 + v.getUint32(at + 4);

function boxes(b: Uint8Array, from: number, to: number): Box[] {
  const out: Box[] = [], v = view(b);
  for (let pos = from; pos + 8 <= to;) {
    let size = v.getUint32(pos), head = 8;
    if (size === 1 && pos + 16 <= to) { size = u64(v, pos + 8); head = 16; } else if (size === 0) size = to - pos;
    if (size < head || pos + size > to) break;
    out.push({ type: text(b, pos + 4), start: pos, body: pos + head, end: pos + size });
    pos += size;
  }
  return out;
}
const find = (b: Uint8Array, box: Box, ...path: string[]): Box | null => {
  let now: Box | null = box;
  for (const t of path) { if (!now) return null; now = boxes(b, now.body, now.end).find((x) => x.type === t) ?? null; }
  return now;
};
const handlerOf = (b: Uint8Array, trak: Box) => { const h = find(b, trak, 'mdia', 'hdlr'); return h && h.body + 12 <= h.end ? text(b, h.body + 8) : ''; };

/** AudioSpecificConfig out of an esds box; null when the sound is not AAC (MP3 inside MP4, for example). */
function configOf(b: Uint8Array, esds: Box): Uint8Array | null | 'other' {
  let p = esds.body + 4;
  const tag = (): { id: number; end: number } | null => {
    if (p >= esds.end) return null;
    const id = b[p++];
    let n = 0;
    for (let i = 0; i < 4 && p < esds.end; i++) { const c = b[p++]; n = n * 128 + (c & 127); if (!(c & 128)) break; }
    return { id, end: Math.min(p + n, esds.end) };
  };
  const es = tag();
  if (es?.id !== 3) return null;
  const flags = b[p + 2];
  p += 3;
  if (flags & 128) p += 2;
  if (flags & 64) p += 1 + b[p];
  if (flags & 32) p += 2;
  const dc = tag();
  if (dc?.id !== 4) return null;
  const type = b[p];
  if (![0x40, 0x66, 0x67, 0x68].includes(type)) return 'other';
  p += 13;
  const spec = tag();
  return spec?.id === 5 && spec.end - p >= 2 && spec.end - p <= 256 ? b.slice(p, spec.end) : null;
}

const RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
/** What the config says; `format` only for plain AAC-LC in mono or stereo above 24 kHz (no hidden SBR there). */
export function readConfig(c: Uint8Array): { rate: number; channels: number; format: AacFormat | null } | null {
  let bit = 0;
  const bits = (n: number) => { let x = 0; for (; n > 0; n--, bit++) x = x * 2 + (((c[bit >> 3] ?? 0) >> (7 - (bit & 7))) & 1); return x; };
  let kind = bits(5);
  if (kind === 31) kind = 32 + bits(6);
  const i = bits(4), rate = i === 15 ? bits(24) : RATES[i];
  const ch = bits(4), channels = ch === 7 ? 8 : ch;
  if (!rate || channels > 8) return null;
  const short = kind === 2 && bits(1) === 1;
  const sure = kind === 2 && !short && rate > 24000 && rate <= 48000 && (channels === 1 || channels === 2);
  return { rate, channels: channels || 2, format: sure ? { rate, channels, samples: 1024 } : null };
}

/** Chunk places, and the first sample of each chunk (one more at the end). */
function chunksOf(b: Uint8Array, stbl: Box): { at: Float64Array; first: Uint32Array; size: (i: number) => number; count: number } | null {
  const v = view(b), list = boxes(b, stbl.body, stbl.end), of = (t: string) => list.find((x) => x.type === t);
  const stsz = of('stsz'), stsc = of('stsc'), co = of('stco') ?? of('co64');
  if (!stsz || !stsc || !co || stsz.body + 12 > stsz.end || stsc.body + 8 > stsc.end || co.body + 8 > co.end) return null;
  const same = v.getUint32(stsz.body + 4), count = v.getUint32(stsz.body + 8), n = v.getUint32(co.body + 4), wide = co.type === 'co64';
  if (co.body + 8 + n * (wide ? 8 : 4) > co.end || (!same && stsz.body + 12 + count * 4 > stsz.end)) return null;
  const runs = v.getUint32(stsc.body + 4);
  if (stsc.body + 8 + runs * 12 > stsc.end) return null;
  const at = new Float64Array(n), first = new Uint32Array(n + 1);
  let run = -1, per = 0, next = 1, sample = 0;
  for (let c = 0; c < n; c++) {
    while (run + 1 < runs && c + 1 >= next) {
      run++;
      per = v.getUint32(stsc.body + 8 + run * 12 + 4);
      next = run + 1 < runs ? v.getUint32(stsc.body + 8 + (run + 1) * 12) : Infinity;
    }
    at[c] = wide ? u64(v, co.body + 8 + c * 8) : v.getUint32(co.body + 8 + c * 4);
    first[c] = sample;
    sample = Math.min(count, sample + per);
  }
  first[n] = sample;
  return { at, first, count: sample, size: same ? () => same : (i) => v.getUint32(stsz.body + 12 + i * 4) };
}

/** Reads the header. 'no-aac': the player can play its sound itself (or there is none). 'cannot': AAC we cannot swap. */
export async function readAacFile(r: ByteReader): Promise<AacRead> {
  let ftyp: Uint8Array = new Uint8Array(0), moov: Uint8Array | null = null;
  for (let pos = 0; pos + 8 <= r.size;) {
    const h = await r.read(pos, 16);
    if (h.length < 8) break;
    const v = view(h), type = text(h, 4);
    let size = v.getUint32(0);
    if (size === 1 && h.length >= 16) size = u64(v, 8); else if (size === 0) size = r.size - pos;
    if (size < 8) break;
    if (type === 'ftyp' && size <= 4096) ftyp = await r.read(pos, size);
    if (type === 'moov') { if (size <= MAX_MOOV) moov = await r.read(pos, size); break; }
    pos += size;
  }
  if (!moov) return 'no-aac';
  const root = boxes(moov, 0, moov.length)[0];
  if (root?.type !== 'moov') return 'no-aac';
  const parts = boxes(moov, root.body, root.end);
  const sound = parts.find((x) => x.type === 'trak' && handlerOf(moov, x) === 'soun');
  const stsd = sound && find(moov, sound, 'mdia', 'minf', 'stbl', 'stsd');
  if (!sound || !stsd) return 'no-aac';
  const entry = boxes(moov, stsd.body + 8, stsd.end)[0];
  if (entry?.type !== 'mp4a' || entry.body + 28 > entry.end) return 'no-aac';
  const ver = view(moov).getUint16(entry.body + 8);
  const inner = { ...entry, body: entry.body + 28 + (ver === 1 ? 16 : ver === 2 ? 36 : 0) };
  const esds = find(moov, inner, 'esds') ?? find(moov, inner, 'wave', 'esds');
  const config = esds ? configOf(moov, esds) : null;
  if (config === 'other') return 'no-aac';
  const info = config && readConfig(config);
  // A recording written in fragments has no list of its pieces in the header.
  if (!config || !info || parts.some((x) => x.type === 'mvex')) return 'cannot';
  const chunks = chunksOf(moov, find(moov, sound, 'mdia', 'minf', 'stbl')!);
  if (!chunks || !chunks.count) return 'cannot';
  const at = new Float64Array(chunks.count), len = new Uint32Array(chunks.count);
  for (let c = 0; c < chunks.at.length; c++) {
    let p = chunks.at[c];
    for (let i = chunks.first[c]; i < chunks.first[c + 1]; i++) { at[i] = p; len[i] = chunks.size(i); p += len[i]; }
  }
  return { ftyp, moov, track: { config, ...info, at, len, chunkFirst: chunks.first, chunkAt: chunks.at } };
}

const join = (parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};
const box = (type: string, ...parts: Uint8Array[]): Uint8Array => {
  const body = join(parts), out = new Uint8Array(body.length + 8);
  view(out).setUint32(0, out.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(body, 8);
  return out;
};
/** From a list: an hours-long file's one is too long to be given as separate arguments. */
const listOf = (n: number[]): Uint8Array => { const o = new Uint8Array(n.length * 4), v = view(o); n.forEach((x, i) => v.setUint32(i * 4, x)); return o; };
const words = (...n: number[]): Uint8Array => listOf(n);
const long = (x: number): number[] => [Math.floor(x / 2 ** 32), x >>> 0];
const places = (at: Float64Array, wide: boolean): Uint8Array => {
  const o = new Uint8Array(8 + at.length * (wide ? 8 : 4)), v = view(o);
  v.setUint32(4, at.length);
  for (let i = 0; i < at.length; i++) {
    if (wide) { v.setUint32(8 + i * 8, Math.floor(at[i] / 2 ** 32)); v.setUint32(12 + i * 8, at[i] >>> 0); } else v.setUint32(8 + i * 4, at[i]);
  }
  return box(wide ? 'co64' : 'stco', o);
};

/** A part of the stream: from the original file (`file` ≥ 0) or the sound from sample `pcm` on. */
export interface Part { at: number; size: number; file: number; pcm: number }

export class SwapPlan {
  constructor(readonly head: Uint8Array, readonly size: number, readonly track: AacTrack, readonly format: AacFormat,
    /** Where each piece's first sample is in the stream's sound (before 0: cut off, as the file's edit list says). */
    readonly start: (piece: number) => number, readonly total: number,
    private readonly vAt: Float64Array, private readonly from: Float64Array, private readonly isPcm: Uint8Array) {}

  get frameBytes(): number { return this.format.channels * 2; }
  /** The part that holds byte `pos` of the stream, from that byte on. */
  partAt(pos: number): Part | null {
    if (pos >= this.size) return null;
    if (pos < this.head.length) return { at: pos, size: this.head.length - pos, file: -1, pcm: -1 };
    let lo = 0, hi = this.vAt.length - 2;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.vAt[m] <= pos) lo = m; else hi = m - 1; }
    const skip = pos - this.vAt[lo], size = this.vAt[lo + 1] - pos;
    return this.isPcm[lo] ? { at: pos, size, file: -1, pcm: this.from[lo] * this.frameBytes + skip } : { at: pos, size, file: this.from[lo] + skip, pcm: -1 };
  }
  /** The piece that sounds at sample `s` (the last one that starts at or before it; 0 before the first). */
  pieceAt(s: number): number {
    let lo = 0, hi = this.track.at.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.start(m) <= s) lo = m; else hi = m - 1; }
    return lo;
  }
}

/** The whole plan; null when the file's sound is laid out in a way this cannot keep in step. */
export function planSwap(f: AacFile, format: AacFormat): SwapPlan | null {
  const { moov, track } = f, v = view(moov), n = track.at.length;
  if (format.rate > 65535 || format.channels < 1 || format.channels > 8 || !format.samples) return null;
  const root = boxes(moov, 0, moov.length)[0], parts = boxes(moov, root.body, root.end);
  const traks = parts.filter((x) => x.type === 'trak');
  const sound = traks.find((x) => handlerOf(moov, x) === 'soun')!, pictures = traks.filter((x) => handlerOf(moov, x) === 'vide');
  const mdhd = find(moov, sound, 'mdia', 'mdhd'), stts = find(moov, sound, 'mdia', 'minf', 'stbl', 'stts'), mvhd = parts.find((x) => x.type === 'mvhd');
  if (!mdhd || !stts || !mvhd) return null;
  const scale = v.getUint32(mdhd.body + (moov[mdhd.body] === 1 ? 20 : 12)), movie = v.getUint32(mvhd.body + (moov[mvhd.body] === 1 ? 20 : 12));
  if (!scale || !movie) return null;

  // Where the sound starts: the edit list's wait before it, less the decoder's run-in it cuts off.
  let base = 0;
  const elst = find(moov, sound, 'edts', 'elst');
  if (elst) {
    const w = moov[elst.body] === 1, count = v.getUint32(elst.body + 4), step = w ? 20 : 12;
    if (elst.body + 8 + count * step > elst.end) return null;
    let real = 0;
    for (let i = 0; i < count; i++) {
      const p = elst.body + 8 + i * step, dur = w ? u64(v, p) : v.getUint32(p), hi = v.getInt32(p + (w ? 8 : 4)), at = w ? hi * 2 ** 32 + v.getUint32(p + 12) : hi;
      if (at < 0) { if (!real) base += Math.round((dur / movie) * format.rate); continue; }
      if (++real > 1) return null;
      base -= Math.round((at / scale) * format.rate);
    }
  }

  // Each piece follows the one before. Where the file's own times leave a gap (over 20 ms), silence fills it.
  const runs = v.getUint32(stts.body + 4), slack = format.rate * 0.02;
  if (stts.body + 8 + runs * 8 > stts.end) return null;
  let starts: Float64Array | null = null;
  const unit = format.rate / scale;
  let even = true;
  for (let i = 0, seen = 0; i < runs && even; i++) {
    const c = v.getUint32(stts.body + 8 + i * 8), d = v.getUint32(stts.body + 12 + i * 8);
    seen += c;
    // The last piece is often said to be shorter; nothing follows it.
    if (Math.abs(d * unit - format.samples) > 0.001 && !(i === runs - 1 && c === 1 && seen >= n)) even = false;
  }
  if (!even) {
    starts = new Float64Array(n);
    let due = 0, at = 0, k = 0;
    for (let i = 0; i < runs && k < n; i++) {
      const c = v.getUint32(stts.body + 8 + i * 8), d = v.getUint32(stts.body + 12 + i * 8) * unit;
      for (let j = 0; j < c && k < n; j++, k++) {
        if (due - at > slack) at = Math.round(due);
        starts[k] = base + at;
        at += format.samples; due += d;
      }
    }
    for (; k < n; k++) { starts[k] = base + at; at += format.samples; }
  }
  const start = starts ? (i: number) => starts![i] : (i: number) => base + i * format.samples;
  const total = start(n - 1) + format.samples;
  if (total <= 0 || total > 0xffffffff) return null;

  // Every chunk in the original's order, the sound's ones with their new size.
  const frame = format.channels * 2, chunkCount = track.chunkAt.length;
  const tables = pictures.map((t) => { const s = find(moov, t, 'mdia', 'minf', 'stbl'); return s && chunksOf(moov, s); });
  if (tables.some((t) => !t)) return null;
  const kept: number[] = [], perChunk: number[] = [], pcmFrom: number[] = [];
  for (let c = 0, from = 0; c < chunkCount; c++) {
    const end = track.chunkFirst[c + 1], to = c === chunkCount - 1 || end >= n ? total : Math.max(0, start(end));
    if (to > from) { kept.push(c); perChunk.push(to - from); pcmFrom.push(from); from = to; }
  }
  const all = kept.length + tables.reduce((s, t) => s + t!.at.length, 0);
  const owner = new Int32Array(all), index = new Uint32Array(all), where = new Float64Array(all), bytes = new Float64Array(all);
  let k = 0;
  kept.forEach((c, i) => { owner[k] = -1; index[k] = i; where[k] = track.chunkAt[c]; bytes[k++] = perChunk[i] * frame; });
  tables.forEach((t, o) => {
    for (let c = 0; c < t!.at.length; c++) {
      let s = 0;
      for (let i = t!.first[c]; i < t!.first[c + 1]; i++) s += t!.size(i);
      owner[k] = o; index[k] = c; where[k] = t!.at[c]; bytes[k++] = s;
    }
  });
  const order = Uint32Array.from({ length: all }, (_, i) => i).sort((a, b) => where[a] - where[b]);
  const dataSize = bytes.reduce((s, x) => s + x, 0), wide = dataSize + moov.length * 2 + 2 ** 24 > 0xffffffff;
  const newAt = [new Float64Array(kept.length), ...tables.map((t) => new Float64Array(t!.at.length))];

  const build = (): Uint8Array => {
    const cut = (b: Box) => moov.subarray(b.start, b.end);
    const remake = (b: Box, change: (c: Box) => Uint8Array | null): Uint8Array =>
      box(b.type, ...boxes(moov, b.body, b.end).map(change).filter((x): x is Uint8Array => !!x));
    const picture = (t: Box, o: number): Uint8Array => remake(t, (c) => {
      if (c.type === 'tref') return null;
      if (c.type === 'mdia' || c.type === 'minf' || c.type === 'stbl') return remake(c, deeper);
      return cut(c);
      function deeper(x: Box): Uint8Array | null {
        if (x.type === 'minf' || x.type === 'stbl') return remake(x, deeper);
        return x.type === 'stco' || x.type === 'co64' ? places(newAt[o + 1], wide) : cut(x);
      }
    });
    const soundTrack = (): Uint8Array => remake(sound, (c) => {
      if (c.type === 'tref' || c.type === 'edts') return null;
      if (c.type !== 'mdia') return cut(c);
      return remake(c, (x) => {
        if (x.type === 'mdhd') {
          const lang = moov.subarray(x.end - 4, x.end);
          return box('mdhd', words(0x01000000, 0, 0, 0, 0, format.rate, ...long(total)), lang);
        }
        if (x.type !== 'minf') return cut(x);
        return remake(x, (y) => (y.type === 'stbl' ? table() : cut(y)));
      });
    });
    const table = (): Uint8Array => {
      const e = new Uint8Array(28), w = view(e);
      w.setUint16(6, 1); w.setUint16(16, format.channels); w.setUint16(18, 16); w.setUint16(24, format.rate);
      const stsc: number[] = [];
      perChunk.forEach((s, i) => { if (!i || s !== perChunk[i - 1]) stsc.push(i + 1, s, 1); });
      return box('stbl', box('stsd', words(0, 1), box('sowt', e)), box('stts', words(0, 1, total, 1)),
        box('stsc', words(0, stsc.length / 3), listOf(stsc)), box('stsz', words(0, frame, total)), places(newAt[0], wide));
    };
    return box('moov', ...parts.map((p) => {
      if (p.type === 'trak') { const o = pictures.indexOf(p); return p === sound ? soundTrack() : o >= 0 ? picture(p, o) : null; }
      return p.type === 'iods' ? null : cut(p);
    }).filter((x): x is Uint8Array => !!x));
  };
  // The header's length does not depend on the places in it: made once to know it, then again with them.
  const headSize = f.ftyp.length + build().length + 16;
  const vAt: number[] = [], from: number[] = [], pcm: number[] = [];
  let pos = headSize;
  for (const i of order) {
    newAt[owner[i] + 1][index[i]] = pos;
    if (!bytes[i]) continue;
    const isPcm = owner[i] < 0, last = vAt.length - 1, src = isPcm ? pcmFrom[index[i]] : where[i];
    const joins = last >= 0 && !isPcm && !pcm[last] && from[last] + (pos - vAt[last]) === src;
    if (!joins) { vAt.push(pos); from.push(src); pcm.push(isPcm ? 1 : 0); }
    pos += bytes[i];
  }
  vAt.push(pos);
  const mdat = words(1, 0x6d646174, ...long(pos - headSize + 16));
  return new SwapPlan(join([f.ftyp, build(), mdat]), pos, track, format, start, total, Float64Array.from(vAt), Float64Array.from(from), Uint8Array.from(pcm));
}
