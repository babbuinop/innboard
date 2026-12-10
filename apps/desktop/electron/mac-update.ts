import { createHash, verify } from 'node:crypto';
import { accessSync, constants, copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { basename, dirname, join } from 'node:path';
import type { MacInstaller } from './updates.js';

/** Where the releases are published (ADR-040): one tag per version. */
const RELEASES = 'https://github.com/babbuinop/innboard/releases';

export interface MacRelease {
  version: string;
  file: string;
  sha512: string;
}

/** The `.zip` of this architecture in `latest-mac.yml`. shortcut: reads electron-builder's fixed layout, not any YAML. */
export function parseMacFeed(text: string, arch: string): MacRelease | null {
  const version = text.match(/^version: '?([^'\n]+)'?$/m)?.[1];
  const files = [...text.matchAll(/- url: (\S+)\n\s+sha512: (\S+)/g)];
  const zip = files.find(([, url]) => url!.endsWith(`-${arch}.zip`));
  return version && zip ? { version, file: zip[1]!, sha512: zip[2]! } : null;
}

function parseVersion(version: string): { core: number[]; pre: string[] } {
  const [core = '', pre] = version.split('-', 2);
  return { core: core.split('.').map(Number), pre: pre ? pre.split('.') : [] };
}

/** Whether `candidate` is a later version than `current` (semver order, so `1.0.0` follows `1.0.0-beta.9`): never a downgrade. */
export function isNewer(candidate: string, current: string): boolean {
  const a = parseVersion(candidate);
  const b = parseVersion(current);
  for (let i = 0; i < 3; i += 1) {
    if ((a.core[i] ?? 0) !== (b.core[i] ?? 0)) return (a.core[i] ?? 0) > (b.core[i] ?? 0);
  }
  if (a.pre.length === 0 || b.pre.length === 0) return a.pre.length === 0 && b.pre.length > 0;
  for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i += 1) {
    const x = a.pre[i];
    const y = b.pre[i];
    if (x === undefined || y === undefined) return x !== undefined;
    if (x === y) continue;
    const numbers = /^\d+$/.test(x) && /^\d+$/.test(y);
    return numbers ? Number(x) > Number(y) : x > y;
  }
  return false;
}

/** The feed's sha512 and our own Ed25519 signature (base64): both must hold. */
export function verifyUpdate(
  zip: Buffer,
  sha512: string,
  signature: string,
  publicKey: string,
): boolean {
  if (createHash('sha512').update(zip).digest('base64') !== sha512) return false;
  try {
    return verify(null, zip, publicKey, Buffer.from(signature.trim(), 'base64'));
  } catch {
    return false;
  }
}

/** Downloads and checks the newer release for `arch` into `dir`. Nothing is written unless it verified; throws or returns null otherwise. */
export async function downloadMacUpdate(options: {
  current: string;
  arch: string;
  dir: string;
  publicKey: string;
  fetchFn?: typeof fetch;
}): Promise<string | null> {
  const get = options.fetchFn ?? fetch;
  const read = async (url: string) => {
    const response = await get(url);
    if (!response.ok) throw new Error(`${response.status} ${url}`);
    return response;
  };
  const release = parseMacFeed(
    await (await read(`${RELEASES}/latest/download/latest-mac.yml`)).text(),
    options.arch,
  );
  if (!release || !isNewer(release.version, options.current)) return null;
  const base = `${RELEASES}/download/public-v${release.version}/${release.file}`;
  // shortcut: the whole zip is held in memory (about 100 MB); stream it if the app grows.
  const zip = Buffer.from(await (await read(base)).arrayBuffer());
  const signature = await (await read(`${base}.sig`)).text();
  if (!verifyUpdate(zip, release.sha512, signature, options.publicKey)) return null;
  rmSync(options.dir, { recursive: true, force: true });
  mkdirSync(options.dir, { recursive: true });
  const path = join(options.dir, release.file);
  writeFileSync(path, zip);
  return path;
}

/** The `.app` this process runs from, or null when it is not one (a development run). */
export function bundlePathOf(execPath: string): string | null {
  const bundle = dirname(dirname(dirname(execPath)));
  return bundle.endsWith('.app') ? bundle : null;
}

/** Whether the bundle can be replaced: not run from a translocated copy, and its folder is writable. */
export function bundleReplaceable(
  bundle: string | null,
  writable: (folder: string) => boolean = (folder) => {
    try {
      accessSync(folder, constants.W_OK);
      return true;
    } catch {
      return false;
    }
  },
): boolean {
  return bundle !== null && !bundle.includes('/AppTranslocation/') && writable(dirname(bundle));
}

export interface MacInstallerOptions {
  version: string;
  arch: string;
  pid: number;
  bundle: string;
  /** The application's own folder for the download and the copy of the swap script. */
  dir: string;
  /** `swap-update.sh` as shipped (outside the asar archive: a shell cannot read inside it). */
  script: string;
  publicKey: string;
}

/** The macOS path of `Updates`: our own download, check and swap (ADR-040), not Squirrel.Mac. */
export function createMacInstaller(options: MacInstallerOptions): MacInstaller {
  let zip: string | null = null;
  let started = false;
  const start = (reopen: boolean) => {
    if (zip === null || started) return;
    started = true;
    try {
      // A copy: the script replaces the bundle it ships in while it runs.
      const copy = join(options.dir, basename(options.script));
      copyFileSync(options.script, copy);
      spawn('/bin/sh', [copy, String(options.pid), options.bundle, zip, reopen ? '1' : '0'], {
        detached: true,
        stdio: 'ignore',
      }).unref();
    } catch {
      // Silent like every update failure: the app still quits, and the next start downloads again.
    }
  };
  return {
    async download() {
      zip = await downloadMacUpdate({
        current: options.version,
        arch: options.arch,
        dir: join(options.dir, 'download'),
        publicKey: options.publicKey,
      });
      return zip !== null;
    },
    installOnQuit: () => start(false),
    restart: () => start(true),
  };
}
