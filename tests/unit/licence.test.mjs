// Media Edit is under the MIT licence: its text goes with the app, and nothing else asks people to agree to terms.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

test('MIT licence: in the project, shipped with the app, and no separate terms', () => {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8')), mit = readFileSync('LICENSE', 'utf8');
  const words = (s) => s.replace(/\s+/g, ' ').trim();
  assert.match(mit, /^MIT License\s+Copyright \(c\) 2026 VISAI Studio\s/);
  assert.equal(words(readFileSync('licenses/Media-Edit-LICENSE.txt', 'utf8')), words(mit));
  assert.equal(pkg.license, 'MIT');
  assert.equal(pkg.build.nsis.license, undefined);
  // The installer would show a file of this name by itself.
  assert.ok(!existsSync('build/license.txt'));
});
