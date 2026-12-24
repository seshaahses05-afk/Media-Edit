// Unit tests for culling in the gallery: which problems count, and the totals Filters shows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { clipIssues, cullCounts, hasIssue, ISSUES } = require('../../dist/node/core/cull/issues.js');

const scan = (issues) => ({ issues, duration: 30, checked: 1, size: 1, modified: 1 });
const info = (state, issues, parts = []) => ({ state, parts, ...(issues ? { scan: scan(issues) } : {}) });

test('a problem counts when it lasts about a second or more in all; listed in a fixed order', () => {
  const i = info(null, [{ kind: 'shaky', from: 2, to: 2.4 }, { kind: 'shaky', from: 5, to: 5.7 }, { kind: 'blur', from: 1, to: 1.5 }, { kind: 'dark', from: 9, to: 12 }]);
  assert.deepEqual(clipIssues(i).map((x) => [x.kind, +x.seconds.toFixed(1)]), [['shaky', 1.1], ['dark', 3]]);
  assert.deepEqual(clipIssues(info(null)), [], 'not checked: none');
  assert.equal(ISSUES[0][1], 'Blurry');
});

test('the totals: marks, checked, and how many videos have each problem', () => {
  const c = cullCounts([
    info('keep', [{ kind: 'blur', from: 0, to: 3 }]),
    info('reject', [{ kind: 'blur', from: 0, to: 2 }, { kind: 'black', from: 0, to: 30 }]),
    info(null, []),
    undefined,
  ]);
  assert.deepEqual([c.total, c.keep, c.reject, c.none, c.checked], [4, 1, 1, 2, 3]);
  assert.deepEqual([c.issues.blur, c.issues.black, c.issues.shaky], [2, 1, 0]);
});

test('filtering by problems: any of the ticked ones', () => {
  const i = info(null, [{ kind: 'frozen', from: 0, to: 4 }]);
  assert.equal(hasIssue(i, ['blur', 'frozen']), true);
  assert.equal(hasIssue(i, ['blur']), false);
  assert.equal(hasIssue(undefined, ['blur']), false);
});
