import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LAYOUT_FILE_LIMIT, readLayoutFile, writeLayoutFile } from '../../electron/layout-file.js';

/* The GM's pane layout is one small file in the application's folder, never in the campaign (DESIGN_SYSTEM §9.4.1). */

let folder = '';
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'innboard-layout-'));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

describe('the layout file', () => {
  it('gives back what was written', () => {
    const file = join(folder, 'pane-layout.json');
    writeLayoutFile(file, '{"version":1}');
    expect(readLayoutFile(file)).toBe('{"version":1}');
  });

  it('is nothing before the first evening, and nothing when the folder is not there', () => {
    expect(readLayoutFile(join(folder, 'pane-layout.json'))).toBeNull();
    expect(readLayoutFile(join(folder, 'missing', 'pane-layout.json'))).toBeNull();
  });

  it('makes the folder it is written in, and leaves no half-written file behind', () => {
    const file = join(folder, 'deeper', 'pane-layout.json');
    writeLayoutFile(file, 'a');
    writeLayoutFile(file, 'b');
    expect(readFileSync(file, 'utf8')).toBe('b');
    expect(readdirSync(join(folder, 'deeper'))).toEqual(['pane-layout.json']);
  });

  it('does not read, or write, more than a layout can be', () => {
    const file = join(folder, 'pane-layout.json');
    writeFileSync(file, 'x'.repeat(LAYOUT_FILE_LIMIT + 1));
    expect(readLayoutFile(file)).toBeNull();
    expect(() => writeLayoutFile(file, 'x'.repeat(LAYOUT_FILE_LIMIT + 1))).toThrow(/too large/i);
  });
});
