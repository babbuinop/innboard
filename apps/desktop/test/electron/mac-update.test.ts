import { generateKeyPairSync, createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  bundlePathOf,
  bundleReplaceable,
  downloadMacUpdate,
  isNewer,
  parseMacFeed,
  verifyUpdate,
} from '../../electron/mac-update.js';
import { sign } from 'node:crypto';

const pair = () => generateKeyPairSync('ed25519');
const pem = (key: ReturnType<typeof pair>['publicKey']) =>
  key.export({ type: 'spki', format: 'pem' }).toString();
const sha = (bytes: Buffer) => createHash('sha512').update(bytes).digest('base64');

describe('isNewer', () => {
  it.each([
    ['1.0.0-beta.3', '1.0.0-beta.2', true],
    ['1.0.0-beta.10', '1.0.0-beta.9', true],
    ['1.0.0-beta.3.1', '1.0.0-beta.3', true],
    ['1.0.0-beta.4', '1.0.0-beta.3.1', true],
    ['1.0.0', '1.0.0-beta.9', true],
    ['1.0.1', '1.0.0', true],
    ['1.0.0-beta.2', '1.0.0-beta.2', false],
    ['1.0.0-beta.1', '1.0.0-beta.2', false],
    ['1.0.0-beta.9', '1.0.0', false],
    ['0.9.9', '1.0.0-beta.1', false],
  ])('%s over %s: %s', (a, b, expected) => expect(isNewer(a, b)).toBe(expected));
});

describe('parseMacFeed', () => {
  const feed = `version: 1.0.0-beta.3
files:
  - url: InnBoard-arm64.zip
    sha512: AAA
    size: 1
  - url: InnBoard-x64.zip
    sha512: BBB
    size: 2
  - url: InnBoard-arm64.dmg
    sha512: CCC
    size: 3
path: InnBoard-arm64.zip
`;
  it('picks the zip of the architecture', () => {
    expect(parseMacFeed(feed, 'x64')).toEqual({
      version: '1.0.0-beta.3',
      file: 'InnBoard-x64.zip',
      sha512: 'BBB',
    });
    expect(parseMacFeed(feed, 'ia32')).toBeNull();
  });
});

describe('bundle', () => {
  it('is found from the executable, and only an .app', () => {
    expect(bundlePathOf('/Applications/InnBoard.app/Contents/MacOS/InnBoard')).toBe(
      '/Applications/InnBoard.app',
    );
    expect(bundlePathOf('/repo/node_modules/electron/dist/electron')).toBeNull();
  });
  it.each([
    ['/Applications/InnBoard.app', true, true],
    ['/Applications/InnBoard.app', false, false],
    ['/private/var/folders/x/AppTranslocation/ABC/d/InnBoard.app', true, false],
    [null, true, false],
  ])('%s, writable %s: replaceable %s', (bundle, writable, expected) =>
    expect(bundleReplaceable(bundle, () => writable)).toBe(expected),
  );
});

describe('verifyUpdate', () => {
  const zip = Buffer.from('the update');
  const keys = pair();
  const signature = sign(null, zip, keys.privateKey).toString('base64');
  it('accepts a genuine zip', () =>
    expect(verifyUpdate(zip, sha(zip), signature, pem(keys.publicKey))).toBe(true));
  it('refuses a changed byte', () => {
    const changed = Buffer.from('the updatf');
    expect(verifyUpdate(changed, sha(changed), signature, pem(keys.publicKey))).toBe(false);
  });
  it('refuses a signature from another key', () => {
    expect(verifyUpdate(zip, sha(zip), signature, pem(pair().publicKey))).toBe(false);
  });
  it('refuses a wrong feed checksum and an empty signature', () => {
    expect(verifyUpdate(zip, 'nope', signature, pem(keys.publicKey))).toBe(false);
    expect(verifyUpdate(zip, sha(zip), '', pem(keys.publicKey))).toBe(false);
  });
});

describe('downloadMacUpdate', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'mac-update-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const keys = pair();
  const zip = Buffer.from('new bundle');
  const serve = (over: { sig?: string; version?: string; hash?: string } = {}) => {
    const requests: string[] = [];
    const feed = `version: ${over.version ?? '1.0.0-beta.3'}\nfiles:\n  - url: InnBoard-arm64.zip\n    sha512: ${over.hash ?? sha(zip)}\n    size: 10\n`;
    const fetchFn = (async (url: string) => {
      requests.push(url);
      const body = url.endsWith('latest-mac.yml')
        ? feed
        : url.endsWith('.sig')
          ? (over.sig ?? sign(null, zip, keys.privateKey).toString('base64'))
          : zip;
      return new Response(body);
    }) as unknown as typeof fetch;
    return { fetchFn, requests };
  };
  const run = (fetchFn: typeof fetch, current = '1.0.0-beta.2') =>
    downloadMacUpdate({
      current,
      arch: 'arm64',
      dir: join(dir, 'd'),
      publicKey: pem(keys.publicKey),
      fetchFn,
    });

  it('downloads a newer verified release into the folder', async () => {
    const path = await run(serve().fetchFn);
    expect(path).toBe(join(dir, 'd', 'InnBoard-arm64.zip'));
    expect(readdirSync(join(dir, 'd'))).toEqual(['InnBoard-arm64.zip']);
  });
  it('downloads nothing for the same or an older version', async () => {
    const { fetchFn, requests } = serve({ version: '1.0.0-beta.2' });
    expect(await run(fetchFn)).toBeNull();
    expect(requests).toHaveLength(1);
  });
  it('leaves nothing behind for a bad signature, another key or a wrong checksum', async () => {
    for (const over of [
      { sig: 'AAAA' },
      { sig: sign(null, zip, pair().privateKey).toString('base64') },
      { hash: 'nope' },
    ]) {
      expect(await run(serve(over).fetchFn)).toBeNull();
      expect(existsSync(join(dir, 'd'))).toBe(false);
    }
  });
  it('fails, silently for its caller, when the signature file is missing', async () => {
    const missing = (async (url: string) =>
      url.endsWith('.sig')
        ? new Response('', { status: 404 })
        : serve().fetchFn(url)) as unknown as typeof fetch;
    await expect(run(missing)).rejects.toThrow('404');
    expect(existsSync(join(dir, 'd'))).toBe(false);
  });
});
