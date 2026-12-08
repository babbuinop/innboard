import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { extractArchive } from '../src/campaign-archive.js';
import { MANIFEST, removeZips, zipOf } from './support/zip.js';

afterEach(removeZips);

const LIMITS = { entries: 5, bytes: 1000 };

describe('reading an archive', () => {
  it('extracts a good one into place, leaving no temporary folder', async () => {
    const { zip, destination, dir } = await zipOf({ 'notes/A.md': 'hello' });
    expect(await extractArchive(zip, destination, { schemaVersion: 3 })).toMatchObject(MANIFEST);
    expect(readFileSync(join(destination, 'notes', 'A.md'), 'utf8')).toBe('hello');
    expect(readdirSync(dir).sort()).toEqual(['archive.zip', 'out']);
  });

  const refusals: Array<[string, string, Parameters<typeof zipOf>]> = [
    ['an absolute path', 'UNSAFE_PATH', [{ '/etc/passwd': 'x' }]],
    ['a path with ..', 'UNSAFE_PATH', [{ 'notes/../../x': 'x' }]],
    ['a symlink', 'SYMLINK', [{}, { symlink: 'link' }]],
    ['a name that is not portable', 'BAD_NAME', [{ 'notes/a:b.md': 'x' }]],
    ['two names that differ only by case', 'BAD_NAME', [{ 'notes/A.md': 'x', 'notes/a.md': 'y' }]],
    ['too many bytes', 'TOO_LARGE', [{ big: 'x'.repeat(2000) }]],
    ['too many entries', 'TOO_MANY_ENTRIES', [{ a: '', b: '', c: '', d: '', e: '' }]],
    ['no manifest', 'NO_MANIFEST', [{ a: '' }, { manifest: null }]],
    ['no format', 'UNKNOWN_FORMAT', [{}, { manifest: { ...MANIFEST, format: undefined } }]],
    ['an unknown format', 'UNKNOWN_FORMAT', [{}, { manifest: { ...MANIFEST, format: 2 } }]],
    ['a newer schema', 'TOO_NEW', [{}, { manifest: { ...MANIFEST, schemaVersion: 4 } }]],
    [
      'an upload path that leaves the folder',
      'UNSAFE_PATH',
      [{}, { manifest: { ...MANIFEST, uploads: { '../x': 'a'.repeat(64) } } }],
    ],
    ['a file that is also a folder', 'BAD_NAME', [{ a: 'x', 'a/b': 'y' }]],
    [
      'an upload whose hash is not a hash',
      'UNREADABLE',
      [{}, { manifest: { ...MANIFEST, uploads: { 'assets/a.png': '../x' } } }],
    ],
    [
      'an upload outside the uploads folder',
      'UNSAFE_PATH',
      [{}, { manifest: { ...MANIFEST, uploads: { 'pack/index.js': 'a'.repeat(64) } } }],
    ],
  ];

  it.each(refusals)('refuses %s and writes nothing', async (_what, code, input) => {
    const { zip, destination, dir } = await zipOf(...input);
    await expect(
      extractArchive(zip, destination, { schemaVersion: 3, limits: LIMITS }),
    ).rejects.toMatchObject({ code: 'ARCHIVE_INVALID', details: [{ code }] });
    expect(existsSync(destination)).toBe(false);
    expect(readdirSync(dir)).toEqual(['archive.zip']);
  });
});
