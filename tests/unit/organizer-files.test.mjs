// Unit test: "Include subfolders" skips editors' cache folders, e.g. DaVinci Resolve's CacheClip.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const require = createRequire(import.meta.url);
const { listDirDeep, listDir, isCacheFolder } = require('../../dist/node/main/ipc/files.js');

test('include subfolders never goes into cache folders; opening one directly still lists it', async () => {
  const root = mkdtempSync(join(tmpdir(), 'vo-cache-'));
  try {
    writeFileSync(join(root, 'a.mp4'), 'x');
    mkdirSync(join(root, 'Day 2'));
    writeFileSync(join(root, 'Day 2', 'b.mov'), 'x');
    mkdirSync(join(root, 'CacheClip', '09f6', 'SourceOne'), { recursive: true });
    writeFileSync(join(root, 'CacheClip', '09f6', 'SourceOne', '0000000000.dvcc'), 'x');
    mkdirSync(join(root, 'Media Cache Files'));
    writeFileSync(join(root, 'Media Cache Files', 'a.mp4 48000.cfa'), 'x');
    const deep = await listDirDeep(root, 1000);
    assert.deepEqual(deep.files.map((f) => f.name).sort(), ['a.mp4', 'b.mov']);
    const direct = await listDir(join(root, 'CacheClip', '09f6', 'SourceOne'));
    assert.deepEqual(direct.files.map((f) => [f.name, f.kind]), [['0000000000.dvcc', 'other']]);
    assert.ok(isCacheFolder('cacheclip') && isCacheFolder('Peak Files') && !isCacheFolder('Cache'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
