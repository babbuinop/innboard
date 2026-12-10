import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { feedProblems, releaseNotes, updatePublicKey } from './release-assets.mjs';

const keys = generateKeyPairSync('ed25519');
const publicKey = keys.publicKey.export({ type: 'spki', format: 'pem' });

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
    ['latest-mac.yml', 'InnBoard-arm64.zip'],
  ]) {
    const bytes = Buffer.from(`installer ${file}`);
    writeFileSync(join(dir, file), bytes);
    const sha512 = createHash('sha512').update(bytes).digest('base64');
    const text = `version: ${version}\nfiles:\n  - url: ${file}\n    sha512: ${sha512}\n    size: ${bytes.length}\npath: ${file}\nsha512: ${sha512}\nreleaseDate: '2026-12-08T00:00:00.000Z'\n`;
    writeFileSync(join(dir, feed), edit(text, feed));
  }
  writeFileSync(
    join(dir, 'InnBoard-arm64.zip.sig'),
    sign(null, readFileSync(join(dir, 'InnBoard-arm64.zip')), keys.privateKey).toString('base64'),
  );
  return dir;
}

test('a feed that matches its files has no problems', (t) => {
  const dir = feedDir('1.0.0-beta.2');
  t.after(() => rmSync(dir, { recursive: true }));
  assert.deepEqual(feedProblems(dir, '1.0.0-beta.2', publicKey), []);
});

test('a wrong version, a wrong checksum, a missing file and a missing feed are all reported', (t) => {
  const dir = feedDir('1.0.0-beta.1', (text, feed) =>
    feed === 'latest.yml'
      ? text.replace(/sha512: \S+\n\s+size/, 'sha512: AAAA\n    size')
      : text.replaceAll('InnBoard-x86_64.AppImage', 'Gone.AppImage'),
  );
  t.after(() => rmSync(dir, { recursive: true }));
  assert.deepEqual(feedProblems(dir, '1.0.0-beta.2', publicKey), [
    'latest-linux.yml: version 1.0.0-beta.1, expected 1.0.0-beta.2',
    'latest-linux.yml: Gone.AppImage is not in the release',
    'latest-mac.yml: version 1.0.0-beta.1, expected 1.0.0-beta.2',
    'latest.yml: version 1.0.0-beta.1, expected 1.0.0-beta.2',
    'latest.yml: InnBoard-x64.exe has another checksum',
  ]);
  rmSync(join(dir, 'latest-linux.yml'));
  assert.ok(feedProblems(dir, '1.0.0-beta.1', publicKey).includes('latest-linux.yml is missing'));
});

test('a missing latest-mac.yml is reported', (t) => {
  const dir = feedDir('1.0.0-beta.2');
  t.after(() => rmSync(dir, { recursive: true }));
  rmSync(join(dir, 'latest-mac.yml'));
  assert.ok(feedProblems(dir, '1.0.0-beta.2', publicKey).includes('latest-mac.yml is missing'));
});

test('a zip without a .sig, or with a signature that does not verify, is reported', (t) => {
  const dir = feedDir('1.0.0-beta.2');
  t.after(() => rmSync(dir, { recursive: true }));
  const other = generateKeyPairSync('ed25519').privateKey;
  const zip = readFileSync(join(dir, 'InnBoard-arm64.zip'));
  writeFileSync(join(dir, 'InnBoard-arm64.zip.sig'), sign(null, zip, other).toString('base64'));
  assert.deepEqual(feedProblems(dir, '1.0.0-beta.2', publicKey), [
    'InnBoard-arm64.zip: the signature does not verify',
  ]);
  rmSync(join(dir, 'InnBoard-arm64.zip.sig'));
  assert.deepEqual(feedProblems(dir, '1.0.0-beta.2', publicKey), [
    'InnBoard-arm64.zip has no .sig',
  ]);
});

test('the key in the app source is a public key the feed check can read', () => {
  const source = readFileSync(
    new URL('../apps/desktop/electron/update-key.ts', import.meta.url),
    'utf8',
  );
  assert.match(updatePublicKey(source), /^-----BEGIN PUBLIC KEY-----/);
});
