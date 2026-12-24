// Unit tests for each Cut part's own edits: shapes, the saved form, and the export fields.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { freshPartReel, reelToSaved, reelFromSaved, partEditFromSaved, reelFields, shapeSize, SHAPES } = require('../../dist/node/core/reel/part-edit.js');
const { mergeParts } = require('../../dist/node/core/edit/cut-parts.js');
const { captionJobs } = require('../../dist/node/core/reel/caption-edit.js');

test('shapes: Original keeps the video size (even numbers); the others are the reel sizes', () => {
  assert.deepEqual(SHAPES.map(([id]) => id), ['original', '9:16', '4:5', '1:1']);
  assert.deepEqual(shapeSize('original', 1921, 1081), { w: 1922, h: 1082 });
  assert.deepEqual(shapeSize('9:16', 1920, 1080), { w: 1080, h: 1920 });
  assert.deepEqual(shapeSize('1:1', 1920, 1080), { w: 1080, h: 1080 });
});

test('a part edit is saved and read back; it travels through the merged parts list', () => {
  const reel = { ...freshPartReel(5.3, 9.2), texts: [{ id: 1, text: 'Hi', font: 'Segoe UI', bold: true, size: 5, color: '#FFFFFF', style: 'box', x: 50, y: 82, start: 0, length: 2, caption: true, row: 0 }] };
  const saved = { shape: '9:16', reel: reelToSaved(reel) };
  const [part] = mergeParts([{ id: 2, name: 'Travel', inS: 5.3, outS: 9.2, on: true, edit: saved }], []);
  const back = partEditFromSaved(part.edit, 20);
  assert.equal(back.shape, '9:16');
  assert.deepEqual(back.reel.parts.map((p) => [p.start, p.end]), [[5.3, 9.2]]);
  assert.equal(back.reel.texts[0].caption, true);
  assert.equal(partEditFromSaved({ shape: 'odd', reel: saved.reel }, 20).shape, 'original', 'unknown shapes become Original');
  assert.equal(partEditFromSaved({ shape: '9:16', reel: { parts: [] } }, 20), undefined, 'a reel with no parts is dropped');
  assert.equal(reelFromSaved(null, 20), null);
});

test('export fields: the range of the part, speeds, music and cover; texts are made into pictures later', () => {
  const reel = { ...freshPartReel(2, 6), music: [{ id: 1, path: 'C:/m.mp3', name: 'm.mp3', start: 0, offset: 1, length: 3, fileDur: 9, volume: 80, fadeIn: 0, fadeOut: 1 }], cover: 1 };
  const f = reelFields(reel);
  assert.deepEqual(f.segments, [{ start: 2, end: 6 }]);
  assert.deepEqual(f.reel.speeds, [1]);
  assert.equal(f.reel.music[0].volume, 0.8);
  assert.deepEqual(f.reel.texts, []);
  assert.equal(f.reel.cover, 1);
});

test('Caption & export all listens to a part only within its In / Out', () => {
  const { jobs } = captionJobs(freshPartReel(5.3, 9.2).parts, 'C:/v.mp4', true);
  assert.deepEqual(jobs, [{ file: 'C:/v.mp4', start: 5.3, length: 9.2 - 5.3 }]);
});
