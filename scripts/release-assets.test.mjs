import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { feedProblems, releaseNotes } from './release-assets.mjs';

const changelog = `# Changelog

## v1.0.0-beta.2 — Second (2026-12-09)

- New thing.

## v1.0.0-beta.1 — First (2026-12-08)

- Old thing.
`;

test('the notes are the version section, without its heading', () => {
  assert.equal(releaseNotes(changelog, '1.0.0-beta.2'), '- New thing.');
  assert.equal(releaseNotes(changelog, '1.0.0-beta.1'), '- Old thing.');
});

test('a version with no section has no notes', () => {
  assert.throws(() => releaseNotes(changelog, '1.0.0-beta.3'), /no section for v1.0.0-beta.3/);
});

function feedDir(version, edit = (text) => text) {
  const dir = mkdtempSync(join(tmpdir(), 'feed-'));
  for (const [feed, file] of [
    ['latest.yml', 'InnBoard-x64.exe'],
    ['latest-linux.yml', 'InnBoard-x86_64.AppImage'],
  ]) {
    const bytes = Buffer.from(`installer ${file}`);
    writeFileSync(join(dir, file), bytes);
    const sha512 = createHash('sha512').update(bytes).digest('base64');
    const text = `version: ${version}\nfiles:\n  - url: ${file}\n    sha512: ${sha512}\n    size: ${bytes.length}\npath: ${file}\nsha512: ${sha512}\nreleaseDate: '2026-12-08T00:00:00.000Z'\n`;
    writeFileSync(join(dir, feed), edit(text, feed));
  }
  return dir;
}

test('a feed that matches its files has no problems', (t) => {
  const dir = feedDir('1.0.0-beta.2');
  t.after(() => rmSync(dir, { recursive: true }));
  assert.deepEqual(feedProblems(dir, '1.0.0-beta.2'), []);
});

test('a wrong version, a wrong checksum, a missing file and a missing feed are all reported', (t) => {
  const dir = feedDir('1.0.0-beta.1', (text, feed) =>
    feed === 'latest.yml'
      ? text.replace(/sha512: \S+\n\s+size/, 'sha512: AAAA\n    size')
      : text.replaceAll('InnBoard-x86_64.AppImage', 'Gone.AppImage'),
  );
  t.after(() => rmSync(dir, { recursive: true }));
  assert.deepEqual(feedProblems(dir, '1.0.0-beta.2'), [
    'latest-linux.yml: version 1.0.0-beta.1, expected 1.0.0-beta.2',
    'latest-linux.yml: Gone.AppImage is not in the release',
    'latest.yml: version 1.0.0-beta.1, expected 1.0.0-beta.2',
    'latest.yml: InnBoard-x64.exe has another checksum',
  ]);
  rmSync(join(dir, 'latest-linux.yml'));
  assert.ok(feedProblems(dir, '1.0.0-beta.1').includes('latest-linux.yml is missing'));
});
