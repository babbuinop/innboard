import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { HANDOUT_STATUSES, SUPPORTED_LOCALES } from '@innboard/domain';
import { resources } from '@innboard/i18n';

/** Every text of the Handouts screen must exist, in every language: a missing one would show as a bare key. */
const FILES = [
  'HandoutsScreen.tsx',
  'HandoutsBoard.tsx',
  'HandoutEditor.tsx',
  'HandoutScreens.tsx',
  'HandoutPicture.tsx',
];
/** The console's own page reaches the handouts catalog with an explicit `handouts:` prefix. */
const PREFIXED_ONLY = ['App.tsx', 'Frame.tsx'];
/** Keys the screen builds from a value (`status.${handout.status}`), so the scan below cannot see them. */
const BUILT = HANDOUT_STATUSES.map((status) => `status.${status}`);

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
    .filter((match) => FILES.includes(file) || match[1] === 'handouts')
    .map((match) => ({ file, namespace: match[1] ?? 'handouts', key: match[2]! }))
    .concat(FILES.includes(file) ? BUILT.map((key) => ({ file, namespace: 'handouts', key })) : []);
});

describe('the texts of the Handouts screen', () => {
  it('finds the texts it is checking (so this test cannot pass by looking at nothing)', () => {
    expect(used.length).toBeGreaterThan(25);
  });

  for (const locale of SUPPORTED_LOCALES) {
    it(`all exist in ${locale}`, () => {
      for (const { file, namespace, key } of used) {
        const catalog = flatten((resources[locale] as Record<string, unknown>)[namespace]);
        expect(catalog[key], `${file}: ${namespace}:${key} in ${locale}`).toBeTruthy();
      }
    });
  }

  it('every text of the handouts catalog is used somewhere (no stale entries)', () => {
    const usedKeys = new Set(used.map((u) => u.key));
    const stale = Object.keys(flatten(resources.en.handouts)).filter((key) => !usedKeys.has(key));
    expect(stale).toEqual([]);
  });
});
