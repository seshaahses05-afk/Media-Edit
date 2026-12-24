// Unit tests for Reel's free rows: any item in any row, the main video's row moves too; an empty row
// between others stays.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { settleRows, dropOnRow, moveMainRow, seenRows, oldRows, rowCount, restack } = require('../../dist/node/core/reel/rows.js');
const { reelFromSaved, reelToSaved } = require('../../dist/node/core/reel/part-edit.js');

const text = (id, start, length, row) => ({ id, text: `t${id}`, font: 'Segoe UI', bold: true, size: 9, color: '#FFFFFF', style: 'plain', x: 50, y: 50, start, length, ...(row === undefined ? {} : { row }) });
const sticker = (id, start, length, row) => ({ id, kind: 'emoji', value: '❤️', color: '#FFD43B', size: 22, rot: 0, x: 50, y: 35, start, length, ...(row === undefined ? {} : { row }) });
const music = (id, start, length, row) => ({ id, path: 'a.mp3', name: 'a.mp3', start, offset: 0, length, fileDur: 60, volume: 100, fadeIn: 0, fadeOut: 0, ...(row === undefined ? {} : { row }) });
const layer = (id, start, length, row) => ({ id, path: 'p.jpg', image: true, hasAudio: false, start, offset: 0, length, fileDur: 86400, opacity: 100, volume: 100, ...(row === undefined ? {} : { row }) });
const stack = (o) => ({ mainRow: 0, music: [], texts: [], stickers: [], layers: [], ...o });
const rows = (s) => [...s.music, ...s.texts, ...s.stickers, ...s.layers].map((x) => x.row);

test('new things go to the first free row over the main video, music under it', () => {
  const s = settleRows(stack({ texts: [text(1, 0, 3)], stickers: [sticker(2, 1, 3)], music: [music(3, 0, 5)] }));
  assert.equal(s.mainRow, 1);
  assert.equal(s.music[0].row, 0);
  assert.equal(s.texts[0].row, 2);
  // The sticker overlaps the text in time: a row of its own on top.
  assert.equal(s.stickers[0].row, 3);
  // Later in time: it shares the first row over the video.
  const t = settleRows({ ...s, layers: [layer(4, 5, 2)] });
  assert.equal(t.layers[0].row, 2);
});

test('any kind can be dropped on any row; on a taken place or the video a new row is made past it', () => {
  const s = settleRows(stack({ mainRow: 0, texts: [text(1, 0, 3, 1)], layers: [layer(2, 0, 3, 2)] }));
  // The text dragged up onto the layer's row (taken then): a new row above the layer, so the text is on top; the row
  // it left stays as an empty track.
  const up = dropOnRow(s, { kind: 'text', id: 1 }, 2);
  assert.equal(up.layers[0].row, 2);
  assert.equal(up.texts[0].row, 3);
  // The layer dragged under the video: a new bottom row; the video's row moves up by one.
  const down = dropOnRow(s, { kind: 'layer', id: 2 }, -1);
  assert.equal(down.layers[0].row, 0);
  assert.equal(down.mainRow, 1);
  assert.equal(down.texts[0].row, 2);
  // Dropped on the video's row from above: a new row just under it.
  const onMain = dropOnRow(s, { kind: 'text', id: 1 }, 0);
  assert.equal(onMain.texts[0].row, 0);
  assert.equal(onMain.mainRow, 1);
});

test('a thing dragged to an empty track stays there; the row it left stays as an empty track', () => {
  const s = settleRows(stack({ texts: [text(1, 0, 3, 1)], stickers: [sticker(2, 5, 1, 2)] }));
  const up = dropOnRow(s, { kind: 'sticker', id: 2 }, rowCount(s));
  assert.deepEqual([up.mainRow, up.texts[0].row, up.stickers[0].row], [0, 1, 3]);
  // Two empty tracks up: still where it was dropped; the text dropped on the empty row between stays there too.
  const far = dropOnRow(s, { kind: 'sticker', id: 2 }, 4);
  assert.equal(far.stickers[0].row, 4);
  const mid = dropOnRow(far, { kind: 'text', id: 1 }, 3);
  assert.deepEqual([mid.mainRow, mid.texts[0].row, mid.stickers[0].row], [0, 3, 4]);
  // The video moved onto an empty track: it goes there, nothing else moves.
  const v = moveMainRow(mid, 2);
  assert.deepEqual([v.mainRow, v.texts[0].row, v.stickers[0].row], [2, 3, 4]);
  // The sticker moved down into the text's row (free at its time): the top row goes.
  const down = dropOnRow(s, { kind: 'sticker', id: 2 }, 1);
  assert.deepEqual([down.texts[0].row, down.stickers[0].row, rowCount(down)], [1, 1, 2]);
});

test('an item moved in time onto another in its row goes to a new row just above', () => {
  const s = settleRows(stack({ texts: [text(1, 0, 3, 1), text(2, 4, 3, 1)] }));
  const moved = { ...s, texts: [s.texts[0], { ...s.texts[1], start: 1 }] };
  const r = dropOnRow(moved, { kind: 'text', id: 2 }, 1);
  assert.deepEqual(r.texts.map((t) => t.row), [1, 2]);
});

test('the main video row moves up and down; the rows between move by one', () => {
  const s = settleRows(stack({ mainRow: 0, texts: [text(1, 0, 3, 1)], stickers: [sticker(2, 0, 3, 2)] }));
  const top = moveMainRow(s, 2);
  assert.deepEqual([top.texts[0].row, top.stickers[0].row, top.mainRow], [0, 1, 2]);
  const mid = moveMainRow(top, 1);
  assert.deepEqual([mid.texts[0].row, mid.mainRow, mid.stickers[0].row], [0, 1, 2]);
});

test('what is seen under and over the video, lowest row first (music is not seen)', () => {
  const s = settleRows(stack({ mainRow: 1, layers: [layer(1, 0, 3, 0)], texts: [text(2, 0, 3, 3)], stickers: [sticker(3, 0, 3, 2)], music: [music(4, 0, 3, 0)] }));
  const { under, over } = seenRows(s, 1, 1.001);
  assert.deepEqual(under.map((x) => x.kind), ['layer']);
  assert.deepEqual(over.map((x) => x.kind), ['sticker', 'text']);
  assert.equal(seenRows(s, 5, 5.001).over.length, 0);
});

test('captions share one row; many overlapping items never loop forever', () => {
  const caps = [0, 2, 4].map((t, i) => ({ ...text(10 + i, t, 2), caption: true }));
  const s = settleRows(stack({ texts: [text(1, 3, 1, 1), ...caps] }));
  const capRows = new Set(s.texts.filter((t) => t.caption).map((t) => t.row));
  assert.equal(capRows.size, 1);
  assert.notEqual([...capRows][0], s.texts[0].row);
  const many = settleRows(stack({ texts: Array.from({ length: 60 }, (_x, i) => text(i + 1, 0, 2, 1)) }));
  assert.equal(new Set(rows(many)).size, 60);
});

test('an old reel keeps its look: music under the video, stickers over it, texts on top in their old order', () => {
  const s = oldRows(stack({ music: [music(1, 0, 3)], stickers: [sticker(2, 0, 3)], texts: [text(3, 0, 3, 1), text(4, 0, 3, 0)] }));
  assert.deepEqual([s.music[0].row, s.mainRow, s.stickers[0].row, s.texts[1].row, s.texts[0].row], [0, 1, 2, 3, 4]);
});

test('rows are saved and read back; a reel saved before rows gets the old order', () => {
  const part = { start: 0, end: 10, speed: 1 };
  const old = reelFromSaved({ parts: [part], look: {}, texts: [text(1, 0, 3)], music: [music(2, 0, 3)] }, 10);
  assert.deepEqual([old.music[0].row, old.mainRow, old.texts[0].row], [0, 1, 2]);
  const saved = reelToSaved({ ...old, layers: [layer(9, 1, 2, 3)] });
  const back = reelFromSaved(JSON.parse(JSON.stringify(saved)), 10);
  assert.equal(back.mainRow, 1);
  assert.deepEqual([back.texts[0].row, back.layers[0].row], [2, 3]);
});

test('export: rows over the video go on the joined parts; with one under, the fill, the row under, the video, then the rest', () => {
  const { buildEditPlan } = require('../../dist/node/services/ffmpeg/edit.js');
  const req = (texts) => ({
    source: 'C:/v/a.mp4', kind: 'reframe', segments: [{ start: 0, end: 4 }], name: 'x', save: 'exact', format: 'h264',
    fadeIn: 0, fadeOut: 0, volume: 1, mute: false, rotate: 0, sounds: [],
    reframe: { width: 1080, height: 1920, fill: 'blur', color: '#000000', position: 50, keys: [], smooth: 50 },
    reel: { speeds: [1], look: { preset: 'warm', brightness: 0, contrast: 0, saturation: 0 }, texts },
  });
  const graph = (texts) => { const a = buildEditPlan(req(texts), { codec: 'h264', hasAudio: false, hasVideo: true, rotationCw: 0, ext: '.mp4' }, 'C:/v/o.mp4', 'C:/t').steps[0].args; return a[a.indexOf('-filter_complex') + 1]; };
  const lay = { path: 'C:/v/p.jpg', start: 1, end: 3, layer: { image: true, offset: 0, cx: 540, cy: 300, w: 900, h: 600, r: 0, opacity: 100 } };
  const over = graph([{ path: 'C:/t/a.png', start: 0, end: 2 }, lay]);
  assert.match(over, /\[vc\]\[tx\d+\]overlay/);
  assert.match(over, /\[tv\d+\]\[ly\d+\]overlay=x='540-w\/2':y='300-h\/2'/);
  assert.doesNotMatch(over, /\[fc\]/);
  const under = graph([{ ...lay, under: true }, { path: 'C:/t/a.png', start: 0, end: 2 }]);
  assert.match(under, /\[rfl_0\]setpts=PTS-STARTPTS\[fl0\]/, 'the fill on its own');
  assert.match(under, /colorchannelmixer=aa=0\[rbg_0\]/, 'the picture on see-through');
  assert.match(under, /alphaextract.*alphamerge/, 'the look keeps the see-through');
  assert.match(under, /\[fc\]\[ly\d+\]overlay.*\[lv\d+\]\[vc\]overlay=0:0\[vm\];.*\[vm\]\[tx\d+\]overlay/);
});

// Layer order: text above, video in the middle, picture under it — any order, as in a photo editor.
test('restack: forward, front, backward and back, for items and the main video', () => {
  // Video at row 0; a text (row 1) and a picture (row 2) seen at the same time.
  let s = settleRows(stack({ mainRow: 0, texts: [text(1, 0, 3, 1)], layers: [layer(2, 0, 3, 2)] }));
  const order = (st) => [['video', st.mainRow], ['text', st.texts[0].row], ['picture', st.layers[0].row]].sort((a, b) => a[1] - b[1]).map((x) => x[0]);
  assert.deepEqual(order(s), ['video', 'text', 'picture']);
  // The text to the front: over the picture.
  s = restack(s, { kind: 'text', id: 1 }, 'front');
  assert.deepEqual(order(s), ['video', 'picture', 'text']);
  // Already at the front: nothing to do.
  assert.equal(restack(s, { kind: 'text', id: 1 }, 'forward'), null);
  // The picture to the back: under the video.
  s = restack(s, { kind: 'layer', id: 2 }, 'back');
  assert.deepEqual(order(s), ['picture', 'video', 'text']);
  assert.equal(seenRows(s, 0, 3).under.length, 1);
  // The video forward one step: over the text; backward again: under it.
  s = restack(s, 'main', 'forward');
  assert.deepEqual(order(s), ['picture', 'text', 'video']);
  s = restack(s, 'main', 'backward');
  assert.deepEqual(order(s), ['picture', 'video', 'text']);
  // The video to the back: under the picture.
  s = restack(s, 'main', 'back');
  assert.deepEqual(order(s), ['video', 'picture', 'text']);
  assert.equal(restack(s, 'main', 'back'), null);
  // No empty rows.
  const used = new Set([s.mainRow, ...[...s.texts, ...s.stickers, ...s.layers].map((x) => x.row)]);
  assert.equal(used.size, rowCount(s));
});

// Sound rows and picture rows: a sound and a photo never share a row, even at other times;
// a photo put just under the video stays there, the sound rows under it; a sound file saved as a layer is music.
test('sound and pictures are on rows of their own; a photo goes just under the video; an old sound layer is music', () => {
  // Saved with a sound and a photo on one row (before): they are parted.
  const mixed = settleRows(stack({ mainRow: 1, music: [music(1, 0, 2, 0)], layers: [layer(2, 3, 2, 0)] }));
  assert.notEqual(mixed.music[0].row, mixed.layers[0].row);
  // A new sound never joins a picture row.
  const s = settleRows(stack({ mainRow: 1, layers: [layer(3, 0, 2, 0)], music: [music(4, 5, 2)] }));
  assert.notEqual(s.music[0].row, s.layers[0].row);
  assert.ok(s.music[0].row < s.mainRow, 'sound stays under the video');
  // A photo given the row just under the video (Add clips): between the video and the sound rows.
  const p = settleRows(stack({ mainRow: 1, music: [music(5, 0, 5, 0)], layers: [layer(6, 0, 3, 0.5)] }));
  assert.equal(p.mainRow, 2);
  assert.equal(p.layers[0].row, 1, 'the photo is the picture row just under the video');
  assert.equal(p.music[0].row, 0, 'the sound row at the bottom');
  // A sound file saved as a layer: read back as music, the layer gone.
  const r = reelFromSaved({ parts: [{ start: 0, end: 10 }], mainRow: 0, layers: [{ path: 'C:/m/song.mp3', image: false, hasAudio: true, start: 1, offset: 0, length: 4, fileDur: 200, opacity: 100, volume: 80 }, { path: 'C:/m/pic.jpg', image: true, start: 0, offset: 0, length: 3, opacity: 100, volume: 100 }] }, 10);
  assert.equal(r.layers.length, 1);
  assert.equal(r.layers[0].path, 'C:/m/pic.jpg');
  assert.equal(r.music.length, 1);
  assert.deepEqual([r.music[0].path, r.music[0].start, r.music[0].length, r.music[0].volume], ['C:/m/song.mp3', 1, 4, 80]);
  assert.notEqual(r.music[0].row, r.layers[0].row);
});

// More stickers: groups of emoji and more shapes; every old sticker still reads back.
test('stickers: the groups hold every old one once; new shapes and emoji are kept when saved', () => {
  const { EMOJI, EMOJI_GROUPS, SHAPES, stickersFromSaved } = require('../../dist/node/core/reel/reel-items.js');
  const old = ['❤️', '😍', '😂', '🥰', '😎', '🎉', '✨', '🔥', '⭐', '💯', '👍', '👏', '🙌', '💐', '🌸', '🌹', '💍', '🎂', '🎁', '🎶', '📍', '📸', '☀️', '🌙', '💖', '😊', '🤩', '🥳', '👰', '🤵'];
  for (const e of old) assert.ok(EMOJI.includes(e), `${e} is still there`);
  assert.equal(new Set(EMOJI).size, EMOJI.length, 'no sticker twice');
  assert.ok(EMOJI.length >= 200 && EMOJI_GROUPS.length >= 8);
  assert.ok(SHAPES.length >= 15);
  const back = stickersFromSaved([
    { kind: 'shape', value: 'bubble', color: '#FFFFFF', size: 20, rot: 0, x: 50, y: 50, start: 0, length: 2 },
    { kind: 'emoji', value: '🪔', color: '#FFD43B', size: 20, rot: 0, x: 50, y: 50, start: 0, length: 2 },
    { kind: 'emoji', value: 'not a sticker', color: '#FFD43B', size: 20, rot: 0, x: 50, y: 50, start: 0, length: 2 },
  ]);
  assert.deepEqual(back.map((s) => s.value), ['bubble', '🪔']);
});
