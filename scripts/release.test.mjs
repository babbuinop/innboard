import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkFullSteps } from './check.mjs';
import { countSkipped } from './e2e-release.mjs';
import { releaseCheckSteps, releaseProblems } from './release.mjs';

const good = {
  version: '0.5.0',
  status: '',
  head: 'abc123',
  stamp: { sha: 'abc123', clean: true, runs: 3, skipped: 0 },
  versions: {
    'package.json': '0.5.0',
    'apps/server/package.json': '0.5.0',
    'apps/desktop/package.json': '0.5.0',
  },
  tagExists: false,
};

test('a clean, proven, consistent release has no problems', () => {
  assert.deepEqual(releaseProblems(good), []);
});

test('a beta version is accepted', () => {
  const versions = Object.fromEntries(
    Object.keys(good.versions).map((file) => [file, '1.0.0-beta.1']),
  );
  assert.deepEqual(releaseProblems({ ...good, version: '1.0.0-beta.1', versions }), []);
});

test('a held-back story version (beta.N.M) is accepted', () => {
  const versions = Object.fromEntries(
    Object.keys(good.versions).map((file) => [file, '1.0.0-beta.3.1']),
  );
  assert.deepEqual(releaseProblems({ ...good, version: '1.0.0-beta.3.1', versions }), []);
});

test('refuses a version that is not a version', () => {
  assert.match(releaseProblems({ ...good, version: '1.0.0-beta.3.1.1' }).join('\n'), /not a version/);
  assert.match(releaseProblems({ ...good, version: 'latest' }).join('\n'), /not a version/);
  assert.match(releaseProblems({ ...good, version: undefined }).join('\n'), /not a version/);
});

test('refuses a dirty tree', () => {
  assert.match(releaseProblems({ ...good, status: ' M docs/BACKLOG.md' }).join('\n'), /not clean/);
});

test('refuses with no proof, a proof for another commit, or a proof from a dirty tree', () => {
  assert.match(releaseProblems({ ...good, stamp: null }).join('\n'), /No end-to-end proof/);
  assert.match(
    releaseProblems({ ...good, stamp: { ...good.stamp, sha: 'other' } }).join('\n'),
    /another commit/,
  );
  assert.match(
    releaseProblems({ ...good, stamp: { ...good.stamp, clean: false } }).join('\n'),
    /not clean|another commit/,
  );
});

test('refuses a proof with skipped specs, or without a count, unless allowed on purpose', () => {
  const skipped = { ...good.stamp, skipped: 4 };
  assert.match(releaseProblems({ ...good, stamp: skipped }).join('\n'), /4 skipped/);
  assert.match(
    releaseProblems({ ...good, stamp: { sha: 'abc123', clean: true } }).join('\n'),
    /unknown number of skipped/,
  );
  assert.deepEqual(releaseProblems({ ...good, stamp: skipped, allowSkips: true }), []);
});

test('names every package version that disagrees', () => {
  const problems = releaseProblems({
    ...good,
    versions: { ...good.versions, 'apps/server/package.json': '0.4.0' },
  });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /apps\/server\/package\.json says 0\.4\.0, not 0\.5\.0/);
});

test('counts machine-skipped specs over every run, not the project-scoped skips', () => {
  const log =
    '  133 skipped\n  40 passed\nmachine-skipped: 2\n\n  133 skipped\nmachine-skipped: 3\n';
  assert.equal(countSkipped(log), 5);
  assert.equal(countSkipped('  40 passed\n'), 0);
});

test('refuses a tag that already exists', () => {
  assert.match(releaseProblems({ ...good, tagExists: true }).join('\n'), /already exists/);
});

test('the release gate is the full check, with --force, not the cached one (ADR-035)', () => {
  const steps = releaseCheckSteps();
  assert.deepEqual(steps, checkFullSteps());
  assert.ok(
    steps.some((step) => step.args.includes('--force')),
    'release must run check:full (turbo --force)',
  );
});
