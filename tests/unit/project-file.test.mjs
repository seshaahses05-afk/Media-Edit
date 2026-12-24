// Unit tests for Media Edit project files: reading, checking, media found in them, moving them, recent list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { projectText, readProject, mediaPaths, relocate, pushRecent, projectName, RECENT_MAX } = require('../../dist/node/core/edit/project-file.js');

const d = {
  video: 'D:\\Shoot\\Cam A.mp4',
  marks: { seq: 1, videoClips: [{ path: 'D:\\Shoot\\Cam A.mp4' }, { path: 'E:/B roll/drone.MOV' }], sounds: [{ path: 'C:\\Users\\me\\AppData\\Roaming\\Visai\\sound-fixes\\x.flac', fix: { orig: 'D:\\Music\\song.mp3' } }], project: ['D:\\Shoot\\photo.jpg'] },
};

test('saved and read back the same; the time kept', () => {
  const r = readProject(projectText(d, '2026-11-05T10:00:00.000Z', 'Media Edit'));
  assert.equal(r.ok, true);
  assert.deepEqual(r.data, d);
  assert.equal(r.saved, Date.parse('2026-11-05T10:00:00.000Z'));
});

test('damaged, foreign and newer files are refused with a reason', () => {
  assert.match(readProject('{oops').error, /damaged/);
  assert.match(readProject('{"format":"other"}').error, /not a Media Edit project/);
  assert.match(readProject('{"format":"visai-project","version":99,"video":"a.mp4","marks":{}}').error, /newer/);
  assert.match(readProject('{"format":"visai-project","version":1,"marks":{}}').error, /no video/);
  assert.match(readProject('{"format":"visai-project","version":1,"video":"a.mp4","marks":[]}').error, /no edit/);
});

test('the media a project uses: once each, not the app’s own working files', () => {
  const m = mediaPaths(d, 'C:\\Users\\me\\AppData\\Roaming\\Visai');
  assert.deepEqual(m, ['D:\\Shoot\\Cam A.mp4', 'E:/B roll/drone.MOV', 'D:\\Music\\song.mp3', 'D:\\Shoot\\photo.jpg']);
});

test('files moved: every place naming them follows, any case and slash', () => {
  const r = relocate(d, { 'd:/shoot/cam a.mp4': 'F:\\New\\Cam A.mp4', 'E:/B roll/drone.MOV': 'F:\\New\\drone.MOV' });
  assert.equal(r.video, 'F:\\New\\Cam A.mp4');
  assert.equal(r.marks.videoClips[0].path, 'F:\\New\\Cam A.mp4');
  assert.equal(r.marks.videoClips[1].path, 'F:\\New\\drone.MOV');
  assert.equal(r.marks.project[0], 'D:\\Shoot\\photo.jpg', 'others untouched');
  assert.equal(d.video, 'D:\\Shoot\\Cam A.mp4', 'the original is not changed');
});

test('recent list: newest first, once each, at most ten; names', () => {
  let l = [];
  for (let i = 0; i < 14; i++) l = pushRecent(l, `D:\\p\\${i}.visai`);
  assert.equal(l.length, RECENT_MAX);
  assert.equal(l[0], 'D:\\p\\13.visai');
  l = pushRecent(l, 'd:\\P\\5.VISAI');
  assert.equal(l[0], 'd:\\P\\5.VISAI');
  assert.equal(l.filter((p) => p.toLowerCase() === 'd:\\p\\5.visai').length, 1);
  assert.equal(projectName('D:\\p\\Wedding Highlights.visai'), 'Wedding Highlights');
});
