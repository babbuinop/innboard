import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Tablet, TV and phones are on plain HTTP, which is NOT a secure context: these APIs are missing or
 * throw there (ADR-015). A page that uses one works on 127.0.0.1 and breaks at the table.
 */
const FORBIDDEN = [
  /crypto\.randomUUID/,
  /navigator\.clipboard/,
  /navigator\.wakeLock/,
  /navigator\.serviceWorker/,
  /\bSharedArrayBuffer\b/,
  /navigator\.mediaDevices/,
  /navigator\.geolocation/,
];

/** Code only: a comment that explains the rule is allowed to name the API. */
function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe('no secure-context API in what runs on the table devices', () => {
  const roots = ['apps/table-web/src', 'packages/client/src', 'packages/ui/src'];
  const base = fileURLToPath(new URL('../../../', import.meta.url)); // the repository root

  for (const root of roots) {
    it(root, () => {
      const files = sources(join(base, root));
      expect(files.length).toBeGreaterThan(0);
      for (const file of files) {
        const text = withoutComments(readFileSync(file, 'utf8'));
        for (const pattern of FORBIDDEN)
          expect(text, `${file} uses ${pattern}`).not.toMatch(pattern);
      }
    });
  }
});
