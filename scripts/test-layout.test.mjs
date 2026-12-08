// Where tests live: in a package's `test/` folder, never next to the code they test.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { test } from 'node:test';
import { repoRoot } from './lib/quiet.mjs';

const SKIP = new Set(['node_modules', 'dist', '.turbo', 'test-results', 'coverage']);

function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (SKIP.has(entry.name)) return [];
    const path = join(dir, entry.name);
    return entry.isDirectory() ? files(path) : [path];
  });
}

const tests = ['apps', 'packages']
  .flatMap((group) => files(join(repoRoot, group)))
  .map((path) => relative(repoRoot, path).split(sep).join('/'))
  .filter((path) => /\.test\.tsx?$/.test(path));

test('every *.test.ts(x) is in a test/ folder, none next to the code it tests', () => {
  assert.ok(tests.length > 100, `found only ${tests.length} test files`);
  const strays = tests.filter((path) => !path.split('/').includes('test') || path.includes('/src/'));
  assert.deepEqual(strays, [], 'move these to the test/ folder of their package, mirroring src/');
});
