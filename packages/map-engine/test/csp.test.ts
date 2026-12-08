import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe("drawing under the console's Content-Security-Policy", () => {
  it('the console page forbids eval', () => {
    const policy = read('../../../apps/desktop/vite.config.ts');
    expect(policy).toContain('"script-src \'self\'"');
    expect(policy).not.toContain('unsafe-eval');
  });

  it("so the map view loads Pixi's eval-free build, or the map would never start there", () => {
    // A real browser under that policy is what proves it (the e2e builds a map in the console); this stops
    // the import from being "tidied away" by someone who cannot see why it is needed.
    expect(read('../src/map-view.ts')).toMatch(/^import 'pixi\.js\/unsafe-eval';$/m);
  });
});
