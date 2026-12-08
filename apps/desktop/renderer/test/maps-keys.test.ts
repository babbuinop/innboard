import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { SUPPORTED_LOCALES } from '@innboard/domain';
import { resources } from '@innboard/i18n';

/** Every text of the maps screens must exist, in every language: a missing one would show as a bare key. */
const FILES = [
  'MapsScreen.tsx',
  'MapsGallery.tsx',
  'MapStrip.tsx',
  'AddMapForms.tsx',
  'MapEditor.tsx',
  'ConfirmButton.tsx',
  'SessionScreen.tsx',
  'TablePane.tsx',
  'useGmMapHand.tsx',
  'Check.tsx',
];
/** The console's own page reaches the maps catalog with an explicit `maps:` prefix; its bare keys are other catalogs. */
const PREFIXED_ONLY = ['App.tsx', 'Frame.tsx'];

function flatten(value: unknown, prefix = ''): Record<string, string> {
  if (typeof value === 'string') return { [prefix]: value };
  const out: Record<string, string> = {};
  for (const [key, child] of Object.entries(value as object)) {
    Object.assign(out, flatten(child, prefix ? `${prefix}.${key}` : key));
  }
  return out;
}

const used = [...FILES, ...PREFIXED_ONLY].flatMap((file) => {
  const source = readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
  return [...source.matchAll(/\bt\(\s*'(?:(\w+):)?([\w.]+)'/g)]
    .filter((match) => FILES.includes(file) || match[1] === 'maps')
    .map((match) => ({
      file,
      namespace: match[1] ?? 'maps', // in these files a bare key belongs to the maps catalog
      key: match[2]!,
    }));
});

describe('the texts of the maps screens', () => {
  it('finds the texts it is checking (so this test cannot pass by looking at nothing)', () => {
    expect(used.length).toBeGreaterThan(60);
  });

  for (const locale of SUPPORTED_LOCALES) {
    it(`all exist in ${locale}`, () => {
      for (const { file, namespace, key } of used) {
        const catalog = flatten((resources[locale] as Record<string, unknown>)[namespace]);
        const found = [key, `${key}_one`, `${key}_other`].some((candidate) => catalog[candidate]);
        expect(found, `${file}: ${namespace}:${key} in ${locale}`).toBe(true);
      }
    });
  }

  it('every text of the maps catalog is used somewhere (no stale entries)', () => {
    const catalog = Object.keys(flatten(resources.en.maps));
    const usedKeys = new Set(used.filter((u) => u.namespace === 'maps').map((u) => u.key));
    const stale = catalog.filter((key) => {
      const base = key.replace(/_(one|other)$/, '');
      return !usedKeys.has(base) && !usedKeys.has(key);
    });
    expect(stale).toEqual([]);
  });
});
