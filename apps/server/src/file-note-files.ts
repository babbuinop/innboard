import { randomBytes } from 'node:crypto';
import {
  lstat,
  mkdir,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import type { NoteFiles } from '@innboard/application';
import { DomainError, NOTE_LIMITS } from '@innboard/domain';
import { isLink } from './is-link.js';

const code = (error: unknown): string | undefined => (error as NodeJS.ErrnoException).code;

const outside = () => new DomainError('BAD_REQUEST', { details: [{ code: 'PATH_ESCAPE' }] });
const taken = () =>
  new DomainError('CONFLICT', { details: [{ field: 'name', code: 'NAME_TAKEN' }] });

/**
 * The notes folder on disk (ADR-037). Every path is checked again here, whatever the service did: it must stay inside
 * the folder, even through a folder that is a link. Links are never listed, so a link can lead nowhere, and a notes folder
 * that is itself a link counts as empty and takes nothing.
 */
export class FileNoteFiles implements NoteFiles {
  private readonly root: string;

  constructor(root: string) {
    this.root = resolve(root);
  }

  async list(): Promise<string[]> {
    const found: string[] = [];
    const walk = async (dir: string, prefix: string): Promise<void> => {
      let entries;
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch (error) {
        if (code(error) === 'ENOENT') return;
        throw error;
      }
      for (const entry of entries) {
        if (entry.name.startsWith('.')) continue;
        // `isDirectory` and `isFile` are false for a link, so a link is skipped.
        if (entry.isDirectory()) await walk(join(dir, entry.name), `${prefix}${entry.name}/`);
        else if (entry.isFile() && entry.name.endsWith('.md')) found.push(prefix + entry.name);
      }
    };
    if (isLink(this.root)) return [];
    await walk(this.root, '');
    return found;
  }

  async read(path: string): Promise<string> {
    const file = await this.inside(path);
    try {
      // A link swapped in after the listing is read as nothing, never followed.
      if ((await lstat(file)).isSymbolicLink()) throw new DomainError('NOTE_NOT_FOUND');
      if ((await stat(file)).size > NOTE_LIMITS.bytes)
        throw new DomainError('PAYLOAD_TOO_LARGE', {
          details: [
            {
              field: 'content',
              code: 'NOTE_TOO_LARGE',
              params: { maxKilobytes: NOTE_LIMITS.bytes / 1024 },
            },
          ],
        });
      return await readFile(file, 'utf8');
    } catch (error) {
      throw missing(error);
    }
  }

  async create(path: string, text: string): Promise<void> {
    const file = await this.inside(path);
    await mkdir(dirname(file), { recursive: true });
    try {
      await writeFile(file, text, { flag: 'wx' });
    } catch (error) {
      throw code(error) === 'EEXIST' ? taken() : error;
    }
  }

  /** Written beside and renamed over, so a crash leaves the old note or the new one, never half of it. */
  async replace(path: string, text: string): Promise<void> {
    const file = await this.inside(path);
    const temporary = `${file}.${randomBytes(4).toString('hex')}.tmp`;
    try {
      await writeFile(temporary, text, { flag: 'wx' });
      await rename(temporary, file);
    } catch (error) {
      await rm(temporary, { force: true });
      throw missing(error);
    }
  }

  async move(from: string, to: string): Promise<void> {
    const source = await this.inside(from);
    const target = await this.inside(to);
    if (
      await lstat(target).then(
        () => true,
        () => false,
      )
    )
      throw taken();
    await mkdir(dirname(target), { recursive: true });
    try {
      await rename(source, target);
    } catch (error) {
      throw missing(error);
    }
  }

  async remove(path: string): Promise<void> {
    try {
      await rm(await this.inside(path));
    } catch (error) {
      throw missing(error);
    }
  }

  /** The absolute path of a relative one, or a refusal if it could reach outside the folder. */
  private async inside(path: string): Promise<string> {
    const segments = path.split('/');
    if (
      path.includes('\0') ||
      segments.some((part) => part === '' || part === '.' || part === '..')
    )
      throw outside();
    const file = resolve(this.root, path);
    if (!file.startsWith(this.root + sep) || isLink(this.root)) throw outside();
    const realRoot = await realpath(this.root).catch(() => null);
    if (realRoot === null) return file; // nothing exists yet, so nothing can be a link
    // The nearest folder that exists must really be inside, or a linked folder would lead out.
    for (let at = dirname(file); ; at = dirname(at)) {
      const real = await realpath(at).catch(() => null);
      if (real === null) continue;
      if (real !== realRoot && !real.startsWith(realRoot + sep)) throw outside();
      return file;
    }
  }
}

function missing(error: unknown): unknown {
  return code(error) === 'ENOENT' ? new DomainError('NOTE_NOT_FOUND') : error;
}
