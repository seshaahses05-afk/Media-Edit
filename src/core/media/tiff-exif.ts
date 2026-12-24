// Our own EXIF / TIFF reader (no library). EXIF is the standard block cameras
// use for settings (ISO, shutter, aperture, lens…). It is found inside JPEG photos, TIFF-based
// raw files (NEF, ARW, DNG…), and inside video files from many cameras (e.g. Canon MP4 'uuid' box).

export type TagValue = number | string | number[];

export interface Ifd {
  /** Tag number → value (numbers, text, or a short list). Rationals become decimals. */
  tags: Map<number, TagValue>;
  /** Where each tag's data starts inside the TIFF block (used for maker notes). */
  offsets: Map<number, { offset: number; count: number; type: number }>;
}

export interface TiffBlock {
  bytes: Uint8Array;
  little: boolean;
  ifd0: Ifd;
  exif?: Ifd;
  gps?: Ifd;
}

const TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };
const MAX_LIST = 64;

export class TiffReader {
  private v: DataView;
  constructor(readonly bytes: Uint8Array, readonly little: boolean) {
    this.v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  ok(o: number, n: number): boolean { return o >= 0 && o + n <= this.bytes.length; }
  u8(o: number): number { return this.v.getUint8(o); }
  u16(o: number): number { return this.v.getUint16(o, this.little); }
  s16(o: number): number { return this.v.getInt16(o, this.little); }
  u32(o: number): number { return this.v.getUint32(o, this.little); }
  s32(o: number): number { return this.v.getInt32(o, this.little); }

  /** Reads one IFD (a list of 12-byte tag entries). */
  ifd(offset: number): Ifd {
    const tags = new Map<number, TagValue>();
    const offsets = new Map<number, { offset: number; count: number; type: number }>();
    if (!this.ok(offset, 2)) return { tags, offsets };
    const n = this.u16(offset);
    if (n > 1000) return { tags, offsets };
    for (let i = 0; i < n; i++) {
      const e = offset + 2 + i * 12;
      if (!this.ok(e, 12)) break;
      const tag = this.u16(e), type = this.u16(e + 2), count = this.u32(e + 4);
      const size = (TYPE_SIZE[type] ?? 1) * count;
      const at = size > 4 ? this.u32(e + 8) : e + 8;
      if (!this.ok(at, Math.min(size, 1))) continue;
      offsets.set(tag, { offset: at, count, type });
      const value = this.value(type, count, at);
      if (value !== undefined) tags.set(tag, value);
    }
    return { tags, offsets };
  }

  private value(type: number, count: number, at: number): TagValue | undefined {
    const n = Math.min(count, MAX_LIST);
    const one = (k: number): number | undefined => {
      switch (type) {
        case 1: case 7: return this.ok(at + k, 1) ? this.u8(at + k) : undefined;
        case 3: return this.ok(at + 2 * k, 2) ? this.u16(at + 2 * k) : undefined;
        case 8: return this.ok(at + 2 * k, 2) ? this.s16(at + 2 * k) : undefined;
        case 4: return this.ok(at + 4 * k, 4) ? this.u32(at + 4 * k) : undefined;
        case 9: return this.ok(at + 4 * k, 4) ? this.s32(at + 4 * k) : undefined;
        case 5: { if (!this.ok(at + 8 * k, 8)) return undefined; const d = this.u32(at + 8 * k + 4); return d ? this.u32(at + 8 * k) / d : 0; }
        case 10: { if (!this.ok(at + 8 * k, 8)) return undefined; const d = this.s32(at + 8 * k + 4); return d ? this.s32(at + 8 * k) / d : 0; }
        default: return undefined;
      }
    };
    if (type === 2) {
      if (!this.ok(at, count)) return undefined;
      let s = '';
      for (let k = 0; k < count && k < 4096; k++) { const c = this.u8(at + k); if (c === 0) break; s += String.fromCharCode(c); }
      return s.trim();
    }
    if (type === 7 && count > MAX_LIST) return undefined; // big binary blobs (maker notes) are read separately
    if (count === 1) return one(0);
    const out: number[] = [];
    for (let k = 0; k < n; k++) { const x = one(k); if (x === undefined) break; out.push(x); }
    return out;
  }
}

/** Reads a TIFF block that starts with "II*\0" or "MM\0*". */
export function readTiff(bytes: Uint8Array): TiffBlock | null {
  if (bytes.length < 8) return null;
  const little = bytes[0] === 0x49 && bytes[1] === 0x49;
  const big = bytes[0] === 0x4d && bytes[1] === 0x4d;
  if (!little && !big) return null;
  const r = new TiffReader(bytes, little);
  if (r.u16(2) !== 42) return null;
  const ifd0 = r.ifd(r.u32(4));
  const exifAt = ifd0.tags.get(0x8769), gpsAt = ifd0.tags.get(0x8825);
  return {
    bytes, little, ifd0,
    exif: typeof exifAt === 'number' ? r.ifd(exifAt) : undefined,
    gps: typeof gpsAt === 'number' ? r.ifd(gpsAt) : undefined,
  };
}

const TIFF_LE = [0x49, 0x49, 0x2a, 0x00];
const TIFF_BE = [0x4d, 0x4d, 0x00, 0x2a];

/** Finds every TIFF block inside some bytes (e.g. a camera's metadata box). */
export function findTiffBlocks(bytes: Uint8Array, max = 4): TiffBlock[] {
  const out: TiffBlock[] = [];
  for (let i = 0; i + 8 <= bytes.length && out.length < max; i++) {
    const b = bytes[i];
    if (b !== 0x49 && b !== 0x4d) continue;
    const sig = b === 0x49 ? TIFF_LE : TIFF_BE;
    if (bytes[i + 1] !== sig[1] || bytes[i + 2] !== sig[2] || bytes[i + 3] !== sig[3]) continue;
    const t = readTiff(bytes.subarray(i));
    if (t && t.ifd0.tags.size) { out.push(t); i += 8; }
  }
  return out;
}

/** EXIF inside a JPEG: the APP1 segment that starts with "Exif\0\0". */
export function exifFromJpeg(bytes: Uint8Array): TiffBlock | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let i = 2;
  while (i + 4 < bytes.length && bytes[i] === 0xff) {
    const marker = bytes[i + 1], len = (bytes[i + 2] << 8) | bytes[i + 3];
    if (marker === 0xe1 && bytes[i + 4] === 0x45 && bytes[i + 5] === 0x78 && bytes[i + 6] === 0x69 && bytes[i + 7] === 0x66) {
      return readTiff(bytes.subarray(i + 10, i + 2 + len));
    }
    if (marker === 0xda) break;
    i += 2 + len;
  }
  return null;
}
