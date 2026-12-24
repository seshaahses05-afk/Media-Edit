// Turns camera data (our own reader) + technical data (ffprobe) + header data (our MP4 reader)
// into readable groups for the Info Panel, and short values for the Details view columns.
import type { FullMetadata, MediaProbe, QuickCamera, TechMeta } from '../../shared/types.js';
import type { CameraMeta } from './camera-meta.js';
import { codecName } from './codec.js';

export interface FileFacts { name: string; folder: string; size: number; created: number; modified: number }


export function shutterText(s: number): string {
  if (s <= 0) return '—';
  return s < 1 ? `1/${Math.round(1 / s)}` : `${+s.toFixed(1)} s`;
}

const mbps = (bits?: number) => (bits ? `${(bits / 1e6).toFixed(bits < 1e7 ? 2 : 1)} Mbit/s` : undefined);
const kbps = (bits?: number) => (bits ? `${Math.round(bits / 1000)} kbit/s` : undefined);
const fmtNum = (n?: number, digits = 3) => (n === undefined ? undefined : String(+n.toFixed(digits)));

function size(n: number): string {
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = n, i = 0;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(i ? 1 : 0)} ${u[i]} (${n.toLocaleString('en')} bytes)`;
}

function when(ms: number): string {
  return ms ? new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—';
}

/** "2026:10:25 12:13:01" (EXIF) → "2026-10-25 12:13:01". */
const exifDate = (s: string) => s.replace(/^(\d{4}):(\d{2}):(\d{2})/, '$1-$2-$3');

function transfer(t?: string): string | undefined {
  if (!t) return undefined;
  if (t === 'smpte2084') return 'PQ — HDR10 (smpte2084)';
  if (t === 'arib-std-b67') return 'HLG — HDR (arib-std-b67)';
  return t;
}

function dur(sec?: number): string | undefined {
  if (!sec) return undefined;
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return `${h ? h + ':' : ''}${String(m).padStart(h ? 2 : 1, '0')}:${s.toFixed(2).padStart(5, '0')}`;
}

function gpsText(g: NonNullable<CameraMeta['gps']>): string {
  const lat = `${Math.abs(g.lat).toFixed(5)}° ${g.lat >= 0 ? 'N' : 'S'}`, lon = `${Math.abs(g.lon).toFixed(5)}° ${g.lon >= 0 ? 'E' : 'W'}`;
  return `${lat}, ${lon}${g.alt !== undefined ? ` · ${Math.round(g.alt)} m` : ''}`;
}

/** Tags already shown elsewhere (not repeated under "Other tags"). */
const SHOWN_TAGS = new Set(['timecode', 'creation_time', 'encoder', 'make', 'model', 'make-eng', 'model-eng', 'location', 'location-eng',
  'com.apple.quicktime.make', 'com.apple.quicktime.model', 'com.apple.quicktime.software', 'com.apple.quicktime.location.ISO6709',
  'com.apple.quicktime.creationdate']);

export function buildMetadata(file: FileFacts, probe: MediaProbe | null, cam: CameraMeta | null, tech: TechMeta | null): FullMetadata {
  const groups: FullMetadata['groups'] = [];
  const add = (title: string, rows: Array<[string, string | undefined]>) => {
    const kept = rows.filter((r): r is [string, string] => !!r[1] && r[1] !== 'unknown');
    if (kept.length) groups.push({ title, rows: kept });
  };
  const c = cam ?? { sources: [] };
  // Photos have no meaningful bitrate or audio: drop those values ffprobe reports for them.
  const still = /\.(jpe?g|png|gif|bmp|webp|avif|heic|heif|tiff?|dng|cr2|cr3|nef|nrw|arw|raf|orf|rw2|pef|srw|psd)$/i.test(file.name);
  const v = tech?.video ? { ...tech.video, bitrate: still ? undefined : tech.video.bitrate } : undefined;

  const cameraName = [c.make, c.model && !c.model.toLowerCase().startsWith((c.make ?? '').toLowerCase()) ? c.model : c.model && !c.make ? c.model : undefined]
    .filter(Boolean).join(' ') || c.model;
  add('Camera', [
    ['Camera', c.model && c.make && c.model.toLowerCase().startsWith(c.make.toLowerCase()) ? c.model : cameraName],
    ['Serial number', c.serial],
    ['Firmware', c.firmware],
    ['Software', c.software],
    ['Owner', c.owner],
    ['Copyright', c.copyright],
  ]);
  add('Exposure', [
    ['ISO', c.iso !== undefined ? String(c.iso) : undefined],
    ['Shutter speed', c.shutter !== undefined ? shutterText(c.shutter) : undefined],
    ['Aperture', c.aperture ? `f/${+c.aperture.toFixed(1)}` : undefined],
    ['Exposure mode', c.exposureProgram],
    ['Metering', c.metering],
    ['Exposure comp.', c.exposureComp !== undefined ? `${c.exposureComp > 0 ? '+' : ''}${+c.exposureComp.toFixed(2)} EV` : undefined],
    ['Flash', c.flash],
  ]);
  add('Lens', [
    ['Lens', c.lens],
    ['Lens serial', c.lensSerial],
    ['Focal length', c.focalLength ? `${+c.focalLength.toFixed(1)} mm${c.focal35 ? ` (${c.focal35} mm full-frame equiv.)` : ''}` : undefined],
  ]);
  add('Colour & white balance', [
    ['White balance', c.whiteBalance],
    ['Colour temperature', c.colorTemperature ? `${c.colorTemperature} K` : undefined],
    ['Picture profile / gamma', c.pictureProfile],
    ['Colour gamut', c.colorGamut],
    ['Bit depth', v?.bitDepth ? `${v.bitDepth}-bit` : undefined],
    ['Chroma subsampling', v?.chroma],
    ['Pixel format', v?.pixelFormat],
    ['Colour range', v?.colorRange === 'pc' ? 'Full (0–255)' : v?.colorRange === 'tv' ? 'Limited (16–235)' : v?.colorRange],
    ['Colour matrix', v?.colorSpace],
    ['Transfer', transfer(v?.colorTransfer)],
    ['Primaries', v?.colorPrimaries],
  ]);
  const w = v?.width ?? probe?.width, h = v?.height ?? probe?.height;
  const fps = v?.fps ?? probe?.fps;
  const vfr = probe?.variableFrameRate || (v?.fps && v.avgFps && Math.abs(v.fps - v.avgFps) > 0.01);
  add('Video', [
    ['Codec', v?.codec ?? codecName(probe?.videoCodec)],
    ['Profile / level', v?.profile ? `${v.profile}${v.level ? ` @ ${(v.level / 10).toFixed(1)}` : ''}` : undefined],
    ['Resolution', w && h ? `${w} × ${h}` : undefined],
    ['Aspect ratio', v?.displayAspect && v.displayAspect !== '0:1' ? v.displayAspect : undefined],
    ['Frame rate', fps ? `${fmtNum(fps)} fps${vfr ? ' (variable)' : ''}` : undefined],
    ['Scan', v?.scan === 'progressive' ? 'Progressive' : v?.scan ? `Interlaced (${v.scan})` : undefined],
    ['Video bitrate', mbps(v?.bitrate)],
    ['Frames', v?.frames ? v.frames.toLocaleString('en') : undefined],
    ['Rotation', v?.rotation ? `${v.rotation}°` : probe?.rotation ? `${probe.rotation}°` : undefined],
    ['Encoder', v?.encoder ?? tech?.tags.encoder],
  ]);
  (tech?.audio ?? []).forEach((a, i, all) => add(all.length > 1 ? `Audio ${i + 1}` : 'Audio', [
    ['Codec', a.profile ? `${a.codec} (${a.profile})` : a.codec],
    ['Sample rate', a.sampleRate ? `${a.sampleRate / 1000} kHz` : undefined],
    ['Channels', a.channels ? `${a.channels}${a.layout ? ` (${a.layout})` : ''}` : undefined],
    ['Bit depth', a.bitDepth ? `${a.bitDepth}-bit` : undefined],
    ['Bitrate', kbps(a.bitrate)],
    ['Language', a.language && a.language !== 'und' ? a.language : undefined],
  ]));
  if (!tech && probe?.audioCodec) add('Audio', [['Codec', codecName(probe.audioCodec)]]);
  add('Time & place', [
    ['Recorded', c.dateTaken ? exifDate(c.dateTaken) : probe?.creationTime ? when(probe.creationTime) : tech?.tags.creation_time],
    ['Time zone', c.timeZone],
    ['Timecode', tech?.timecode],
    ['Duration', dur(tech?.durationSec ?? probe?.durationSec)],
    ['Location', c.gps ? gpsText(c.gps) : undefined],
  ]);
  add('File', [
    ['Name', file.name],
    ['Folder', file.folder],
    ['Size', size(file.size)],
    ['Container', still ? undefined : tech?.container],
    ['Overall bitrate', still ? undefined : mbps(tech?.overallBitrate)],
    ['Created', when(file.created)],
    ['Modified', when(file.modified)],
  ]);
  const other = Object.entries(tech?.tags ?? {}).filter(([k, val]) => !SHOWN_TAGS.has(k) && val.trim());
  if (other.length) add('Other tags', other.map(([k, val]) => [k, val]));

  const quick: QuickCamera = {
    camera: c.model ?? c.make,
    iso: c.iso !== undefined ? String(c.iso) : undefined,
    shutter: c.shutter !== undefined ? shutterText(c.shutter) : undefined,
    aperture: c.aperture ? `f/${+c.aperture.toFixed(1)}` : undefined,
    kelvin: c.colorTemperature ? `${c.colorTemperature} K` : undefined,
    lens: c.lens,
    focal: c.focalLength ? `${+c.focalLength.toFixed(0)} mm` : undefined,
    whiteBalance: c.whiteBalance,
    profile: c.pictureProfile,
    bitrate: still ? undefined : mbps(v?.bitrate ?? tech?.overallBitrate),
    codec: codecName(probe?.videoCodec) ?? v?.codec,
  };
  return { groups, quick, sources: [...c.sources, ...(tech ? ['ffprobe'] : [])], ffprobe: !!tech };
}
