import { randomBytes } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { Readable } from 'node:stream';
import { open, type Entry, type ZipFile as ReadZip } from 'yauzl';
import { ZipFile } from 'yazl';
import { z } from 'zod';
import { brokenNames, DomainError } from '@innboard/domain';

/*
 * The campaign archive (ADR-038): a zip of the campaign folder plus `manifest.json`. Reading one is a trust boundary,
 * whoever wrote it, so every check runs before anything is written.
 */

const MANIFEST = 'manifest.json';
const MANIFEST_BYTES = 8 * 1024 * 1024;

/** The caps on what is read out of an archive (DOMAIN_MODEL §11.2b). */
export const ARCHIVE_LIMITS = { entries: 20_000, bytes: 4 * 1024 ** 3 };

const manifestSchema = z.object({
  format: z.literal(1),
  kind: z.enum(['backup', 'export']),
  campaignId: z.string(),
  campaignName: z.string(),
  schemaVersion: z.number().int().nonnegative(),
  appVersion: z.string(),
  createdAt: z.string(),
  sessionId: z.string().optional(),
  /** Backups only: each upload's path in the folder and the SHA-256 that names it in the pool. */
  uploads: z.record(z.string(), z.string().regex(/^[0-9a-f]{64}$/)).optional(),
});
export type ArchiveManifest = z.infer<typeof manifestSchema>;

export const invalid = (code: string, path?: string) =>
  new DomainError('ARCHIVE_INVALID', {
    details: [{ code, ...(path === undefined ? {} : { params: { path } }) }],
  });

export const tooLarge = (bytes: number) =>
  new DomainError('ARCHIVE_INVALID', {
    details: [{ code: 'TOO_LARGE', params: { maxMegabytes: Math.floor(bytes / 1024 ** 2) } }],
  });

/** Written beside `target` and renamed, so a half-written archive is never taken for one. */
export async function writeArchive(
  target: string,
  manifest: ArchiveManifest,
  files: ReadonlyArray<{ path: string; bytes: Buffer } | { path: string; from: string }>,
  folders: readonly string[],
): Promise<void> {
  const zip = new ZipFile();
  zip.addBuffer(Buffer.from(JSON.stringify(manifest, null, 2)), MANIFEST);
  for (const folder of folders) zip.addEmptyDirectory(folder);
  for (const file of files) {
    if ('from' in file) zip.addFile(file.from, file.path);
    else zip.addBuffer(file.bytes, file.path);
  }
  // yazl reports a file that vanished or changed on the zip, not on its stream: unheard, it would stop the server.
  const output = zip.outputStream as Readable;
  zip.on('error', (error: Error) => output.destroy(error));
  zip.end();
  const temporary = `${target}.tmp`;
  try {
    await pipeline(output, createWriteStream(temporary));
    await rename(temporary, target);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

interface OpenArchive {
  zip: ReadZip;
  entries: Array<{ name: string; entry: Entry }>;
}

/** The zip's directory, read whole. Names come raw, so that the checks here, with their codes, are the only ones. */
function openArchive(path: string, maxEntries: number): Promise<OpenArchive> {
  return new Promise((resolve, reject) => {
    open(path, { lazyEntries: true, autoClose: false, decodeStrings: false }, (failure, zip) => {
      if (failure) return reject(invalid('UNREADABLE'));
      const fail = (error: Error) => {
        zip.close();
        reject(error);
      };
      if (zip.entryCount > maxEntries) return fail(invalid('TOO_MANY_ENTRIES'));
      const entries: OpenArchive['entries'] = [];
      zip.on('entry', (entry: Entry) => {
        entries.push({ name: (entry.fileName as unknown as Buffer).toString('utf8'), entry });
        zip.readEntry();
      });
      zip.on('end', () => resolve({ zip, entries }));
      zip.on('error', () => fail(invalid('UNREADABLE')));
      zip.readEntry();
    });
  });
}

const streamOf = (zip: ReadZip, entry: Entry): Promise<Readable> =>
  new Promise((resolve, reject) =>
    zip.openReadStream(entry, (error, stream) =>
      error ? reject(invalid('UNREADABLE')) : resolve(stream),
    ),
  );

async function manifestOf({ zip, entries }: OpenArchive): Promise<ArchiveManifest> {
  const found = entries.find(({ name }) => name === MANIFEST);
  if (!found) throw invalid('NO_MANIFEST');
  if (found.entry.uncompressedSize > MANIFEST_BYTES) throw tooLarge(MANIFEST_BYTES);
  let raw: unknown;
  try {
    const chunks: Buffer[] = [];
    for await (const chunk of await streamOf(zip, found.entry)) chunks.push(chunk as Buffer);
    raw = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw invalid('UNREADABLE');
  }
  if ((raw as { format?: unknown } | null)?.format !== 1) throw invalid('UNKNOWN_FORMAT');
  const parsed = manifestSchema.safeParse(raw);
  if (!parsed.success) throw invalid('UNREADABLE');
  return parsed.data;
}

/** The manifest alone, with none of the entry checks: what pruning needs of a backup this installation wrote. */
export async function readManifest(path: string): Promise<ArchiveManifest> {
  const archive = await openArchive(path, ARCHIVE_LIMITS.entries);
  try {
    return await manifestOf(archive);
  } finally {
    archive.zip.close();
  }
}

/** Every path stays inside the folder and holds only portable names, no two of them the same (ADR-038). */
function checkPaths(paths: readonly string[]): void {
  // A path that is a file cannot also be a folder: extraction would fail half way.
  const plain = new Set(paths.filter((path) => !path.endsWith('/')));
  const all = new Set<string>();
  const files = new Set<string>();
  for (const path of paths) {
    const bare = path.replace(/\/$/, '');
    const parts = bare.split('/');
    if (parts.some((part) => part === '' || part === '.' || part === '..'))
      throw invalid('UNSAFE_PATH', path);
    if (files.has(bare)) throw invalid('BAD_NAME', path);
    files.add(bare);
    for (let depth = 1; depth <= parts.length; depth += 1) {
      const head = parts.slice(0, depth).join('/');
      if (depth < parts.length && plain.has(head)) throw invalid('BAD_NAME', path);
      all.add(head);
    }
  }
  const [broken] = brokenNames('archive', [...all]);
  if (broken) throw invalid('BAD_NAME', broken.path);
}

const isSymlink = (entry: Entry) => ((entry.externalFileAttributes >>> 16) & 0o170000) === 0o120000;

/**
 * Checks an archive whole, then extracts it into a temporary folder beside `destination` and moves that into place:
 * `destination` appears complete or not at all. Uploads a backup keeps in its pool are the caller's to bring.
 */
export async function extractArchive(
  path: string,
  destination: string,
  options: { schemaVersion: number; limits?: typeof ARCHIVE_LIMITS },
): Promise<ArchiveManifest> {
  const limits = options.limits ?? ARCHIVE_LIMITS;
  const archive = await openArchive(path, limits.entries);
  try {
    const { zip, entries } = archive;
    const link = entries.find(({ entry }) => isSymlink(entry));
    if (link) throw invalid('SYMLINK', link.name);
    // The declared sizes can be trusted: yauzl fails a stream that does not match its own.
    const total = entries.reduce((sum, { entry }) => sum + entry.uncompressedSize, 0);
    if (total > limits.bytes) throw tooLarge(limits.bytes);
    const manifest = await manifestOf(archive);
    if (manifest.schemaVersion > options.schemaVersion) throw invalid('TOO_NEW');
    const outside = Object.keys(manifest.uploads ?? {}).find((key) => !key.startsWith('assets/'));
    if (outside !== undefined) throw invalid('UNSAFE_PATH', outside);
    checkPaths([...entries.map(({ name }) => name), ...Object.keys(manifest.uploads ?? {})]);

    const temporary = join(dirname(destination), `.extract-${randomBytes(6).toString('hex')}`);
    await mkdir(temporary, { recursive: true });
    try {
      for (const { name, entry } of entries) {
        if (name === MANIFEST) continue;
        const target = join(temporary, name);
        if (name.endsWith('/')) {
          await mkdir(target, { recursive: true });
          continue;
        }
        await mkdir(dirname(target), { recursive: true });
        await pipeline(await streamOf(zip, entry), createWriteStream(target, { flags: 'wx' }));
      }
      await rename(temporary, destination);
    } catch (error) {
      await rm(temporary, { recursive: true, force: true });
      // A failure of the disk is the system's; anything else is the archive's content.
      throw (error as NodeJS.ErrnoException).syscall || error instanceof DomainError
        ? error
        : invalid('UNREADABLE');
    }
    return manifest;
  } finally {
    archive.zip.close();
  }
}
