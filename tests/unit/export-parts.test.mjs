// Unit tests for exporting a part of a file: an encode of only the part's In to Out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { encodePlan } = require('../../dist/node/services/ffmpeg/encode.js');
const { firstPreset } = require('../../dist/node/core/encode/presets.js');

test('an encode of a part reads only that stretch of the file', () => {
  const req = (start, end) => ({ source: 'C:/v/long.mp4', kind: 'encode', name: 'long_03', segments: [{ start, end }], save: 'exact', format: 'same',
    fadeIn: 0, fadeOut: 0, volume: 1, mute: false, rotate: 0, encode: firstPreset('h264') });
  const info = { codec: 'h264', ext: '.mp4', hasVideo: true, hasAudio: true, width: 1920, height: 1080, fps: 25, durationSec: 21600 };
  const part = encodePlan(req(3600, 4500), info, 'C:/out/long_03.mp4', 'C:/tmp');
  const args = part.steps[0].args;
  assert.equal(args[args.indexOf('-ss') + 1], '3600', 'starts at the In');
  assert.equal(args[args.indexOf('-t') + 1], '900', 'lasts In to Out');
  assert.ok(args.indexOf('-ss') < args.indexOf('-i'), 'seeks before reading (fast on a 6-hour file)');
  assert.equal(part.steps[0].seconds, 900);
  const whole = encodePlan(req(0, 21600), info, 'C:/out/long.mp4', 'C:/tmp').steps[0].args;
  assert.equal(whole.indexOf('-ss'), -1, 'the whole file from its start');
});
