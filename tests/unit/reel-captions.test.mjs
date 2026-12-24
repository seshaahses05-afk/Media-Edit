// Unit tests for Reel edit Auto captions: reading Whisper's SRT, short lines on the reel's clock,
// one look for all captions, and the FFmpeg command.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { parseSrt, splitLine, tidyLines, linesOnReel, captionTexts, CAPTION_MAX } = require('../../dist/node/core/reel/captions.js');
const { captionJobs, withCaptions, editCaption } = require('../../dist/node/core/reel/caption-edit.js');
const { settleRows } = require('../../dist/node/core/reel/rows.js');
const { captionArgs, filterPath } = require('../../dist/node/services/ffmpeg/captions.js');
const { textsFromSaved } = require('../../dist/node/core/reel/reel-items.js');

const SRT = `0
00:00:00,000 --> 00:00:02,640
Welcome everyone, and thank you

1
00:00:02,640 --> 00:00:04,900
for being here on our wedding

2
00:00:04,900 --> 00:00:05,280
day.

3
00:00:05,500 --> 00:00:06,000
[BLANK_AUDIO]
`;

test('SRT lines are read; sound marks are left out; a lone short word joins the line before', () => {
  const lines = parseSrt(SRT);
  assert.equal(lines.length, 3);
  assert.deepEqual(lines[0], { start: 0, end: 2.64, text: 'Welcome everyone, and thank you' });
  const tidy = tidyLines(lines);
  assert.equal(tidy.length, 2);
  assert.equal(tidy[1].text, 'for being here on our wedding day.');
  assert.equal(tidy[1].end, 5.28);
});

test('a long line is split at spaces into short lines sharing its time', () => {
  const parts = splitLine({ start: 0, end: 4, text: 'one two three four five six seven eight nine ten eleven twelve' });
  assert.ok(parts.length >= 2);
  assert.ok(parts.every((p) => p.text.length <= CAPTION_MAX));
  assert.equal(parts[0].start, 0);
  assert.ok(Math.abs(parts[parts.length - 1].end - 4) < 1e-9);
});

test('lines go on the reel clock: a part at 2× halves their times; what a part does not show is dropped', () => {
  const parts = [{ id: 1, start: 0, end: 4, speed: 1 }, { id: 2, start: 10, end: 14, speed: 2 }];
  const lines = linesOnReel(parts, [[{ start: 1, end: 3, text: 'first' }, { start: 3.9, end: 6, text: 'cut' }], [{ start: 2, end: 3, text: 'fast part' }]]);
  assert.deepEqual(lines.map((l) => l.text), ['first', 'cut', 'fast part']);
  assert.equal(lines[1].end, 4, 'stops where the part ends');
  assert.deepEqual([lines[2].start, lines[2].end], [5, 5.5]);
});

test('captions: Subtitle box near the bottom, marked as captions, all on one free row; making them again replaces them', () => {
  const [c] = captionTexts([{ start: 1, end: 2, text: 'Hello' }], 'Segoe UI');
  assert.equal(c.caption, true);
  assert.equal(c.preset, 'subtitle');
  assert.equal(c.y, 82);
  const parts = [{ id: 1, start: 0, end: 10, speed: 1 }];
  const title = { id: 500, text: 'Title', font: 'Segoe UI', bold: true, size: 9, color: '#FFFFFF', style: 'plain', x: 50, y: 30, start: 0, length: 4, row: 0 };
  const srt = ['1\n00:00:01,000 --> 00:00:02,000\nHello there\n\n2\n00:00:06,000 --> 00:00:07,000\nAgain'];
  const first = withCaptions([title], parts, srt, [0], 'Segoe UI');
  assert.equal(first.added.length, 2);
  // Rows: the captions all share one row of their own, the title keeps its row.
  const placed = settleRows({ mainRow: 0, music: [], stickers: [], layers: [], texts: first.texts.map((t) => (t.id === 500 ? { ...t, row: 1 } : t)) });
  const capRows = new Set(placed.texts.filter((t) => t.caption).map((t) => t.row));
  assert.deepEqual([capRows.size, placed.texts.find((t) => t.id === 500).row], [1, 1]);
  assert.notEqual([...capRows][0], 1);
  const restyled = editCaption(first.texts, first.added[0].id, { preset: 'neonpink', color: '#FFE4F5', text: 'Hi there' });
  assert.deepEqual(restyled.filter((t) => t.caption).map((t) => [t.preset, t.text]), [['neonpink', 'Hi there'], ['neonpink', 'Again']]);
  assert.equal(restyled.find((t) => t.id === 500).preset, undefined, 'other texts keep their look');
  const again = withCaptions(restyled, parts, ['1\n00:00:03,000 --> 00:00:04,000\nNew line'], [0], 'Segoe UI');
  assert.deepEqual(again.texts.filter((t) => t.caption).map((t) => [t.text, t.preset]), [['New line', 'neonpink']], 'old captions replaced, look kept');
});

test('listening: photos and silent clips are skipped; saved captions keep their mark', () => {
  const parts = [{ id: 1, start: 2, end: 5, speed: 1 }, { id: 2, start: 0, end: 3, speed: 1, src: 'C:/p.jpg', image: true }, { id: 3, start: 1, end: 4, speed: 1, src: 'C:/c.mp4', hasAudio: true }];
  const { jobs, index } = captionJobs(parts, 'C:/v.mp4', true);
  assert.deepEqual(jobs, [{ file: 'C:/v.mp4', start: 2, length: 3 }, { file: 'C:/c.mp4', start: 1, length: 3 }]);
  assert.deepEqual(index, [0, 2]);
  assert.equal(captionJobs(parts, 'C:/v.mp4', false).jobs.length, 1, 'a video without sound is not listened to');
  assert.equal(textsFromSaved([{ text: 'Hi', start: 0, length: 1, caption: true }])[0].caption, true);
});

test('FFmpeg command: only the part, 16 kHz, 30-second pieces, 32-letter lines, Windows paths escaped', () => {
  assert.equal(filterPath('C:\\Users\\Me\\ggml-small.bin'), "'C\\:/Users/Me/ggml-small.bin'");
  const args = captionArgs({ file: 'C:/v.mp4', start: 2, length: 3 }, { model: 'C:\\m\\ggml-small.bin', language: 'ta', translate: true }, 'C:\\t\\p.srt');
  const af = args[args.indexOf('-af') + 1];
  assert.match(args.join(' '), /-ss 2 -t 3 -i C:\/v\.mp4 -vn/);
  assert.match(af, /^aresample=16000,whisper=model='C\\:\/m\/ggml-small\.bin':language=ta:translate=1:queue=30:format=srt:max_len=32:destination='C\\:\/t\/p\.srt'$/);
  assert.match(captionArgs({ file: 'a', start: 0, length: 1 }, { model: 'm', language: 'x;y', translate: false }, 'd')[13], /language=auto/);
});

test('a command too long for Windows reads its filter graph from a file', () => {
  const { graphInFile } = require('../../dist/node/services/ffmpeg/filter-text.js');
  const short = { args: ['-i', 'a', '-filter_complex', '[0:v]null[v]', 'o.mp4'], seconds: 1 };
  assert.deepEqual(graphInFile(short, 'C:/t/g.txt').files, []);
  const graph = 'x'.repeat(40000);
  const long = graphInFile({ args: ['-i', 'a', '-filter_complex', graph, 'o.mp4'], seconds: 1 }, 'C:/t/g.txt');
  assert.deepEqual(long.step.args, ['-i', 'a', '-/filter_complex', 'C:/t/g.txt', 'o.mp4']);
  assert.deepEqual(long.files, [{ path: 'C:/t/g.txt', content: graph }]);
});
