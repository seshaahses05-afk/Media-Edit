// Canon maker notes: the camera-specific part of EXIF. Field positions were found by reading
// real EOS R6 Mark II clips and checking them against the camera (white balance set to
// Kelvin 4400 K) — see docs/METADATA_NOTES.md. Other Canon models may differ (unverified).
import { TiffReader, type TiffBlock } from './tiff-exif.js';

export interface CanonNotes {
  firmware?: string;
  imageType?: string;
  whiteBalance?: string;
  colorTemperature?: number;
  ownerName?: string;
}

const WB: Record<number, string> = {
  0: 'Auto', 1: 'Daylight', 2: 'Cloudy', 3: 'Tungsten', 4: 'Fluorescent', 5: 'Flash', 6: 'Custom',
  8: 'Shade', 9: 'Kelvin', 17: 'Under water', 23: 'Auto (white priority)',
};

export function readCanonNotes(t: TiffBlock): CanonNotes | undefined {
  const mn = t.exif?.offsets.get(0x927c);
  if (!mn) return undefined;
  const r = new TiffReader(t.bytes, t.little);
  const notes = r.ifd(mn.offset);
  const list = (tag: number) => {
    const v = notes.tags.get(tag);
    return Array.isArray(v) ? v.map((x) => (x > 32767 ? x - 65536 : x)) : undefined;
  };
  const out: CanonNotes = {};
  const text = (tag: number) => { const v = notes.tags.get(tag); return typeof v === 'string' && v ? v : undefined; };
  out.imageType = text(0x0006);
  out.firmware = text(0x0007)?.replace(/^Firmware Version\s*/i, '');
  out.ownerName = text(0x0009);
  const shot = list(0x0004);
  if (shot && shot.length > 7 && WB[shot[7]] !== undefined) out.whiteBalance = WB[shot[7]];
  const proc = list(0x00a0);
  if (proc && proc.length > 9 && proc[9] > 1000 && proc[9] < 20000) out.colorTemperature = proc[9];
  return out;
}
