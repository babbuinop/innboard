import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (file: string) => readFileSync(join(import.meta.dirname, '../..', file), 'utf8');
const builder = read('electron-builder.yml');
const setting = (key: string) => new RegExp(`^${key}: (.*)$`, 'm').exec(builder)?.[1];

// These name the folder every installation keeps its data in, and the app Windows upgrades (ADR-040).
// Changing one after a release needs a data migration: do not just update this test.
describe('the application identity', () => {
  it('keeps the application id', () => {
    expect(setting('appId')).toBe('app.innboard.desktop');
  });

  it('keeps the product name everywhere it decides the data folder', () => {
    expect(setting('productName')).toBe('InnBoard');
    expect(JSON.parse(read('package.json'))).toHaveProperty('productName', 'InnBoard');
    expect(/app\.setName\('(.*)'\)/.exec(read('electron/main.ts'))?.[1]).toBe('InnBoard');
  });

  it('names installers without a version, so latest-release download links never change', () => {
    expect(setting('artifactName')).toBe('InnBoard-${arch}.${ext}');
  });

  // electron-updater reads latest*.yml; a "-beta.1" version would otherwise name them beta*.yml (ADR-040).
  it('writes the updater files of the one release channel', () => {
    expect(setting('detectUpdateChannel')).toBe('false');
    expect(builder).toMatch(/^publish:\n {2}provider: github\n {2}owner: babbuinop\n {2}repo: innboard$/m);
  });
});
