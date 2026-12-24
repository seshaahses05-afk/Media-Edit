// Gallery › Export: Video only copies the picture without re-encoding and leaves the sound out; Audio
// only is an MP3 at 320 kbps; the export queue keeps the "no sound" choice.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const require = createRequire(import.meta.url);
const { convertStep, convertExt, describeConvert } = require('../../dist/node/services/ffmpeg/convert.js');
const { cleanRequest } = require('../../dist/node/main/jobs/export-queue.js');

const base = { source: 'D:\\clip.mov', kind: 'convert', segments: [{ start: 0, end: 12 }], save: 'exact', format: 'same', fadeIn: 0, fadeOut: 0, volume: 1, mute: false, rotate: 0, name: 'clip (x)' };

test('Video only: the picture copied as it is, no sound, same format', () => {
  const c = { video: 'same', audio: 'aac', height: 0, quality: 'high', noAudio: true };
  const { args, seconds } = convertStep({ ...base, convert: c }, { hasVideo: true, ext: '.mov' }, 'D:\\clip (video only).mov');
  assert.equal(seconds, 12);
  assert.ok(args.includes('-an'));
  assert.deepEqual(args.slice(args.indexOf('-c'), args.indexOf('-c') + 2), ['-c', 'copy']);
  assert.ok(!args.includes('0:a?') && !args.some((a) => /libx26|aac|libmp3/.test(a)), 'no sound mapped, nothing re-encoded');
  assert.equal(convertExt(c, { hasVideo: true, ext: '.mov' }), '.mov');
  assert.equal(describeConvert(c, { hasVideo: true, ext: '.mov' }), 'MOV · same video, no sound');
});

test('Audio only: an MP3 at 320 kbps, no picture', () => {
  const c = { video: 'audio', audio: 'mp3', height: 0, quality: 'high' };
  const { args } = convertStep({ ...base, convert: c }, { hasVideo: true, ext: '.mov' }, 'D:\\clip (audio).mp3');
  assert.ok(args.includes('-vn'));
  assert.equal(args[args.indexOf('-c:a') + 1], 'libmp3lame');
  assert.equal(args[args.indexOf('-b:a') + 1], '320k');
  assert.equal(convertExt(c, { hasVideo: true, ext: '.mov' }), '.mp3');
});

test('the export queue keeps "no sound", and nothing else sneaks in', () => {
  const dir = mkdtempSync(join(tmpdir(), 'visai-quick-'));
  try {
    const src = join(dir, 'clip.mov');
    writeFileSync(src, 'x');
    const r = cleanRequest({ ...base, source: src, convert: { video: 'same', audio: 'aac', height: 0, quality: 'high', noAudio: true, extra: 'nope' } });
    assert.equal(r.convert.noAudio, true);
    assert.equal(r.convert.extra, undefined);
    const plain = cleanRequest({ ...base, source: src, convert: { video: 'same', audio: 'aac', height: 0, quality: 'high', noAudio: 'yes' } });
    assert.equal(plain.convert.noAudio, undefined, 'only a real true counts');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
