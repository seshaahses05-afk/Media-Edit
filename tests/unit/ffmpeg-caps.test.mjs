// Unit tests for reading what the user's FFmpeg can do, and the reasons shown when something is missing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { parseEncoders, parseFilters, majorVersion } = require('../../dist/node/services/ffmpeg/caps.js');
const { exportNeeds, unsupportedReason, formatReason } = require('../../dist/node/services/ffmpeg/needs.js');
const { exactReason } = require('../../dist/node/core/edit/save-rules.js');

const ENCODERS = `Encoders:
 V..... = Video
 A..... = Audio
 ------
 V....D libx264              libx264 H.264 / AVC / MPEG-4 AVC / MPEG-4 part 10 (codec h264)
 V....D libx265              libx265 H.265 / HEVC (codec hevc)
 A....D aac                  AAC (Advanced Audio Coding)
`;
const FILTERS = `Filters:
  T.. = Timeline support
  ------
 TS aap               AA->A      Apply Affine Projection algorithm to first audio stream.
 .. blurdetect        V->V       Blurdetect filter.
 T. boxblur           V->V       Blur the input.
 .. crop              V->V       Crop the input video.
 .. concat            N->N       Concatenate audio and video streams.
 .. split             V->N       Pass on the input to N video outputs.
`;
const full = { major: 9, encoders: ['libx264', 'libx265', 'aac'], filters: ['crop', 'scale', 'pad', 'setsar', 'split', 'boxblur', 'overlay', 'transpose', 'hflip', 'vflip', 'fade', 'afade', 'volume', 'concat'], displayRotation: true, listsRead: true };
const base = { kind: 'trim', segments: [{ start: 0, end: 5 }], format: 'same', fadeIn: 0, fadeOut: 0, volume: 1, mute: false, rotate: 0 };

test('reads encoder and filter names from FFmpeg lists', () => {
  assert.deepEqual([...parseEncoders(ENCODERS)], ['libx264', 'libx265', 'aac']);
  assert.deepEqual([...parseFilters(FILTERS)], ['aap', 'blurdetect', 'boxblur', 'crop', 'concat', 'split']);
  assert.equal(majorVersion('9.0.1-full_build-www.gyan.dev'), 9);
  assert.equal(majorVersion('N-118000-g1234abcd'), null);
});

test('what an export needs: nothing for Fast, encoders and filters for Exact', () => {
  assert.deepEqual(exportNeeds(base, false, false), { encoders: [], filters: [] });
  const n = exportNeeds({ ...base, fadeIn: 1, volume: 1.5, rotate: 90 }, true, false);
  assert.deepEqual(n.encoders, ['libx264', 'aac']);
  assert.deepEqual(n.filters.sort(), ['afade', 'fade', 'transpose', 'volume']);
  assert.deepEqual(exportNeeds(base, true, true, false).encoders, ['libx265']);
  const blur = exportNeeds({ ...base, kind: 'reframe', reframe: { width: 1080, height: 1920, fill: 'blur', color: '#000000', position: 50, keys: [], smooth: 0 } }, true, false);
  assert.ok(['split', 'boxblur', 'overlay', 'scale'].every((f) => blur.filters.includes(f)));
});

test('missing abilities give a clear reason; unknown abilities never block', () => {
  const noX265 = { ...full, encoders: ['libx264', 'aac'] };
  assert.match(unsupportedReason(exportNeeds({ ...base, format: 'h265' }, true, false), noX265), /no H\.265 encoder/);
  assert.equal(unsupportedReason(exportNeeds(base, true, false), noX265), null);
  const noBlur = { ...full, filters: full.filters.filter((f) => f !== 'boxblur') };
  const reel = { ...base, kind: 'reframe', reframe: { width: 1080, height: 1920, fill: 'blur', color: '#000000', position: 50, keys: [], smooth: 0 } };
  assert.match(unsupportedReason(exportNeeds(reel, true, false), noBlur), /Blur/);
  assert.equal(unsupportedReason(exportNeeds(reel, true, false), { ...noBlur, listsRead: false }), null);
  assert.equal(unsupportedReason(exportNeeds(reel, true, false), undefined), null);
  assert.equal(formatReason('h265', noX265), 'needs libx265');
  assert.equal(formatReason('same', noX265), null);
});

test('rotation on FFmpeg older than 7 uses Exact, with the reason', () => {
  assert.equal(exactReason({ ...base, rotate: 90 }, 'h264', { displayRotation: true }), null);
  assert.match(exactReason({ ...base, rotate: 90 }, 'h264', { displayRotation: false }), /FFmpeg 7 or newer/);
  assert.equal(exactReason({ ...base, rotate: 90 }, 'h264'), null);
});
