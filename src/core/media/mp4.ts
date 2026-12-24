// Our own reader for MP4 / MOV (ISO base media) headers. No FFmpeg needed.
// Reads only the small "moov" header box: duration, size, frame rate,
// variable frame rate, rotation flag, codecs and creation time.
import type { MediaProbe } from '../../shared/types.js';

export interface ByteReader {
  size: number;
  read(offset: number, length: number): Promise<Uint8Array>;
}

/** Seconds between 1904-01-01 (QuickTime epoch) and 1970-01-01. */
const EPOCH_1904 = 2082844800;
/** Refuse absurd header sizes so a broken file can't eat memory. */
const MAX_MOOV = 256 * 1024 * 1024;
const CONTAINERS = new Set(['trak', 'mdia', 'minf', 'stbl', 'edts']);

interface Box { type: string; start: number; headerSize: number; size: number }

function fourcc(b: Uint8Array, at: number): string {
  return String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);
}

function u32(v: DataView, at: number): number { return v.getUint32(at); }
function u64(v: DataView, at: number): number { return v.getUint32(at) * 2 ** 32 + v.getUint32(at + 4); }
function fixed16(v: DataView, at: number): number { return v.getInt32(at) / 65536; }

/** Finds the top-level moov box without reading the (huge) media data. */
async function findMoov(r: ByteReader): Promise<Uint8Array | null> {
  let pos = 0;
  while (pos + 8 <= r.size) {
    const head = await r.read(pos, 16);
    if (head.length < 8) return null;
    const v = new DataView(head.buffer, head.byteOffset, head.byteLength);
    let size = u32(v, 0);
    const type = fourcc(head, 4);
    let headerSize = 8;
    if (size === 1) {
      if (head.length < 16) return null;
      size = u64(v, 8);
      headerSize = 16;
    } else if (size === 0) {
      size = r.size - pos;
    }
    if (size < headerSize) return null;
    if (type === 'moov') {
      if (size > MAX_MOOV) return null;
      return r.read(pos + headerSize, size - headerSize);
    }
    pos += size;
  }
  return null;
}

function children(b: Uint8Array, from: number, to: number): Box[] {
  const out: Box[] = [];
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let pos = from;
  while (pos + 8 <= to) {
    let size = u32(v, pos);
    let headerSize = 8;
    if (size === 1) { size = u64(v, pos + 8); headerSize = 16; }
    else if (size === 0) size = to - pos;
    if (size < headerSize || pos + size > to) break;
    out.push({ type: fourcc(b, pos + 4), start: pos, headerSize, size });
    pos += size;
  }
  return out;
}

interface Track {
  handler?: string;
  timescale?: number;
  durationUnits?: number;
  width?: number;
  height?: number;
  rotation?: number;
  codec?: string;
  sttsEntries?: Array<{ count: number; delta: number }>;
}

function readTrack(b: Uint8Array, box: Box): Track {
  const t: Track = {};
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const walk = (from: number, to: number, parent: string) => {
    for (const c of children(b, from, to)) {
      const body = c.start + c.headerSize;
      if (CONTAINERS.has(c.type)) { walk(body, c.start + c.size, c.type); continue; }
      const version = b[body];
      if (c.type === 'tkhd') {
        // Matrix starts after the fixed fields; widths are 16.16 fixed point.
        const m = body + (version === 1 ? 52 : 40);
        const a = fixed16(v, m), bb = fixed16(v, m + 4);
        const deg = Math.round((Math.atan2(bb, a) * 180) / Math.PI);
        t.rotation = ((deg % 360) + 360) % 360;
        t.width = fixed16(v, m + 36);
        t.height = fixed16(v, m + 40);
      } else if (c.type === 'mdhd') {
        if (version === 1) { t.timescale = u32(v, body + 20); t.durationUnits = u64(v, body + 24); }
        else { t.timescale = u32(v, body + 12); t.durationUnits = u32(v, body + 16); }
      } else if (c.type === 'hdlr' && parent === 'mdia') {
        // Only the media's own handler says what the track is ('vide', 'soun'…). QuickTime-style files (editor
        // exports, many cameras and phones) have a second one in minf ('dhlr' / 'alis', the data reference), which
        // used to overwrite it — and a sound track then went unseen.
        t.handler = fourcc(b, body + 8);
      } else if (c.type === 'stsd') {
        if (u32(v, body + 4) > 0) t.codec = fourcc(b, body + 8 + 4);
      } else if (c.type === 'stts') {
        const n = Math.min(u32(v, body + 4), 100000);
        const entries: Array<{ count: number; delta: number }> = [];
        for (let i = 0; i < n; i++) {
          const at = body + 8 + i * 8;
          if (at + 8 > c.start + c.size) break;
          entries.push({ count: u32(v, at), delta: u32(v, at + 4) });
        }
        t.sttsEntries = entries;
      }
    }
  };
  walk(box.start + box.headerSize, box.start + box.size, 'trak');
  return t;
}

/** Frame rate from the most common frame length; flags variable frame rate. */
export function frameRateFromStts(timescale: number, entries: Array<{ count: number; delta: number }>): { fps?: number; vfr: boolean } {
  let total = 0;
  const byDelta = new Map<number, number>();
  for (const e of entries) {
    if (e.delta === 0) continue;
    total += e.count;
    byDelta.set(e.delta, (byDelta.get(e.delta) ?? 0) + e.count);
  }
  if (total === 0 || !timescale) return { vfr: false };
  let bestDelta = 0, bestCount = 0;
  for (const [d, c] of byDelta) if (c > bestCount) { bestDelta = d; bestCount = c; }
  const fps = Math.round((timescale / bestDelta) * 1000) / 1000;
  // Constant-rate files sometimes have one odd last frame; ignore under 2 %.
  const vfr = bestCount / total < 0.98;
  return { fps, vfr };
}

export async function probeIsoMedia(r: ByteReader): Promise<MediaProbe | null> {
  const moov = await findMoov(r);
  if (!moov) return null;
  const v = new DataView(moov.buffer, moov.byteOffset, moov.byteLength);
  const out: MediaProbe = {};
  for (const box of children(moov, 0, moov.length)) {
    const body = box.start + box.headerSize;
    if (box.type === 'mvhd') {
      const version = moov[body];
      const created = version === 1 ? u64(v, body + 4) : u32(v, body + 4);
      const timescale = version === 1 ? u32(v, body + 20) : u32(v, body + 12);
      const duration = version === 1 ? u64(v, body + 24) : u32(v, body + 16);
      if (timescale) out.durationSec = duration / timescale;
      if (created > EPOCH_1904) out.creationTime = (created - EPOCH_1904) * 1000;
    } else if (box.type === 'trak') {
      const t = readTrack(moov, box);
      if (t.handler === 'vide' && out.width === undefined) {
        out.width = t.width ? Math.round(t.width) : undefined;
        out.height = t.height ? Math.round(t.height) : undefined;
        out.rotation = t.rotation ?? 0;
        out.videoCodec = t.codec;
        if (t.timescale && t.sttsEntries) {
          const fr = frameRateFromStts(t.timescale, t.sttsEntries);
          out.fps = fr.fps;
          out.variableFrameRate = fr.vfr;
        }
        if (t.timescale && t.durationUnits && !out.durationSec) out.durationSec = t.durationUnits / t.timescale;
      } else if (t.handler === 'soun') {
        out.hasAudio = true;
        out.audioCodec = out.audioCodec ?? t.codec;
      }
    }
  }
  return out;
}
