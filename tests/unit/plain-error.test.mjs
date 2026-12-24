// Unit tests for system errors put in plain words (QA, 5 Nov 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { plainError } = require('../../dist/node/core/media/plain-error.js');

test('common Windows errors are said in plain words', () => {
  assert.match(plainError("ENOENT: no such file or directory, scandir 'D:\Gone'"), /not there any more/);
  assert.match(plainError('EACCES: permission denied'), /does not let the app read it/);
  assert.match(plainError('EPERM: operation not permitted'), /does not let the app read it/);
  assert.match(plainError('ENOTDIR: not a directory'), /a file, not a folder/);
  assert.match(plainError('EBUSY: resource busy or locked'), /Another program/);
  assert.match(plainError('ETIMEDOUT'), /cannot be reached/);
});

test('other errors keep their words without the code or the path', () => {
  assert.equal(plainError("EXDEV: cross-device link not permitted, rename 'a'"), 'cross-device link not permitted');
  assert.equal(plainError('Something odd'), 'Something odd');
  assert.equal(plainError(undefined), '');
});
