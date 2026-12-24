// Camera metadata from every place a camera may store it, merged into one readable record:
// EXIF (+ Canon maker notes), XMP (DJI, Adobe…), Sony's XML block, and QuickTime text tags
// (phones, DJI, GoPro). Pure code: the app process supplies the bytes and text it found.
import { readCanonNotes } from './makernote-canon.js';
import type { TiffBlock, TagValue } from './tiff-exif.js';

export interface CameraMeta {
  make?: string;
  model?: string;
  serial?: string;
  firmware?: string;
  software?: string;
  owner?: string;
  copyright?: string;
  lens?: string;
  lensSerial?: string;
  focalLength?: number;
  focal35?: number;
  iso?: number;
  /** Seconds. */
  shutter?: number;
  aperture?: number;
  exposureProgram?: string;
  metering?: string;
  exposureComp?: number;
  flash?: string;
  whiteBalance?: string;
  /** Kelvin. */
  colorTemperature?: number;
  /** Gamma / picture profile, e.g. "S-Log3", "C-Log 3". */
  pictureProfile?: string;
  colorGamut?: string;
  dateTaken?: string;
  timeZone?: string;
  gps?: { lat: number; lon: number; alt?: number };
  /** Where the values came from, e.g. ["EXIF", "Canon maker notes"]. */
  sources: string[];
}

const PROGRAM: Record<number, string> = { 1: 'Manual', 2: 'Program AE', 3: 'Aperture priority', 4: 'Shutter priority', 5: 'Creative', 6: 'Action', 7: 'Portrait', 8: 'Landscape' };
const METERING: Record<number, string> = { 1: 'Average', 2: 'Center-weighted', 3: 'Spot', 4: 'Multi-spot', 5: 'Evaluative / matrix', 6: 'Partial' };

const num = (v: TagValue | undefined): number | undefined => (typeof v === 'number' ? v : Array.isArray(v) && typeof v[0] === 'number' ? v[0] : undefined);
const str = (v: TagValue | undefined): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/** "Canon EOS R6m2" → "Canon EOS R6 Mark II" (Canon's short form in video files). */
export function prettyModel(make: string | undefined, model: string): string {
  if (/canon/i.test(make ?? model)) return model.replace(/m([2-4])$/, (_m, n: string) => ` Mark ${['', '', 'II', 'III', 'IV'][Number(n)]}`);
  return model;
}

function dms(v: TagValue | undefined, ref: TagValue | undefined): number | undefined {
  if (!Array.isArray(v) || v.length < 3) return undefined;
  const d = v[0] + v[1] / 60 + v[2] / 3600;
  return ref === 'S' || ref === 'W' ? -d : d;
}

function fromTiff(t: TiffBlock, m: CameraMeta): void {
  // CR3 files split EXIF into several TIFF blocks; settings may sit in IFD0 of a later block.
  const tags = new Map<number, TagValue>([...t.ifd0.tags, ...(t.exif?.tags ?? [])]);
  const g = (n: number) => tags.get(n);
  m.make ??= str(g(0x010f));
  const model = str(g(0x0110));
  if (model && !m.model) m.model = prettyModel(m.make, model);
  m.software ??= str(g(0x0131));
  m.copyright ??= str(g(0x8298));
  m.owner ??= str(g(0xa430)) ?? str(g(0x013b));
  m.serial ??= str(g(0xa431));
  m.lens ??= str(g(0xa434));
  m.lensSerial ??= str(g(0xa435));
  m.focalLength ??= num(g(0x920a));
  const f35 = num(g(0xa405));
  if (f35) m.focal35 ??= f35;
  m.iso ??= num(g(0x8827)) ?? num(g(0x8832));
  m.shutter ??= num(g(0x829a));
  m.aperture ??= num(g(0x829d));
  const prog = num(g(0x8822));
  if (prog !== undefined) m.exposureProgram ??= PROGRAM[prog];
  const meter = num(g(0x9207));
  if (meter !== undefined) m.metering ??= METERING[meter];
  const comp = num(g(0x9204));
  if (comp !== undefined) m.exposureComp ??= comp;
  const flash = num(g(0x9209));
  if (flash !== undefined) m.flash ??= flash & 1 ? 'Fired' : 'Did not fire';
  const wb = num(g(0xa403));
  if (wb !== undefined) m.whiteBalance ??= wb === 1 ? 'Manual' : 'Auto';
  m.dateTaken ??= str(g(0x9003)) ?? str(g(0x0132));
  m.timeZone ??= str(g(0x9011)) ?? str(g(0x9010));
  if (t.gps) {
    const lat = dms(t.gps.tags.get(2), t.gps.tags.get(1)), lon = dms(t.gps.tags.get(4), t.gps.tags.get(3));
    if (lat !== undefined && lon !== undefined && (lat || lon)) {
      const alt = num(t.gps.tags.get(6));
      m.gps ??= { lat, lon, alt: alt !== undefined ? (t.gps.tags.get(5) === 1 ? -alt : alt) : undefined };
    }
  }
  if (!m.sources.includes('EXIF')) m.sources.push('EXIF');
  if (/canon/i.test(m.make ?? '')) {
    const c = readCanonNotes(t);
    if (c) {
      m.firmware ??= c.firmware;
      if (c.whiteBalance) m.whiteBalance = c.whiteBalance;   // more precise than EXIF's Auto/Manual
      m.colorTemperature ??= c.colorTemperature;
      m.owner ??= c.ownerName;
      if (!m.sources.includes('Canon maker notes')) m.sources.push('Canon maker notes');
    }
  }
}

/** First value of an XMP property, written as <ns:Name>…</ns:Name>, ns:Name="…", or inside rdf:li. */
function xmpValue(xmp: string, name: string): string | undefined {
  const esc = name.replace('.', '\\.');
  const attr = new RegExp(`${esc}="([^"]*)"`).exec(xmp);
  if (attr) return attr[1].trim() || undefined;
  const el = new RegExp(`<${esc}>([\\s\\S]*?)</${esc}>`).exec(xmp);
  if (!el) return undefined;
  const li = /<rdf:li[^>]*>([^<]*)<\/rdf:li>/.exec(el[1]);
  return (li ? li[1] : el[1]).trim() || undefined;
}

function ratio(s: string | undefined): number | undefined {
  if (!s) return undefined;
  const m = /^(-?[\d.]+)\/([\d.]+)$/.exec(s);
  const v = m ? Number(m[1]) / Number(m[2]) : Number(s);
  return Number.isFinite(v) ? v : undefined;
}

function fromXmp(xmp: string, m: CameraMeta): void {
  m.make ??= xmpValue(xmp, 'tiff:Make');
  const model = xmpValue(xmp, 'tiff:Model');
  if (model && !m.model) m.model = prettyModel(m.make, model);
  m.lens ??= xmpValue(xmp, 'aux:Lens') ?? xmpValue(xmp, 'exifEX:LensModel');
  m.serial ??= xmpValue(xmp, 'aux:SerialNumber') ?? xmpValue(xmp, 'exifEX:BodySerialNumber');
  m.iso ??= ratio(xmpValue(xmp, 'exif:ISOSpeedRatings') ?? xmpValue(xmp, 'exifEX:PhotographicSensitivity'));
  m.shutter ??= ratio(xmpValue(xmp, 'exif:ExposureTime'));
  m.aperture ??= ratio(xmpValue(xmp, 'exif:FNumber'));
  m.focalLength ??= ratio(xmpValue(xmp, 'exif:FocalLength'));
  m.software ??= xmpValue(xmp, 'xmp:CreatorTool');
  m.colorTemperature ??= ratio(xmpValue(xmp, 'crs:Temperature'));
  const lat = ratio(xmpValue(xmp, 'drone-dji:GpsLatitude')), lon = ratio(xmpValue(xmp, 'drone-dji:GpsLongitude') ?? xmpValue(xmp, 'drone-dji:GpsLongtitude'));
  if (lat !== undefined && lon !== undefined) m.gps ??= { lat, lon, alt: ratio(xmpValue(xmp, 'drone-dji:AbsoluteAltitude')) };
  m.sources.push('XMP');
}

/** Sony XAVC / XAVC S "NonRealTimeMeta" XML (UNVERIFIED: no Sony sample checked yet). */
function fromSonyXml(xml: string, m: CameraMeta): void {
  const attr = (el: string, a: string) => new RegExp(`<${el}\\b[^>]*\\b${a}="([^"]*)"`).exec(xml)?.[1];
  const item = (name: string) => new RegExp(`<Item\\s+name="${name}"\\s+value="([^"]*)"`).exec(xml)?.[1];
  m.make ??= attr('Device', 'manufacturer');
  m.model ??= attr('Device', 'modelName');
  m.serial ??= attr('Device', 'serialNo');
  m.lens ??= attr('Lens', 'modelName');
  const gamma = item('CaptureGammaEquation');
  if (gamma) m.pictureProfile ??= gamma;
  const gamut = item('CaptureColorPrimaries');
  if (gamut) m.colorGamut ??= gamut;
  m.sources.push('Sony XML');
}

/** "+12.9716+077.5946+920.000/" (ISO 6709, used by phones and DJI). */
export function parseIso6709(s: string): CameraMeta['gps'] | undefined {
  const m = /^([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)?/.exec(s.trim());
  return m ? { lat: Number(m[1]), lon: Number(m[2]), alt: m[3] ? Number(m[3]) : undefined } : undefined;
}

export interface CameraSources {
  tiffs: TiffBlock[];
  xmp?: string;
  sonyXml?: string;
  /** QuickTime text tags: "©mak" / "manu" / "com.apple.quicktime.make" etc. → value. */
  textTags?: Record<string, string>;
}

export function buildCameraMeta(src: CameraSources): CameraMeta | null {
  const m: CameraMeta = { sources: [] };
  for (const t of src.tiffs) fromTiff(t, m);
  if (src.xmp) fromXmp(src.xmp, m);
  if (src.sonyXml) fromSonyXml(src.sonyXml, m);
  const tt = src.textTags ?? {};
  const tag = (...keys: string[]) => keys.map((k) => tt[k]).find((v) => v && v.trim())?.trim();
  if (Object.keys(tt).length) {
    const make = tag('©mak', 'manu', 'make', 'com.apple.quicktime.make', 'com.android.manufacturer');
    const model = tag('©mod', 'modl', 'model', 'com.apple.quicktime.model', 'com.android.model');
    m.make ??= make;
    if (model && !m.model) m.model = prettyModel(m.make, model);
    m.software ??= tag('©swr', 'com.apple.quicktime.software', 'encoder', 'firmware');
    m.lens ??= tag('com.apple.quicktime.camera.lens_model');
    const loc = tag('©xyz', 'location', 'com.apple.quicktime.location.ISO6709');
    if (loc) m.gps ??= parseIso6709(loc);
    if (make || model || loc) m.sources.push('QuickTime tags');
  }
  const any = Object.entries(m).some(([k, v]) => k !== 'sources' && v !== undefined);
  return any ? m : null;
}
