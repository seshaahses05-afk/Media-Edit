// Reads one file out of a .zip (the Playback pack takes ffmpeg.dll out of Electron's own package).
// Only what that needs: the central directory, stored or deflated entries, no zip64, no encryption. The size is
// limited and the CRC is checked, so a damaged or hostile zip gives an error, never a half file.
import { open } from 'node:fs/promises';
import { inflateRawSync, crc32 } from 'node:zlib';

const EOCD = 0x06054b50, CENTRAL = 0x02014b50, LOCAL = 0x04034b50;

export interface ZipEntryLimit { maxBytes: number }

/**
 * The bytes of `name` (compared without letter case, at the zip's top level only), or an error text. `maxBytes`
 * limits the unpacked size.
 */
export async function readZipEntry(zipPath: string, name: string, limit: ZipEntryLimit): Promise<Buffer | string> {
  const fh = await open(zipPath, 'r');
  try {
    const size = (await fh.stat()).size;
    if (size < 22) return 'not a zip file';
    // The end record is in the last 64 KB + 22 bytes (its comment is at most 64 KB).
    const tailLen = Math.min(size, 65557), tail = Buffer.alloc(tailLen);
    await fh.read(tail, 0, tailLen, size - tailLen);
    let e = -1;
    for (let i = tailLen - 22; i >= 0; i--) if (tail.readUInt32LE(i) === EOCD) { e = i; break; }
    if (e < 0) return 'not a zip file';
    const count = tail.readUInt16LE(e + 10), cdSize = tail.readUInt32LE(e + 12), cdOffset = tail.readUInt32LE(e + 16);
    if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) return 'this zip format is not supported';
    if (cdOffset + cdSize > size || cdSize > 64 * 1024 * 1024) return 'the zip file is damaged';
    const cd = Buffer.alloc(cdSize);
    await fh.read(cd, 0, cdSize, cdOffset);
    const want = name.toLowerCase();
    for (let p = 0, n = 0; n < count; n++) {
      if (p + 46 > cd.length || cd.readUInt32LE(p) !== CENTRAL) return 'the zip file is damaged';
      const flags = cd.readUInt16LE(p + 8), method = cd.readUInt16LE(p + 10), crc = cd.readUInt32LE(p + 16);
      const packed = cd.readUInt32LE(p + 20), unpacked = cd.readUInt32LE(p + 24);
      const nameLen = cd.readUInt16LE(p + 28), extraLen = cd.readUInt16LE(p + 30), commentLen = cd.readUInt16LE(p + 32);
      const local = cd.readUInt32LE(p + 42);
      const entry = cd.toString('utf8', p + 46, p + 46 + nameLen);
      p += 46 + nameLen + extraLen + commentLen;
      if (entry.toLowerCase() !== want) continue;
      if (flags & 1) return 'the file in the zip is encrypted';
      if (method !== 0 && method !== 8) return 'the file in the zip is packed in a way that is not supported';
      if (unpacked > limit.maxBytes || packed > limit.maxBytes) return 'the file in the zip is too big';
      const head = Buffer.alloc(30);
      await fh.read(head, 0, 30, local);
      if (head.readUInt32LE(0) !== LOCAL) return 'the zip file is damaged';
      const start = local + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
      if (start + packed > size) return 'the zip file is damaged';
      const data = Buffer.alloc(packed);
      await fh.read(data, 0, packed, start);
      let out: Buffer;
      try { out = method === 0 ? data : inflateRawSync(data, { maxOutputLength: limit.maxBytes }); } catch { return 'the zip file is damaged'; }
      if (out.length !== unpacked || (crc32(out) >>> 0) !== crc) return 'the zip file is damaged';
      return out;
    }
    return `${name} is not in this zip`;
  } finally {
    await fh.close();
  }
}
