import { createReadStream, type ReadStream } from 'node:fs';
import { mkdir, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { randomBytes } from 'node:crypto';
import type { AssetStore } from '@innboard/application';
import { isLink } from './is-link.js';

/** Storage keys are built by the server from its own identifiers: this is the only shape it accepts. */
const STORAGE_KEY = /^images\/[A-Za-z0-9-]{1,64}\.(png|jpg)$/;

/** Asset files in a folder the application owns. The database holds their description, never their bytes. */
export class FileAssetStore implements AssetStore {
  private readonly root: string;

  constructor(root: string) {
    this.root = resolve(root);
  }

  /** The absolute path of a key. Refuses anything that is not one of ours, or that would leave the folder. */
  pathOf(storageKey: string): string {
    if (!STORAGE_KEY.test(storageKey)) throw new Error('Not a valid storage key.');
    const path = resolve(this.root, storageKey);
    if (!path.startsWith(this.root + sep)) throw new Error('A storage key left the asset folder.');
    return path;
  }

  private linked(path: string): boolean {
    return [this.root, dirname(path), path].some(isLink);
  }

  /** Written to a temporary file and renamed, so a reader never sees half a file. */
  async put(storageKey: string, bytes: Uint8Array): Promise<void> {
    const path = this.pathOf(storageKey);
    if (this.linked(path)) throw new Error('The asset folder holds a link.');
    await mkdir(dirname(path), { recursive: true });
    const temporary = join(dirname(path), `.${randomBytes(6).toString('hex')}.tmp`);
    try {
      await writeFile(temporary, bytes);
      await rename(temporary, path);
    } catch (error) {
      await unlink(temporary).catch(() => undefined);
      throw error;
    }
  }

  async remove(storageKey: string): Promise<void> {
    const path = this.pathOf(storageKey);
    if (this.linked(path)) return;
    await unlink(path).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
  }

  /** Opens a file for streaming, with its size; `null` if it is not there. */
  async open(storageKey: string): Promise<{ stream: ReadStream; size: number } | null> {
    const path = this.pathOf(storageKey);
    if (this.linked(path)) return null;
    try {
      const { size } = await stat(path);
      return { stream: createReadStream(path), size };
    } catch {
      return null;
    }
  }
}
