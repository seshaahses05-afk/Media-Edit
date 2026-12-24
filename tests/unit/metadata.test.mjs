// Tests for our own camera metadata reader (EXIF, Canon maker notes, XMP, Sony XML, QuickTime tags).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const dist = '../../dist/node';
const { readTiff, findTiffBlocks, exifFromJpeg } = require(`${dist}/core/media/tiff-exif.js`);
const { buildCameraMeta, parseIso6709, prettyModel } = require(`${dist}/core/media/camera-meta.js`);
const { shutterText, buildMetadata } = require(`${dist}/core/media/metadata-format.js`);

/** Builds a little-endian TIFF: IFD0 → EXIF IFD → Canon maker note IFD. */
function canonTiff({ wb = 9, kelvin = 4400 } = {}) {
  const parts = [];
  let size = 8;
  const alloc = (n) => { const at = size; size += n + (n % 2); return at; };
  const ifdSize = (n) => 2 + n * 12 + 4;
  const ifd0At = alloc(ifdSize(3));
  const make = 'Canon\0', model = 'Canon EOS R6m2\0', lens = 'RF24-105mm F4-7.1 IS STM\0';
  const makeAt = alloc(make.length), modelAt = alloc(model.length);
  const exifAt = alloc(ifdSize(6));
  const lensAt = alloc(lens.length), expAt = alloc(8), fnAt = alloc(8), focalAt = alloc(8);
  const mnAt = alloc(ifdSize(2));
  const shotAt = alloc(2 * 10), procAt = alloc(2 * 12);
  const b = Buffer.alloc(size);
  b.write('II', 0, 'latin1'); b.writeUInt16LE(42, 2); b.writeUInt32LE(ifd0At, 4);
  const entries = (at, list) => {
    b.writeUInt16LE(list.length, at);
    list.forEach(([tag, type, count, value], i) => {
      const e = at + 2 + i * 12;
      b.writeUInt16LE(tag, e); b.writeUInt16LE(type, e + 2); b.writeUInt32LE(count, e + 4);
      if (type === 3 && count === 1) b.writeUInt16LE(value, e + 8); else b.writeUInt32LE(value, e + 8);
    });
  };
  entries(ifd0At, [[0x010f, 2, make.length, makeAt], [0x0110, 2, model.length, modelAt], [0x8769, 4, 1, exifAt]]);
  b.write(make, makeAt, 'latin1'); b.write(model, modelAt, 'latin1');
  entries(exifAt, [[0x829a, 5, 1, expAt], [0x829d, 5, 1, fnAt], [0x8827, 3, 1, 800], [0x920a, 5, 1, focalAt], [0x927c, 7, 30, mnAt], [0xa434, 2, lens.length, lensAt]]);
  b.write(lens, lensAt, 'latin1');
  b.writeUInt32LE(1, expAt); b.writeUInt32LE(50, expAt + 4);
  b.writeUInt32LE(56, fnAt); b.writeUInt32LE(10, fnAt + 4);
  b.writeUInt32LE(54, focalAt); b.writeUInt32LE(1, focalAt + 4);
  entries(mnAt, [[0x0004, 3, 10, shotAt], [0x00a0, 3, 12, procAt]]);
  b.writeUInt16LE(wb, shotAt + 7 * 2);
  b.writeUInt16LE(kelvin, procAt + 9 * 2);
  return b;
}

test('EXIF + Canon maker notes: camera, exposure, lens, white balance and Kelvin', () => {
  const t = readTiff(canonTiff());
  const m = buildCameraMeta({ tiffs: [t] });
  assert.equal(m.make, 'Canon');
  assert.equal(m.model, 'Canon EOS R6 Mark II');
  assert.equal(m.iso, 800);
  assert.equal(shutterText(m.shutter), '1/50');
  assert.equal(m.aperture, 5.6);
  assert.equal(m.focalLength, 54);
  assert.equal(m.lens, 'RF24-105mm F4-7.1 IS STM');
  assert.equal(m.whiteBalance, 'Kelvin');
  assert.equal(m.colorTemperature, 4400);
  assert.deepEqual(m.sources, ['EXIF', 'Canon maker notes']);
});

test('TIFF blocks are found inside a camera metadata box, and inside a JPEG', () => {
  const tiff = canonTiff({ wb: 1, kelvin: 0 });
  const box = Buffer.concat([Buffer.from('CNCVCanonMP4 ... CNDA\0\0', 'latin1'), tiff]);
  const found = findTiffBlocks(new Uint8Array(box));
  assert.equal(found.length, 1);
  assert.equal(buildCameraMeta({ tiffs: found }).whiteBalance, 'Daylight');
  const app1 = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const len = app1.length + 2;
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1, len >> 8, len & 0xff]), app1, Buffer.from([0xff, 0xd9])]);
  assert.equal(exifFromJpeg(new Uint8Array(jpeg)).ifd0.tags.get(0x010f), 'Canon');
});

test('XMP (e.g. DJI drones), Sony XML and QuickTime phone tags', () => {
  const xmp = '<x:xmpmeta><rdf:Description tiff:Make="DJI" tiff:Model="FC3582" drone-dji:GpsLatitude="12.9716" drone-dji:GpsLongitude="77.5946" drone-dji:AbsoluteAltitude="+920.5"><exif:ISOSpeedRatings><rdf:Seq><rdf:li>100</rdf:li></rdf:Seq></exif:ISOSpeedRatings><exif:ExposureTime>1/240</exif:ExposureTime></rdf:Description></x:xmpmeta>';
  const d = buildCameraMeta({ tiffs: [], xmp });
  assert.deepEqual([d.make, d.model, d.iso, shutterText(d.shutter)], ['DJI', 'FC3582', 100, '1/240']);
  assert.deepEqual(d.gps, { lat: 12.9716, lon: 77.5946, alt: 920.5 });

  const sony = '<NonRealTimeMeta><Device manufacturer="Sony" modelName="ILCE-7SM3" serialNo="123"/><Lens modelName="FE 24-70mm F2.8 GM II"/><AcquisitionRecord><Group name="CameraUnitMetadataSet"><Item name="CaptureGammaEquation" value="s-log3-cine"/><Item name="CaptureColorPrimaries" value="S-Gamut3.Cine"/></Group></AcquisitionRecord></NonRealTimeMeta>';
  const s = buildCameraMeta({ tiffs: [], sonyXml: sony });
  assert.deepEqual([s.make, s.model, s.lens, s.pictureProfile, s.colorGamut], ['Sony', 'ILCE-7SM3', 'FE 24-70mm F2.8 GM II', 's-log3-cine', 'S-Gamut3.Cine']);

  const phone = buildCameraMeta({ tiffs: [], textTags: { 'com.apple.quicktime.make': 'Apple', 'com.apple.quicktime.model': 'iPhone 15 Pro', 'com.apple.quicktime.location.ISO6709': '+12.9716+077.5946+920.000/' } });
  assert.deepEqual([phone.make, phone.model, phone.gps.lat], ['Apple', 'iPhone 15 Pro', 12.9716]);
  assert.deepEqual(parseIso6709('-33.8688+151.2093/'), { lat: -33.8688, lon: 151.2093, alt: undefined });
  assert.equal(prettyModel('Canon', 'Canon EOS R5m2'), 'Canon EOS R5 Mark II');
  assert.equal(buildCameraMeta({ tiffs: [] }), null);
});

test('grouped details and short column values', () => {
  const cam = buildCameraMeta({ tiffs: [readTiff(canonTiff())] });
  const tech = {
    container: 'QuickTime / MOV', durationSec: 6.52, overallBitrate: 116705011,
    video: { codec: 'H.264', profile: 'High', level: 51, width: 3840, height: 2160, fps: 25, avgFps: 25, bitDepth: 10, chroma: '4:2:2', colorTransfer: 'arib-std-b67', colorRange: 'tv', scan: 'progressive', bitrate: 115778326 },
    audio: [{ codec: 'AAC', sampleRate: 48000, channels: 2, layout: 'stereo', bitrate: 253374 }],
    timecode: '16:13:01:17', tags: { creation_time: 'x', major_brand: 'mp42' },
  };
  const m = buildMetadata({ name: 'A.MP4', folder: 'X', size: 1000, created: 0, modified: 0 }, null, cam, tech);
  const titles = m.groups.map((g) => g.title);
  assert.deepEqual(titles, ['Camera', 'Exposure', 'Lens', 'Colour & white balance', 'Video', 'Audio', 'Time & place', 'File', 'Other tags']);
  const row = (g, k) => m.groups.find((x) => x.title === g).rows.find((r) => r[0] === k)?.[1];
  assert.equal(row('Colour & white balance', 'Colour temperature'), '4400 K');
  assert.equal(row('Colour & white balance', 'Transfer'), 'HLG — HDR (arib-std-b67)');
  assert.equal(row('Video', 'Profile / level'), 'High @ 5.1');
  assert.equal(row('Time & place', 'Timecode'), '16:13:01:17');
  assert.deepEqual(m.groups.find((x) => x.title === 'Other tags').rows, [['major_brand', 'mp42']]);
  assert.deepEqual([m.quick.camera, m.quick.iso, m.quick.shutter, m.quick.aperture, m.quick.kelvin], ['Canon EOS R6 Mark II', '800', '1/50', 'f/5.6', '4400 K']);
  assert.equal(m.ffprobe, true);
});
