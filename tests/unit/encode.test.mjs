// Tests for Export like a media encoder: formats, presets, settings kept in range, the FFmpeg
// arguments for each kind of output, the estimated size, and the queue's plan (sequence folder, two passes).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const dist = '../../dist/node';
const { FORMATS, formatDef, videoEncoder } = require(`${dist}/core/encode/formats.js`);
const { cleanEncode, defaultsFor, describeEncode } = require(`${dist}/core/encode/settings.js`);
const { presetsFor, firstPreset } = require(`${dist}/core/encode/presets.js`);
const { encodeCommands, crfFor, pictureFilters } = require(`${dist}/core/encode/args.js`);
const { estimateBytes, sizeText } = require(`${dist}/core/encode/size.js`);
const { encodePlan, encodeExt } = require(`${dist}/services/ffmpeg/encode.js`);
const { encodeNeeds } = require(`${dist}/services/ffmpeg/encode-needs.js`);

const SRC = { width: 3840, height: 2160, fps: 25, hasAudio: true, hasVideo: true };
const args = (s) => encodeCommands(s, SRC, 'OUT', 'PASS', 'NUL');
const has = (list, ...seq) => list.some((_x, i) => seq.every((v, k) => list[i + k] === v));

test('formats: every one has its file type, codecs and presets; names as a media encoder lists them', () => {
  assert.equal(FORMATS.length, 26);
  for (const f of FORMATS) {
    assert.ok(f.ext.startsWith('.'), f.id);
    assert.ok(f.kind === 'audio' ? f.video.length === 0 : f.video.length > 0, f.id);
    const ps = presetsFor(f.id);
    assert.ok(ps.length > 0, f.id);
    for (const p of ps) assert.deepEqual(cleanEncode(p), p, `${f.id} · ${p.preset} stays as it is when cleaned`);
  }
  assert.equal(firstPreset('h264').preset, 'High Quality 1080p HD');
  assert.ok(presetsFor('h264').some((p) => p.preset === 'YouTube 1080p Full HD' && p.video.width === 1920));
  assert.equal(videoEncoder('h264', 'nvidia'), 'h264_nvenc');
  assert.equal(videoEncoder('prores_hq', 'nvidia'), 'prores_ks', 'hardware is only for H.264 / HEVC');
});

test('settings read back are kept inside what the format allows', () => {
  const s = cleanEncode({ format: 'quicktime', video: { codec: 'mpeg2', width: 1921, hw: 'nvidia', quality: 900, fps: -3 }, audio: { codec: 'mp3', rate: 12345 } });
  assert.equal(s.video.codec, 'prores_proxy', 'MPEG-2 is not a QuickTime codec here');
  assert.equal(s.video.hw, 'software', 'no hardware encoding for ProRes');
  assert.equal(s.video.width, 1922, 'even sizes');
  assert.equal(s.video.quality, 100);
  assert.equal(s.video.fps, 0);
  assert.equal(s.audio.codec, 'pcm16');
  assert.equal(s.audio.rate, 0);
  assert.equal(cleanEncode({ format: 'nope' }).format, 'h264');
  assert.equal(cleanEncode({ format: 'wav', exportVideo: true }).exportVideo, false);
});

test('arguments: H.264 sizes, rate control, hardware, two passes', () => {
  const hq = presetsFor('h264').find((p) => p.preset === 'High Quality 1080p HD');
  const [cmd] = args(hq);
  assert.ok(has(cmd, '-c:v', 'libx264') && has(cmd, '-b:v', '20M') && has(cmd, '-maxrate', '24M') && has(cmd, '-c:a', 'aac') && has(cmd, '-b:a', '320k'));
  assert.ok(cmd.join(' ').includes('scale=1920:1080:force_original_aspect_ratio=decrease'), 'kept in shape with black borders');
  assert.equal(cmd[cmd.length - 1], 'OUT');
  const q = args({ ...hq, video: { ...hq.video, rate: 'quality', quality: 80 } })[0];
  assert.ok(has(q, '-crf', String(crfFor(80))));
  assert.equal(crfFor(80), 19);
  const nv = args({ ...hq, video: { ...hq.video, hw: 'nvidia', rate: 'vbr2' } });
  assert.equal(nv.length, 1, 'NVENC makes two passes itself');
  assert.ok(has(nv[0], '-c:v', 'h264_nvenc') && has(nv[0], '-multipass', 'fullres'));
  const two = args({ ...hq, video: { ...hq.video, rate: 'vbr2' } });
  assert.equal(two.length, 2);
  assert.ok(has(two[0], '-pass', '1') && has(two[0], '-f', 'null', 'NUL') && two[0].includes('-an'));
  assert.ok(has(two[1], '-pass', '2', '-passlogfile', 'PASS'));
  const ten = args({ ...firstPreset('hevc'), video: { ...firstPreset('hevc').video, profile: 'main10' } })[0];
  assert.ok(has(ten, '-pix_fmt', 'yuv420p10le') && has(ten, '-tag:v', 'hvc1'));
});

test('arguments: ProRes, DNxHR, XDCAM, DVD, GIF, sequences, sound only', () => {
  const pr = args(presetsFor('quicktime').find((p) => p.preset === 'Apple ProRes 422 HQ'))[0];
  assert.ok(has(pr, '-c:v', 'prores_ks') && has(pr, '-profile:v', '3') && has(pr, '-c:a', 'pcm_s24le'));
  assert.ok(!pr.includes('-b:v'), 'a fixed-rate codec has no bitrate');
  const dnx = args(presetsFor('dnx_mxf').find((p) => p.preset === 'DNxHR HQX'))[0];
  assert.ok(has(dnx, '-profile:v', 'dnxhr_hqx') && has(dnx, '-pix_fmt', 'yuv422p10le'));
  const xd = args(presetsFor('mxf_op1a')[0])[0];
  assert.ok(has(xd, '-b:v', '50M') && has(xd, '-field_order', 'tt') && xd.join(' ').includes('setfield=tff'));
  const dvd = args(presetsFor('mpeg2dvd').find((p) => p.preset === 'NTSC DVD 4:3'))[0];
  assert.ok(has(dvd, '-target', 'ntsc-dvd') && has(dvd, '-aspect', '4:3') && has(dvd, '-c:a', 'ac3'));
  const gif = args(presetsFor('agif').find((p) => p.preset === '480 wide - 15 fps'))[0];
  assert.ok(gif.join(' ').includes('fps=15,scale=480:-2') && gif.join(' ').includes('palettegen') && gif.includes('-an'));
  const seq = args(presetsFor('seq_png')[0])[0];
  assert.ok(has(seq, '-start_number', '0') && seq.includes('-an') && !seq.includes('-frames:v'));
  const still = args(presetsFor('seq_png').find((p) => p.preset === 'First frame only'))[0];
  assert.ok(has(still, '-frames:v', '1'));
  const wav = args(presetsFor('wav')[0])[0];
  assert.ok(wav.includes('-vn') && has(wav, '-c:a', 'pcm_s24le') && has(wav, '-ar', '48000'));
  assert.deepEqual(pictureFilters({ ...defaultsFor('h264').video, width: 1280, height: 0 }, false), ['scale=1280:-2:flags=lanczos', 'setsar=1']);
});

test('estimated size: exact for a set bitrate and PCM; null without a length', () => {
  const s = { ...firstPreset('h264'), exportAudio: false };
  assert.equal(estimateBytes(s, SRC, 10), 20e6 / 8 * 10);
  const wav = presetsFor('wav').find((p) => p.preset === '48 kHz 16-bit');
  assert.equal(estimateBytes(wav, SRC, 1), 48000 * 16 * 2 / 8);
  assert.equal(estimateBytes(s, SRC, 0), null);
  assert.equal(sizeText(133e6), '133 MB');
  assert.equal(sizeText(1.4e9), '1.4 GB');
  assert.match(describeEncode(firstPreset('h264')), /^MP4 · H\.264 · 1920×1080 · VBR 1 pass 20 Mbps · AAC 320 kbps$/);
});

test('queue plan: a sequence goes into its own folder; input, range and progress are added; needs are listed', () => {
  const seq = presetsFor('seq_jpeg')[0];
  assert.equal(encodeExt(seq), '');
  assert.equal(encodeExt(firstPreset('h264')), '.mp4');
  const req = { source: 'D:/in.mp4', kind: 'encode', segments: [{ start: 2, end: 5 }], encode: seq };
  const plan = encodePlan(req, { hasAudio: true, hasVideo: true, width: 1920, height: 1080, codec: 'h264', rotationCw: 0, ext: '.mp4' }, 'D:/out/Clip.partial-4', 'T');
  assert.deepEqual(plan.dirs, ['D:/out/Clip.partial-4']);
  const a = plan.steps[0].args;
  assert.ok(has(a, '-ss', '2') && has(a, '-t', '3') && has(a, '-i', 'D:/in.mp4') && has(a, '-progress', 'pipe:1'));
  assert.match(a[a.length - 1], /Clip\.partial-4[\\/]Clip_%06d\.jpg$/, 'pictures named after the final name');
  assert.deepEqual(encodeNeeds(presetsFor('quicktime')[0], true, true).encoders, ['prores_ks', 'pcm_s24le']);
  assert.deepEqual(encodeNeeds({ ...firstPreset('h264'), video: { ...firstPreset('h264').video, hw: 'intel' } }, false, true).encoders, ['h264_qsv']);
  assert.equal(formatDef('nope').id, 'h264');
});
