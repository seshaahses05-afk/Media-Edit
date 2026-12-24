// Unit tests for the Video tool's pure logic: reframe maths, file names, save rules, FFmpeg command lines.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { cropSize, ease, positionAt, positionExpr, placePicture, poseAt, poseForPlace } = require('../../dist/node/core/edit/reframe.js');
const { patternName, safeName, splitExt, uniqueName } = require('../../dist/node/core/edit/names.js');
const { exactReason, sourceCodec } = require('../../dist/node/core/edit/save-rules.js');
const { buildEditPlan, outputExt } = require('../../dist/node/services/ffmpeg/edit.js');

const base = {
  source: 'C:\\clips\\A.MP4', kind: 'trim', segments: [{ start: 2, end: 12 }], name: 'A_trim', save: 'fast', format: 'same',
  fadeIn: 0, fadeOut: 0, volume: 1, mute: false, rotate: 0,
};
const info = { codec: 'h264', hasAudio: true, rotationCw: 0, ext: '.MP4' };

test('crop window keeps the output shape and even sizes', () => {
  assert.deepEqual(cropSize(3840, 2160, 1080, 1920), { w: 1214, h: 2160, axis: 'x' });
  assert.deepEqual(cropSize(1080, 1920, 1920, 1080), { w: 1080, h: 606, axis: 'y' });
  assert.deepEqual(cropSize(1920, 1080, 1080, 1080), { w: 1080, h: 1080, axis: 'x' });
});

test('easing: Quick is a straight line, Very smooth eases in and out', () => {
  assert.equal(ease(0.25, 0), 0.25);
  assert.ok(ease(0.25, 100) < 0.25);
  assert.equal(ease(0.5, 100), 0.5);
  assert.equal(ease(-1, 50), 0);
  assert.equal(ease(2, 50), 1);
});

test('frame position follows keyframes, holds before the first and after the last', () => {
  const keys = [{ t: 10, x: 20 }, { t: 0, x: 50 }, { t: 20, x: 80 }];
  assert.equal(positionAt(-5, keys, 0, 50), 50);
  assert.equal(positionAt(5, keys, 0, 50), 35);
  assert.equal(positionAt(15, keys, 0, 50), 50);
  assert.equal(positionAt(99, keys, 0, 50), 80);
  assert.equal(positionAt(3, [], 0, 42), 42);
});

test('FFmpeg position expression matches the preview', () => {
  const keys = [{ t: 4, x: 20 }, { t: 14, x: 80 }];
  const expr = positionExpr(keys, 60, 2, 50);
  // Evaluate the expression the way FFmpeg would (if, lt, clip), at output times.
  const evalAt = (t) => Function('t', 'if_', 'lt', 'clip', `return ${expr.replace(/\bif\(/g, 'if_(')};`)(
    t, (c, a, b) => (c ? a : b), (a, b) => (a < b ? 1 : 0), (v, lo, hi) => Math.min(hi, Math.max(lo, v)));
  for (const out of [0, 3, 5.5, 9, 12, 20]) {
    assert.ok(Math.abs(evalAt(out) * 100 - positionAt(out + 2, keys, 60, 50)) < 1e-6, `at ${out}`);
  }
  assert.equal(positionExpr([], 0, 0, 50), '0.5');
});

test('file names: safe characters, pattern, never overwrite', () => {
  assert.equal(safeName(' Guest: story? '), 'Guest_story');
  assert.equal(patternName('{file}_{number}_{name}', { file: 'Podcast_Ep12_Full', number: 1, name: 'Intro' }), 'Podcast_Ep12_Full_01_Intro');
  assert.equal(patternName('{file}_{number}_{name}', { file: 'X', number: 3, name: '', total: 120 }), 'X_003');
  assert.deepEqual(splitExt('a.b.MOV'), { base: 'a.b', ext: '.MOV' });
  const taken = new Set(['A_trim.mp4', 'A_trim_2.mp4']);
  assert.equal(uniqueName('A_trim', '.mp4', (n) => taken.has(n)), 'A_trim_3.mp4');
  assert.equal(uniqueName('B', '.mp4', () => false), 'B.mp4');
});

test('Exact is forced for fades, volume, format change and reframe — not for mute or rotation', () => {
  assert.equal(sourceCodec('avc1'), 'h264');
  assert.equal(sourceCodec('hevc'), 'hevc');
  assert.equal(exactReason(base, 'h264'), null);
  assert.match(exactReason({ ...base, fadeIn: 0.5 }, 'h264'), /Fade or volume/);
  assert.match(exactReason({ ...base, volume: 1.5 }, 'h264'), /Fade or volume/);
  assert.equal(exactReason({ ...base, volume: 1.5, mute: true }, 'h264'), null);
  assert.match(exactReason({ ...base, format: 'h265' }, 'h264'), /format/);
  assert.match(exactReason({ ...base, kind: 'reframe' }, 'h264'), /Reframe/);
});

test('fast trim is a stream copy; lossless rotation writes the new flag', () => {
  const plan = buildEditPlan({ ...base, rotate: 90 }, { ...info, rotationCw: 90 }, 'out.mp4', 'tmp');
  const a = plan.steps[0].args;
  assert.equal(plan.exact, false);
  assert.ok(a.includes('copy'));
  assert.equal(a[a.indexOf('-display_rotation:v:0') + 1], '180');
  assert.equal(a[a.indexOf('-ss') + 1], '2');
  assert.equal(a[a.indexOf('-t') + 1], '10');
  assert.equal(outputExt(base, info), '.mp4');
});

test('exact trim re-encodes with fades, volume and High quality', () => {
  const plan = buildEditPlan({ ...base, fadeIn: 1, fadeOut: 2, volume: 1.5 }, info, 'out.mp4', 'tmp');
  const a = plan.steps[0].args;
  const graph = a[a.indexOf('-filter_complex') + 1];
  assert.equal(plan.exact, true);
  assert.match(graph, /fade=t=in:st=0:d=1/);
  assert.match(graph, /fade=t=out:st=8:d=2/);
  assert.match(graph, /volume=1\.5/);
  assert.equal(a[a.indexOf('-crf') + 1], '18');
  assert.equal(a[a.indexOf('-b:a') + 1], '320k');
});

test('join: exact uses one concat; fast copies parts then joins them', () => {
  const join = { ...base, kind: 'join', segments: [{ start: 0, end: 5 }, { start: 10, end: 12 }] };
  const exact = buildEditPlan({ ...join, save: 'exact' }, info, 'out.mp4', 'tmp');
  assert.match(exact.steps[0].args[exact.steps[0].args.indexOf('-filter_complex') + 1], /concat=n=2:v=1:a=1/);
  assert.equal(exact.steps[0].seconds, 7);
  const fast = buildEditPlan(join, info, 'out.mp4', 'tmp');
  assert.equal(fast.steps.length, 3);
  assert.ok(fast.steps[2].args.includes('concat'));
  assert.match(fast.files[0].content, /part_1\.mp4/);
});

test('reframe: crop with moving position, or fit with blurred background', () => {
  const rf = { width: 1080, height: 1920, fill: 'crop', color: '#000000', position: 50, keys: [{ t: 2, x: 10 }, { t: 6, x: 90 }], smooth: 0 };
  const crop = buildEditPlan({ ...base, kind: 'reframe', reframe: rf }, info, 'out.mp4', 'tmp');
  const g = crop.steps[0].args[crop.steps[0].args.indexOf('-filter_complex') + 1];
  assert.match(g, /overlay=x='\(W-w\)\*/);
  assert.match(g, /eval=frame/);
  assert.match(g, /drawbox=.*color=black/);
  const blur = buildEditPlan({ ...base, kind: 'reframe', reframe: { ...rf, fill: 'blur' } }, info, 'out.mp4', 'tmp');
  assert.match(blur.steps[0].args[blur.steps[0].args.indexOf('-filter_complex') + 1], /boxblur/);
  const color = buildEditPlan({ ...base, kind: 'reframe', reframe: { ...rf, fill: 'color', color: '#FF8800' } }, info, 'out.mp4', 'tmp');
  assert.match(color.steps[0].args[color.steps[0].args.indexOf('-filter_complex') + 1], /color=0xFF8800/);
});

test('Audio tool "Save with fades": sound re-encoded with the same curves, picture copied', () => {
  const req = { ...base, kind: 'audioFade', segments: [{ start: 0, end: 20 }], name: 'A_fade', save: 'exact', fadeIn: 1.5, fadeOut: 2, fadeInCurve: -1, fadeOutCurve: 2 };
  const video = { ...info, hasVideo: true };
  const a = buildEditPlan(req, video, 'C:\out\A_fade.MP4', 'C:\t').steps[0].args;
  assert.ok(a.includes('afade=t=in:st=0:d=1.5:curve=qua,afade=t=out:st=18:d=2:curve=cbr'), a.join(' '));
  assert.deepEqual(a.slice(a.indexOf('-c:v'), a.indexOf('-c:v') + 2), ['-c:v', 'copy']);
  assert.ok(a.includes('aac'));
  const sound = (ext) => ({ ...info, hasVideo: false, codec: 'other', ext });
  assert.equal(outputExt(req, video), '.mp4');
  assert.equal(outputExt(req, sound('.WAV')), '.wav');
  assert.equal(outputExt(req, sound('.mp3')), '.mp3');
  assert.equal(outputExt(req, sound('.ogg')), '.m4a');
  const w = buildEditPlan(req, sound('.wav'), 'x.wav', 't').steps[0].args;
  assert.ok(w.includes('-vn') && w.includes('pcm_s24le'), w.join(' '));
});

test('player live conversion: starts at the asked time, H.264 + FLAC as a stream (plays without the pack); sound-only for audio', () => {
  const { liveArgs } = require('../../dist/node/services/ffmpeg/live.js');
  const v = liveArgs('C:\a.mkv', 8.5, false);
  assert.equal(v[v.indexOf('-ss') + 1], '8.5');
  assert.ok(v.indexOf('-ss') < v.indexOf('-i'));
  assert.ok(v.includes('libx264') && v.includes('flac') && !v.includes('aac') && v.includes('frag_keyframe+empty_moov+default_base_moof'));
  assert.equal(v[v.length - 1], 'pipe:1');
  const a = liveArgs('C:\a.wma', 0, true);
  assert.ok(a.includes('-vn') && !a.includes('libx264'));
});

test('reframe placement: crop covers, fit fits, zoom enlarges, x / y slide; old keyframes keep working', () => {
  // 1920×1080 into 1080×1920: crop covers (scale 1920/1080), fit fits (scale 1080/1920).
  const c = placePicture(1920, 1080, 1080, 1920, false, { x: 50, y: 50, z: 100 });
  assert.ok(Math.abs(c.h - 1920) < 1e-6 && Math.abs(c.left - (1080 - c.w) / 2) < 1e-6 && c.top === 0);
  const f = placePicture(1920, 1080, 1080, 1920, true, { x: 0, y: 100, z: 200 });
  assert.ok(Math.abs(f.w - 2160) < 1e-6 && f.left === 0 && Math.abs(f.top - (1920 - f.h)) < 1e-6);
  // Dragging back to the same place gives the same position.
  const back = poseForPlace(1920, 1080, 1080, 1920, true, 200, f.left, f.top, { x: 50, y: 50, z: 200, r: 0 });
  assert.deepEqual([Math.round(back.x), Math.round(back.y)], [0, 100]);
  // Old keyframes ({t, x}) move along both sides and stay at 100 % zoom.
  const p = poseAt(5, [{ t: 0, x: 20 }, { t: 10, x: 60 }], 0, { x: 50, y: 50, z: 100, r: 0 });
  assert.deepEqual(p, { x: 40, y: 40, z: 100, r: 0 });
  const z = poseAt(5, [{ t: 0, x: 50, y: 50, z: 100 }, { t: 10, x: 50, y: 50, z: 300 }], 0, { x: 50, y: 50, z: 100, r: 0 });
  assert.equal(z.z, 200);
  assert.equal(positionExpr([{ t: 0, x: 50, z: 150 }], 0, 0, 100, 'z'), '1.5');
});
