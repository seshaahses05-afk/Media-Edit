// Unit tests for captions that listen to the timeline's real sound.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { captionJobs, soundsUnder } = require('../../dist/node/core/reel/caption-edit.js');
const { captionArgs } = require('../../dist/node/services/ffmpeg/captions.js');

const sounds = [
  { path: 'C:/v/a.mp4', start: 0.0225, offset: 0, length: 76, volume: 1 },
  { path: 'C:/v/b.mp4', start: 0, offset: 0, length: 76, volume: 0.5 },
  { path: 'C:/v/late.mp4', start: 50, offset: 3, length: 10, volume: 1 },
  { path: 'C:/v/off.mp4', start: 0, offset: 0, length: 76, volume: 0 },
];

test('the sounds under a part: where each file is read from, where it sits in the part, how loud', () => {
  const m = soundsUnder(sounds, 10, 20);
  assert.deepEqual(m, [
    { path: 'C:/v/a.mp4', from: 9.9775, at: 0, length: 10, volume: 1 },
    { path: 'C:/v/b.mp4', from: 10, at: 0, length: 10, volume: 0.5 },
  ], 'the muted one is left out; the late one is not under this part');
  const late = soundsUnder(sounds, 48, 54);
  assert.deepEqual(late.find((s) => s.path.endsWith('late.mp4')), { path: 'C:/v/late.mp4', from: 3, at: 2, length: 4, volume: 1 });
  const fast = soundsUnder([{ path: 'C:/v/f.mp4', start: 0, offset: 0, length: 10, volume: 1, speed: 2 }], 2, 6);
  assert.deepEqual(fast, [{ path: 'C:/v/f.mp4', from: 4, at: 0, length: 4, volume: 1, speed: 2 }]);
});

test('the video’s parts listen to the timeline; an added clip to its own file; a part with no sound is skipped', () => {
  const parts = [{ id: 1, start: 10, end: 20, speed: 1 }, { id: 2, start: 0, end: 5, speed: 1, src: 'C:/v/x.mp4', hasAudio: true }, { id: 3, start: 90, end: 95, speed: 1 }];
  const { jobs, index } = captionJobs(parts, 'C:/v/a.mp4', true, sounds);
  assert.deepEqual(index, [0, 1]);
  assert.equal(jobs[0].mix.length, 2);
  assert.equal(jobs[1].mix, undefined);
  assert.equal(jobs[1].file, 'C:/v/x.mp4');
  // Without the timeline's sounds: as before, the opened file.
  const old = captionJobs(parts, 'C:/v/a.mp4', true);
  assert.equal(old.jobs.length, 3);
  assert.equal(old.jobs[0].file, 'C:/v/a.mp4');
});

test('the FFmpeg command mixes every sound at its place and volume before listening', () => {
  const job = { file: 'C:/v/a.mp4', start: 10, length: 10, mix: soundsUnder(sounds, 10, 20) };
  const args = captionArgs(job, { model: 'C:/m/ggml-small.bin', language: 'en', translate: false }, 'C:/t/p.srt');
  const text = args.join(' ');
  assert.match(text, /-ss 9\.9775 -t 10 -i C:\/v\/a\.mp4 -ss 10 -t 10 -i C:\/v\/b\.mp4/);
  assert.match(text, /\[1:a:0\]aresample=16000,aformat=channel_layouts=mono,volume=0\.5,adelay=delays=0:all=1,apad\[m1\]/);
  assert.match(text, /\[m0\]\[m1\]amix=inputs=2:duration=first:normalize=0,atrim=0:10,aresample=16000,whisper=model=/);
  assert.match(text, /-map \[out\] -vn -sn -dn -f null/);
  const plain = captionArgs({ file: 'C:/v/a.mp4', start: 1, length: 2 }, { model: 'C:/m/g.bin', language: 'auto', translate: false }, 'C:/t/p.srt').join(' ');
  assert.match(plain, /-ss 1 -t 2 -i C:\/v\/a\.mp4 -vn -sn -dn -af aresample=16000,whisper=/);
});

test('the Captions row: blocks on the video clock, moved and trimmed within the reel', () => {
  const { captionBlocks, nudgeCaption, MIN_CAPTION } = require('../../dist/node/core/reel/caption-edit.js');
  const { reelLength } = require('../../dist/node/core/reel/reel.js');
  // Two parts: 0-10 and 20-30 of the video (a silence removed between), the second at double speed.
  const parts = [{ id: 1, start: 0, end: 10, speed: 1 }, { id: 2, start: 20, end: 30, speed: 2 }];
  const cap = (id, start, length, text = 'hi', caption = true) => ({ id, text, font: 'A', bold: false, size: 5, color: '#fff', style: 'plain', x: 50, y: 80, start, length, caption });
  const texts = [cap(1, 2, 3), cap(2, 11, 2), cap(3, 9, 2), cap(4, 0, 1, 'title', false)];
  const blocks = captionBlocks(texts, parts);
  assert.deepEqual(blocks.map((b) => [b.id, b.from, b.to]), [[1, 2, 5], [3, 9, 22], [2, 22, 26]], 'reel time to video time; a title is not a caption');
  const len = reelLength(parts);
  assert.equal(len, 15);
  assert.equal(nudgeCaption(texts, parts, 1, 1.5, null, len).find((t) => t.id === 1).start, 3.5, 'moved by video seconds');
  assert.equal(nudgeCaption(texts, parts, 1, -9, null, len).find((t) => t.id === 1).start, 0, 'not before the start');
  assert.equal(nudgeCaption(texts, parts, 2, 9, null, len).find((t) => t.id === 2).start, 13, 'not past the end');
  const t2 = nudgeCaption(texts, parts, 2, 2, null, len).find((t) => t.id === 2);
  assert.equal(t2.start, 12, 'in the double-speed part, 2 video seconds are 1 reel second');
  const trimmed = nudgeCaption(texts, parts, 1, 1, 'start', len).find((t) => t.id === 1);
  assert.deepEqual([trimmed.start, trimmed.length], [3, 2]);
  const tiny = nudgeCaption(texts, parts, 1, 10, 'start', len).find((t) => t.id === 1);
  assert.ok(Math.abs(tiny.length - MIN_CAPTION) < 1e-9, 'never shorter than the smallest caption');
  assert.equal(nudgeCaption(texts, parts, 1, 20, 'end', len).find((t) => t.id === 1).length, 13, 'the end stays inside the reel');
});
