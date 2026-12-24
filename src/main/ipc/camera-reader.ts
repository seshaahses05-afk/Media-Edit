// Finds a file's camera metadata blocks and hands them to core/media/camera-meta.ts.
// Only small parts of the file are read (headers and metadata boxes — never the video data).
import { open, type FileHandle } from 'node:fs/promises';
import { buildCameraMeta, type CameraMeta, type CameraSources } from '../../core/media/camera-meta.js';
import { exifFromJpeg, findTiffBlocks, readTiff } from '../../core/media/tiff-exif.js';
import { extOf } from '../../shared/media-types.js';

const ISO_MEDIA = new Set(['mp4', 'm4v', 'mov', '3gp', 'cr3', 'heic', 'heif', 'avif']);
const TIFF_BASED = new Set(['tif', 'tiff', 'nef', 'nrw', 'arw', 'sr2', 'dng', 'pef', 'srw', 'orf', 'erf', 'kdc', '3fr', 'iiq', 'mef']);
const JPEG = new Set(['jpg', 'jpeg', 'jpe']);
/** Metadata boxes larger than this are skipped (they would be media data, not metadata). */
const MAX_META_BOX = 8 * 1024 * 1024;
const CONTAINERS = new Set(['moov', 'udta', 'meta', 'trak']);

async function readAt(fh: FileHandle, pos: number, len: number): Promise<Uint8Array> {
  const buf = Buffer.alloc(len);
  const { bytesRead } = await fh.read(buf, 0, len, pos);
  return new Uint8Array(buf.buffer, buf.byteOffset, bytesRead);
}

const latin1 = (b: Uint8Array) => Buffer.from(b.buffer, b.byteOffset, b.byteLength).toString('latin1');
const utf8 = (b: Uint8Array) => Buffer.from(b.buffer, b.byteOffset, b.byteLength).toString('utf8');

/** QuickTime text atom (©mak, ©mod, ©xyz…): 2-byte length, 2-byte language, then text. */
function quickTimeText(body: Uint8Array): string | undefined {
  if (body.length < 4) return undefined;
  const len = (body[0] << 8) | body[1];
  if (len > 0 && len <= body.length - 4) return utf8(body.subarray(4, 4 + len)).replace(/\0+$/, '');
  const s = utf8(body).replace(/[\0-\x1f]+/g, ' ').trim();
  return s || undefined;
}

/** Walks MP4 / MOV / CR3 boxes, collecting metadata boxes (uuid, udta, meta, XMP). */
async function scanIsoMedia(fh: FileHandle, size: number, src: CameraSources): Promise<void> {
  const tt: Record<string, string> = {};
  const blobs: Uint8Array[] = [];
  const walk = async (from: number, to: number, depth: number): Promise<void> => {
    let pos = from;
    while (pos + 8 <= to && depth < 6) {
      const h = await readAt(fh, pos, 16);
      if (h.length < 8) return;
      let sz = ((h[0] << 24) >>> 0) + (h[1] << 16) + (h[2] << 8) + h[3];
      const type = latin1(h.subarray(4, 8));
      let hdr = 8;
      if (sz === 1) { sz = Number(Buffer.from(h).readBigUInt64BE(8)); hdr = 16; } else if (sz === 0) sz = to - pos;
      if (sz < hdr) return;
      if (CONTAINERS.has(type)) {
        await walk(pos + hdr + (type === 'meta' && depth > 0 ? 4 : 0), pos + sz, depth + 1);
      } else if (sz <= MAX_META_BOX && (type === 'uuid' || type === 'XMP_' || type === 'xml ' || type === 'keys' || type === 'ilst'
        || type.charCodeAt(0) === 0xa9 || ['manu', 'modl', 'FIRM', 'CAME', 'NCDT', 'MVTG'].includes(type))) {
        const body = await readAt(fh, pos + hdr, sz - hdr);
        if (type.charCodeAt(0) === 0xa9) { const t = quickTimeText(body); if (t) tt[type] = t; }
        else if (type === 'manu' || type === 'modl') { const t = quickTimeText(body); if (t) tt[type] = t; }
        else if (type === 'FIRM') tt.firmware = latin1(body).replace(/\0+$/, '').trim();
        else blobs.push(body);
      }
      pos += sz;
    }
  };
  await walk(0, size, 0);
  for (const b of blobs) {
    src.tiffs.push(...findTiffBlocks(b));
    const text = latin1(b);
    const x = text.indexOf('<x:xmpmeta');
    if (x >= 0 && !src.xmp) { const end = text.indexOf('</x:xmpmeta>', x); src.xmp = utf8(b.subarray(x, end > x ? end + 12 : b.length)); }
    const s = text.indexOf('<NonRealTimeMeta');
    if (s >= 0 && !src.sonyXml) { const end = text.indexOf('</NonRealTimeMeta>', s); src.sonyXml = utf8(b.subarray(s, end > s ? end + 18 : b.length)); }
  }
  src.textTags = tt;
}

export async function readCameraMeta(path: string): Promise<CameraMeta | null> {
  const ext = extOf(path);
  let fh: FileHandle | undefined;
  try {
    fh = await open(path, 'r');
    const { size } = await fh.stat();
    const src: CameraSources = { tiffs: [] };
    if (JPEG.has(ext)) {
      const head = await readAt(fh, 0, Math.min(size, 512 * 1024));
      const t = exifFromJpeg(head);
      if (t) src.tiffs.push(t);
      const text = latin1(head);
      const x = text.indexOf('<x:xmpmeta');
      if (x >= 0) src.xmp = utf8(head.subarray(x, text.indexOf('</x:xmpmeta>', x) + 12));
    } else if (TIFF_BASED.has(ext)) {
      const t = readTiff(await readAt(fh, 0, Math.min(size, 2 * 1024 * 1024)));
      if (t) src.tiffs.push(t);
    } else if (ISO_MEDIA.has(ext)) {
      await scanIsoMedia(fh, size, src);
    } else {
      return null;
    }
    return buildCameraMeta(src);
  } catch {
    return null;
  } finally {
    await fh?.close();
  }
}
