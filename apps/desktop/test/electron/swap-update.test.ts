import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const script = join(import.meta.dirname, '../../scripts/swap-update.sh');

// The script uses `ditto`, which only macOS has.
describe.skipIf(process.platform !== 'darwin')('swap-update.sh', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'swap-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const fakeApp = (name: string, version: string) => {
    const app = join(dir, name);
    mkdirSync(join(app, 'Contents'), { recursive: true });
    writeFileSync(join(app, 'Contents', 'version'), version);
    return app;
  };
  /** A zip holding `InnBoard.app` of `version`, as electron-builder makes it. */
  const zipOf = (version: string) => {
    const src = join(dir, `src-${version}`);
    mkdirSync(src);
    const app = join(src, 'InnBoard.app');
    mkdirSync(join(app, 'Contents'), { recursive: true });
    writeFileSync(join(app, 'Contents', 'version'), version);
    const zip = join(dir, `${version}.zip`);
    execFileSync('ditto', ['-c', '-k', '--keepParent', app, zip]);
    return zip;
  };
  const run = (pid: number, bundle: string, zip: string) => {
    return new Promise<number | null>((resolve) =>
      spawn('/bin/sh', [script, String(pid), bundle, zip, '0'], { stdio: 'ignore' }).on(
        'exit',
        resolve,
      ),
    );
  };
  const version = (bundle: string) => readFileSync(join(bundle, 'Contents', 'version'), 'utf8');
  const leftovers = () =>
    execFileSync('ls', ['-A', dir])
      .toString()
      .split('\n')
      .filter((name) => name.startsWith('.innboard'));

  it('replaces the bundle, removes the old one and the zip', async () => {
    const bundle = fakeApp('InnBoard.app', 'old');
    const zip = zipOf('new');
    expect(await run(999999, bundle, zip)).toBe(0);
    expect(version(bundle)).toBe('new');
    expect(existsSync(zip)).toBe(false);
    expect(leftovers()).toEqual([]);
  });

  it('leaves the old bundle intact when the zip is bad', async () => {
    const bundle = fakeApp('InnBoard.app', 'old');
    const zip = join(dir, 'bad.zip');
    writeFileSync(zip, 'not a zip');
    expect(await run(999999, bundle, zip)).toBe(1);
    expect(version(bundle)).toBe('old');
    expect(leftovers()).toEqual([]);
  });

  it('waits for the process to end before touching the bundle', async () => {
    const bundle = fakeApp('InnBoard.app', 'old');
    const zip = zipOf('new');
    const live = spawn('sleep', ['1.5'], { stdio: 'ignore' });
    const done = run(live.pid!, bundle, zip);
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(version(bundle)).toBe('old');
    expect(await done).toBe(0);
    expect(version(bundle)).toBe('new');
  });
});
