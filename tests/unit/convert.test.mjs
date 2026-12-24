// Unit tests for the Export page's whole-file exports: file types, the FFmpeg command and what the
// user's FFmpeg needs for each choice.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { convertExt, convertStep, convertNeeds, describeConvert, scaleFilter } = require('../../dist/node/services/ffmpeg/convert.js');
const { buildEditPlan, outputExt } = require('../../dist/node/services/ffmpeg/edit.js');

const video = { hasVideo: true, ext: '.MOV', codec: 'h264', hasAudio: true, rotationCw: 0 };
const sound = { hasVideo: false, ext: '.m4a', codec: 'other', hasAudio: true, rotationCw: 0 };
const opts = (o) => ({ video: 'h264', audio: 'aac', height: 0, quality: 'high', ...o });
const req = (c, src = 'C:/v/a.mov') => ({ source: src, kind: 'convert', segments: [{ start: 0, end: 14 }], name: 'a_export', save: 'exact', format: 'same', fadeIn: 0, fadeOut: 0, volume: 1, mute: false, rotate: 0, convert: c });

test('file types: video formats, the same container for Same, sound formats for sound files and Sound only', () => {
  assert.equal(convertExt(opts({}), video), '.mp4');
  assert.equal(convertExt(opts({ video: 'mov' }), video), '.mov');
  assert.equal(convertExt(opts({ video: 'same' }), video), '.mov');
  assert.equal(convertExt(opts({ video: 'audio', audio: 'mp3' }), video), '.mp3');
  assert.equal(convertExt(opts({ audio: 'wav' }), sound), '.wav');
  assert.equal(convertExt(opts({ audio: 'aac' }), sound), '.m4a');
  assert.equal(outputExt(req(opts({ video: 'h265' })), video), '.mp4', 'the export queue uses the same rule');
});

test('commands: copy for Same; re-encode with size and quality; sound only drops the picture', () => {
  const same = convertStep(req(opts({ video: 'same' })), video, 'C:/v/o.mov').args.join(' ');
  assert.match(same, /-map 0:v:0 -map 0:a\? -c copy/);
  const small = convertStep(req(opts({ video: 'h265', height: 720, quality: 'small' })), video, 'C:/v/o.mp4');
  assert.equal(small.seconds, 14);
  const a = small.args.join(' ');
  assert.match(a, /-vf scale=w='if\(gte\(iw,ih\),-2,min\(720,iw\)\)':h='if\(gte\(iw,ih\),min\(720,ih\),-2\)'/);
  assert.match(a, /-c:v libx265 -crf 30 .*-tag:v hvc1 -pix_fmt yuv420p -c:a aac -b:a 128k/);
  assert.match(a, /-movflags \+faststart/);
  const mp3 = convertStep(req(opts({ video: 'audio', audio: 'mp3', quality: 'medium' })), video, 'C:/v/o.mp3').args.join(' ');
  assert.match(mp3, /-vn -map 0:a:0 -c:a libmp3lame -b:a 192k/);
  assert.match(convertStep(req(opts({ audio: 'wav' }), 'C:/s/b.m4a'), sound, 'C:/s/o.wav').args.join(' '), /-c:a pcm_s16le/);
  assert.equal(scaleFilter(1080).includes('min(1080,ih)'), true);
  assert.equal(buildEditPlan(req(opts({})), video, 'C:/v/o.mp4', 'C:/t').steps.length, 1);
});

test('queue labels and what the FFmpeg needs', () => {
  assert.equal(describeConvert(opts({ height: 1080, quality: 'medium' }), video), 'MP4 · H.264 · 1080p · Medium');
  assert.equal(describeConvert(opts({ video: 'same' }), video), 'MOV · same video');
  assert.equal(describeConvert(opts({ audio: 'mp3', quality: 'small' }), sound), 'MP3 · 128 kbps');
  assert.deepEqual(convertNeeds(opts({ video: 'h265', height: 720 }), video, true), { encoders: ['libx265', 'aac'], filters: ['scale'] });
  assert.deepEqual(convertNeeds(opts({ video: 'same' }), video, true), { encoders: [], filters: [] });
  assert.deepEqual(convertNeeds(opts({ audio: 'mp3' }), sound, true), { encoders: ['libmp3lame'], filters: [] });
});
