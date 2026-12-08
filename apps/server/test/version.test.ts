import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { APPLICATION_VERSION } from '../src/version.js';

function versionOf(relative: string): string {
  const url = new URL(relative, import.meta.url);
  return (JSON.parse(readFileSync(url, 'utf8')) as { version: string }).version;
}

// ADR-027: the product version lives in the root package and in the two shipping
// apps (the server reports it, Electron's app.getVersion() reads it). They move together.
describe('product version', () => {
  it('is the same in the root, the server and the desktop app', () => {
    expect(APPLICATION_VERSION).toBe(versionOf('../../../package.json'));
    expect(versionOf('../../desktop/package.json')).toBe(APPLICATION_VERSION);
  });
});
