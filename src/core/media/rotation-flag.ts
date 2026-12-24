// The rotation flag in an MP4 / MOV file: the 36-byte picture matrix in the video
// track's header ("tkhd"), the same flag a phone writes for a portrait video. Only those bytes are found and
// rewritten — picture, sound and every other byte stay as they are. The reader is strict on purpose: a file whose
// layout is not completely normal is refused, so nothing is ever written into a file we do not fully understand.
import type { ByteReader } from './mp4.js';

/** Files that carry the flag. */
export const FLAG_EXTS = new Set(['.mp4', '.mov', '.m4v', '.3gp', '.3g2']);
export const MATRIX_BYTES = 36;
const MAX_MOOV = 256 * 1024 * 1024;
const MAX_BOXES = 100000;
const ONE = 0x10000;
const W_ONE = 0x40000000;

export interface FlagSpot {
  /** Where the 36 bytes start in the file. */
  offset: number;
  bytes: Uint8Array;
  /** The turn the flag gives now, degrees clockwise. */
  cw: 0 | 90 | 180 | 270;
  /** The track's picture size before the turn. */
  width: number; height: number;
}
export type FlagCheck = { ok: true; spot: FlagSpot } | { ok: false; why: string };

interface Box { type: string; start: number; head: number; size: number }

const fourcc = (b: Uint8Array, at: number) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);
const printable = (t: string) => /^[\x20-\x7e\xa9]{4}$/.test(t);

/** Boxes from `from` to `to` in `b` that fill it exactly; null when they do not (a broken or unusual layout). */
function tile(b: Uint8Array, from: number, to: number): Box[] | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), out: Box[] = [];
  let pos = from;
  while (pos < to) {
    if (to - pos < 8 || out.length > MAX_BOXES) return null;
    let size = v.getUint32(pos), head = 8;
    if (size === 1) { if (to - pos < 16) return null; size = v.getUint32(pos + 8) * 2 ** 32 + v.getUint32(pos + 12); head = 16; }
    else if (size === 0) size = to - pos;
    const type = fourcc(b, pos + 4);
    if (size < head || pos + size > to || !printable(type)) return null;
    out.push({ type, start: pos, head, size });
    pos += size;
  }
  return out;
}

/** The top-level boxes of the whole file, read header by header; they must cover the file exactly. */
async function topLevel(r: ByteReader): Promise<Box[] | null> {
  const out: Box[] = [];
  let pos = 0;
  while (pos < r.size) {
    if (r.size - pos < 8 || out.length > MAX_BOXES) return null;
    const hd = await r.read(pos, 16), v = new DataView(hd.buffer, hd.byteOffset, hd.byteLength);
    if (hd.length < 8) return null;
    let size = v.getUint32(0), head = 8;
    if (size === 1) { if (hd.length < 16) return null; size = v.getUint32(8) * 2 ** 32 + v.getUint32(12); head = 16; }
    else if (size === 0) size = r.size - pos;
    const type = fourcc(hd, 4);
    if (size < head || pos + size > r.size || !printable(type)) return null;
    out.push({ type, start: pos, head, size });
    pos += size;
  }
  return out;
}

/** The turn a matrix gives (a, b, c, d in 16.16), or null for anything but a plain quarter turn (scaled, flipped …). */
export function matrixTurn(m: Uint8Array): 0 | 90 | 180 | 270 | null {
  const v = new DataView(m.buffer, m.byteOffset, m.byteLength), at = (i: number) => v.getInt32(i * 4);
  if (at(2) !== 0 || at(5) !== 0 || at(8) !== W_ONE) return null;
  const key = `${at(0)},${at(1)},${at(3)},${at(4)}`;
  const turns: Record<string, 0 | 90 | 180 | 270> = {
    [`${ONE},0,0,${ONE}`]: 0, [`0,${ONE},${-ONE},0`]: 90, [`${-ONE},0,0,${-ONE}`]: 180, [`0,${-ONE},${ONE},0`]: 270,
  };
  return key in turns ? turns[key] : null;
}

/** The matrix for a turn, as phones and QuickTime write it (the move keeps the turned picture in place). */
export function matrixFor(cw: 0 | 90 | 180 | 270, width: number, height: number): Uint8Array {
  const [a, b, c, d, x, y] = cw === 90 ? [0, ONE, -ONE, 0, height * ONE, 0]
    : cw === 180 ? [-ONE, 0, 0, -ONE, width * ONE, height * ONE]
      : cw === 270 ? [0, -ONE, ONE, 0, 0, width * ONE] : [ONE, 0, 0, ONE, 0, 0];
  const out = new Uint8Array(MATRIX_BYTES), v = new DataView(out.buffer);
  [a, b, 0, c, d, 0, x, y, W_ONE].forEach((n, i) => v.setInt32(i * 4, n));
  return out;
}

/** Finds the video track's rotation flag, or says why this file is left alone. */
export async function findRotationFlag(r: ByteReader): Promise<FlagCheck> {
  const odd = (why: string): FlagCheck => ({ ok: false, why });
  const top = await topLevel(r);
  if (!top) return odd('The file’s layout is not normal (it may be damaged or still being copied).');
  const moovs = top.filter((x) => x.type === 'moov');
  if (moovs.length !== 1) return odd('The file’s layout is not normal (no single header).');
  const mv = moovs[0];
  if (mv.size - mv.head > MAX_MOOV) return odd('The file’s header is too large to change safely.');
  const b = await r.read(mv.start + mv.head, mv.size - mv.head);
  if (b.length !== mv.size - mv.head) return odd('The file’s header could not be read.');
  const kids = tile(b, 0, b.length);
  if (!kids) return odd('The file’s header is not normal.');
  if (kids.some((k) => k.type === 'cmov')) return odd('The file’s header is compressed.');
  const videos: FlagSpot[] = [];
  for (const t of kids.filter((k) => k.type === 'trak')) {
    const inner = tile(b, t.start + t.head, t.start + t.size);
    if (!inner) return odd('A track header is not normal.');
    const tk = inner.filter((k) => k.type === 'tkhd'), md = inner.filter((k) => k.type === 'mdia');
    if (tk.length !== 1 || md.length !== 1) return odd('A track header is not normal.');
    const mdia = tile(b, md[0].start + md[0].head, md[0].start + md[0].size);
    const hdlr = mdia?.filter((k) => k.type === 'hdlr') ?? [];
    if (!mdia || hdlr.length !== 1 || hdlr[0].size - hdlr[0].head < 12) return odd('A track header is not normal.');
    if (fourcc(b, hdlr[0].start + hdlr[0].head + 8) !== 'vide') continue;
    const body = tk[0].start + tk[0].head, version = b[body], need = version === 1 ? 96 : 84;
    if (version > 1 || tk[0].size - tk[0].head < need) return odd('The video track header is not normal.');
    const m = body + (version === 1 ? 52 : 40), bytes = b.slice(m, m + MATRIX_BYTES), cw = matrixTurn(bytes);
    if (cw === null) return odd('The video already has an unusual turn, flip or scale in its header.');
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    videos.push({ offset: mv.start + mv.head + m, bytes, cw, width: Math.round(v.getUint32(m + 36) / ONE), height: Math.round(v.getUint32(m + 40) / ONE) });
  }
  if (videos.length !== 1) return odd(videos.length ? 'The file has more than one video track.' : 'The file has no video track.');
  if (!videos[0].width || !videos[0].height) return odd('The video track has no picture size.');
  return { ok: true, spot: videos[0] };
}

/** A turn by `deg` (multiples of 90, either way) added to `cw`. */
export function addTurn(cw: number, deg: number): 0 | 90 | 180 | 270 {
  return ((((cw + deg) % 360) + 360) % 360) as 0 | 90 | 180 | 270;
}
