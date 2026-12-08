import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { SUPPORTED_LOCALES } from '@innboard/domain';
import { resources } from '@innboard/i18n';

/**
 * Every text of the characters-and-tokens screens must exist, in every language: a missing one would show as a
 * bare key at the table. Each entry names the files to scan and the catalog their bare keys belong to.
 */
const SCREENS = [
  {
    catalog: 'tokens',
    files: [
      'CharactersAndTokensScreen.tsx',
      'CharacterSheet.tsx',
      'TokenSheet.tsx',
      'StudioSheet.tsx',
      'TokensPane.tsx',
      'MapTokensPanel.tsx',
    ],
    base: new URL('../src/', import.meta.url),
  },
  {
    catalog: 'table',
    files: ['views/TableViewScreen.tsx', 'views/CharacterPicker.tsx'],
    base: new URL('../../../table-web/src/', import.meta.url),
  },
] as const;

function flatten(value: unknown, prefix = ''): Record<string, string> {
  if (typeof value === 'string') return { [prefix]: value };
  const out: Record<string, string> = {};
  for (const [key, child] of Object.entries(value as object)) {
    Object.assign(out, flatten(child, prefix ? `${prefix}.${key}` : key));
  }
  return out;
}

const used = SCREENS.flatMap(({ catalog, files, base }) =>
  files.flatMap((file) => {
    const source = readFileSync(new URL(file, base), 'utf8');
    return [...source.matchAll(/\bt\(\s*'(?:(\w+):)?([\w.]+)'/g)].map((match) => ({
      file,
      namespace: match[1] ?? catalog,
      key: match[2]!,
    }));
  }),
);

describe('the texts of the characters and tokens screens', () => {
  it('finds the texts it is checking (so this test cannot pass by looking at nothing)', () => {
    expect(used.filter((entry) => /(Screen|Sheet)\.tsx$/.test(entry.file)).length).toBeGreaterThan(
      30,
    );
    expect(
      used.filter((entry) => entry.file === 'views/CharacterPicker.tsx').length,
    ).toBeGreaterThan(3);
  });

  for (const locale of SUPPORTED_LOCALES) {
    it(`all exist in ${locale}`, () => {
      for (const { file, namespace, key } of used) {
        const catalog = flatten((resources[locale] as Record<string, unknown>)[namespace]);
        const found = [key, `${key}_one`, `${key}_other`].some((candidate) => catalog[candidate]);
        expect(found, `${locale}: ${namespace}:${key} (used by ${file})`).toBe(true);
      }
    });
  }

  it('the Characters and tokens screen and pane take their texts from their own catalog', () => {
    const ownFiles: readonly string[] = SCREENS[0].files;
    const outsideTokens = used.filter(
      (entry) => entry.namespace !== 'tokens' && ownFiles.includes(entry.file),
    );
    expect(outsideTokens).toEqual([]);
  });
});
