// Unit tests for exporting the Advanced timeline's sequence (step 4).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { plainRange, plainParts, seqOutClips, seqSounds } = require('../../dist/node/core/edit/seq-out.js');
const { buildEditPlan } = require('../../dist/node/services/ffmpeg/edit.js');
const { exactReason } = require('../../dist/node/core/edit/save-rules.js');

const P = 'C:\\v\\a.mp4';
const pic = (id, start, offset, length, more = {}) => ({ id, path: P, name: 'a.mp4', image: false, start, offset, length, track: 0, fileDur: 20, x: 50, y: 50, size: 100, opacity: 100, fadeIn: 0, fadeOut: 0, link: id, ...more });
const snd = (id, start, offset, length, more = {}) => ({ id, path: P, name: 'a.mp4', start, offset, length, volume: 100, track: 0, fileDur: 20, orig: true, link: id, ...more });
const tracks = [{ hidden: false, locked: false, thumbs: false }, { hidden: false, locked: false, thumbs: false }];
const stracks = [{ mute: false, solo: false, volume: 100 }, { mute: false, solo: false, volume: 100 }];
const src = (video, sound) => ({ path: P, video, vtracks: tracks, sound, stracks });

test('one untouched piece of the opened video is its own file range; anything else is not', () => {
  const s = src([pic(1, 3, 0, 20)], [snd(1, 3, 0, 20)]);
  assert.deepEqual(plainRange(s, 5, 9), { start: 2, end: 6, volume: 1, mute: false, clip: s.video[0] });
  assert.equal(plainRange(s, 1, 9), null, 'black before the clip');
  assert.equal(plainRange(src([pic(1, 0, 0, 20, { size: 80 })], []), 2, 4), null, 'made smaller');
  assert.equal(plainRange(src([pic(1, 0, 0, 20)], [snd(1, 1, 0, 19)]), 2, 4), null, 'its sound out of step');
  assert.equal(plainRange(src([pic(1, 0, 0, 20)], [snd(1, 0, 0, 20, { volume: 50 })]), 2, 4).volume, 0.5);
  assert.equal(plainRange(src([pic(1, 0, 0, 20)], []), 2, 4).mute, true, 'no sound: silent');
  const photo = { ...pic(9, 2, 0, 3), path: 'C:\\p.jpg', image: true, track: 1 };
  assert.equal(plainRange(src([pic(1, 0, 0, 20), photo], []), 1, 4), null, 'a photo over it');
});

test('parts: all plain with one volume, or the sequence; a reel\'s added clip stays as it is', () => {
  const s = src([pic(1, 0, 0, 8), pic(2, 8, 10, 10)], [snd(1, 0, 0, 8), snd(2, 8, 10, 10)]);
  const p = plainParts(s, [{ start: 1, end: 5, own: true }, { start: 0, end: 3, own: false }, { start: 9, end: 12, own: true }]);
  assert.deepEqual(p.segments, [{ start: 1, end: 5 }, { start: 0, end: 3 }, { start: 11, end: 14 }]);
  assert.equal(plainParts(s, [{ start: 6, end: 10, own: true }]), null, 'across a cut');
  assert.equal(seqOutClips(s)[0].opacity, 1);
  assert.equal(seqSounds(s).length, 2);
});

test('the sequence export: a canvas per part, every piece laid on it for its time, every sound mixed', () => {
  const seq = {
    width: 1920, height: 1080, fps: 25, fill: 'black', color: '#000000',
    clips: [
      { path: P, image: false, track: 0, start: 3, offset: 0, length: 20, x: 50, y: 50, size: 100, opacity: 1, fadeIn: 0, fadeOut: 0 },
      { path: 'C:\\p.jpg', image: true, track: 1, start: 4, offset: 0, length: 2, x: 80, y: 25, size: 30, opacity: 0.5, fadeIn: 0, fadeOut: 0 },
    ],
  };
  const req = { source: P, kind: 'trim', segments: [{ start: 0, end: 10 }], name: 'a_trim', save: 'exact', format: 'h264', fadeIn: 0, fadeOut: 1, volume: 1, mute: true, rotate: 0,
    sounds: [{ path: P, start: 3, offset: 0, length: 20, volume: 1 }], seq };
  assert.match(exactReason(req, 'h264'), /Exact/);
  const plan = buildEditPlan(req, { codec: 'h264', hasAudio: true, rotationCw: 0, ext: '.mp4', hasVideo: true }, 'C:\\out.mp4', 'C:\\tmp');
  const a = plan.steps[0].args, g = a[a.indexOf('-filter_complex') + 1];
  assert.deepEqual(a.slice(a.indexOf('lavfi') - 1, a.indexOf('lavfi') + 5), ['-f', 'lavfi', '-t', '10', '-i', 'color=c=black:s=1920x1080:r=25']);
  // The video from where it starts (3 s into the part, from its file's 0), the photo at 4 s for 2 s.
  assert.ok(a.join(' ').includes(`-ss 0 -t 7 -i ${P}`));
  assert.ok(a.join(' ').includes('-loop 1 -framerate 25 -t 2 -i C:\\p.jpg'));
  assert.match(g, /setpts=PTS-STARTPTS\+3\/TB\[o1\]/);
  assert.match(g, /enable='between\(t,4,6\)'/);
  assert.match(g, /colorchannelmixer=aa=0\.5/);
  assert.match(g, /fade=t=out:st=9:d=1,format=yuv420p\[v0\]/);
  assert.match(g, /adelay=delays=3000/);
  // Reframe: a framed clip is scaled and placed like Reframe's picture, its keyframes on its own clock.
  const frame = { fit: false, x: 50, y: 50, z: 100, r: 0, smooth: 0, motion: { pos: [{ t: 0, x: 0, y: 50 }, { t: 4, x: 100, y: 50 }], scale: [], rot: [] } };
  const rf = { ...req, kind: 'reframe', seq: { ...seq, width: 1080, height: 1920, clips: [{ ...seq.clips[0], frame }] } };
  const g2 = buildEditPlan(rf, { codec: 'h264', hasAudio: true, rotationCw: 0, ext: '.mp4', hasVideo: true }, 'C:\\out.mp4', 'C:\\tmp').steps[0].args;
  const fg = g2[g2.indexOf('-filter_complex') + 1];
  assert.match(fg, /max\(1080\/iw,1920\/ih\)/);
  // The clip starts 3 s into the part at its own 0 s: its 0 → 4 s move is the part's 3 → 7 s.
  // The keys as a tree of if()s (audit fix, 16 Nov 2026): the same values as the old chain.
  assert.match(fg, /x='\(W-w\)\*\(if\(lt\(t,7\),if\(lt\(t,3\),0,/);
});
