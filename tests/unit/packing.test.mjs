// The installer's code: the build with comments and spaces taken out, and only the outside parts the app uses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

test('packing: the short copy goes into the installer, and the start file exists', () => {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
  assert.match(pkg.scripts['dist:win'], /node scripts\/pack-dist\.mjs/);
  assert.equal(pkg.build.files.find((f) => f.to === 'dist').from, 'pack/dist');
  assert.ok(existsSync(pkg.main));
  assert.deepEqual(Object.keys(pkg.dependencies), ['onnxruntime-web']);
});
