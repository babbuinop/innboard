import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import {
  copyFile,
  mkdir,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  rmdir,
  stat,
} from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type {
  BackupRequest,
  CampaignRecord,
  PreparedRestore,
  StoredBackup,
} from '@innboard/application';
import { DomainError } from '@innboard/domain';
import {
  extractArchive,
  readManifest,
  writeArchive,
  type ArchiveManifest,
} from './campaign-archive.js';

/*
 * Backups (ADR-038): `<data>/backups/<campaign-id>/<date-time UTC> <auto|manual>.zip`, with the uploads once each in
 * `uploads/<sha256>` beside them. One backup runs at a time (the campaign library queues them).
 */

const POOL = 'uploads';
const AUTOMATIC_KEPT = 10;

/** Of a backup folder's files, the automatic backups beyond the newest ten. Manual ones are never dropped. */
export function backupsToDrop(files: readonly string[]): string[] {
  return files
    .filter((name) => name.endsWith(' auto.zip'))
    .sort()
    .slice(0, -AUTOMATIC_KEPT);
}

/** The pool files that none of the remaining backups lists. */
export function unlistedUploads(
  pool: readonly string[],
  remaining: ReadonlyArray<Pick<ArchiveManifest, 'uploads'>>,
): string[] {
  const listed = new Set(remaining.flatMap((manifest) => Object.values(manifest.uploads ?? {})));
  return pool.filter((hash) => !listed.has(hash));
}

export interface BackupSource {
  /** The campaign folder. */
  folder: string;
  record: CampaignRecord;
  /** The database's file name in the folder, and how to write a consistent copy of it elsewhere. */
  database: { name: string; snapshot(target: string): void };
  /** The folder of uploads, which go to the pool instead of the zip. */
  uploads: string;
  /** Whether this path of the folder (written with `/`) stays out of the archive. */
  leftOut(path: string): boolean;
  schemaVersion: number;
  appVersion: string;
}

const CAMPAIGN_ID = /^[A-Za-z0-9-]{1,64}$/;

/** The id comes from the folder's own database, which may be someone else's: it must not choose where this writes. */
function directoryOf(root: string, id: string): string {
  if (!CAMPAIGN_ID.test(id)) throw new Error('The campaign id cannot name a folder.');
  return join(root, id);
}

const BACKUP_NAME =
  /^(?<day>\d{4}-\d\d-\d\d)T(?<hour>\d\d)-(?<minute>\d\d)-(?<rest>\d\d\.\d{3}Z) (?<kind>auto|manual)\.zip$/;

/** The path of one backup, named as the list names it: nothing else is a name, so no request chooses a path. */
function backupPath(root: string, id: string, file: string): string {
  const path = join(directoryOf(root, id), file);
  if (!BACKUP_NAME.test(file) || !existsSync(path)) throw new DomainError('NOT_FOUND');
  return path;
}

async function hashOf(path: string): Promise<string> {
  const hash = createHash('sha256');
  await pipeline(createReadStream(path), hash);
  return hash.digest('hex');
}

/**
 * What of a campaign folder goes into an archive: the database as a consistent snapshot, every other file, and the
 * folders, so that empty ones survive. Uploads are handed to `upload`, which says where they go.
 */
async function gather(
  source: BackupSource,
  snapshot: string,
  upload: (path: string, from: string) => Promise<void>,
) {
  source.database.snapshot(snapshot);
  const files: Array<{ path: string; bytes: Buffer }> = [
    { path: source.database.name, bytes: await readFile(snapshot) },
  ];
  const folders: string[] = [];

  // Links are neither followed nor kept: the reader refuses them.
  const walk = async (prefix: string): Promise<void> => {
    for (const entry of await readdir(join(source.folder, prefix), { withFileTypes: true })) {
      const path = prefix + entry.name;
      if (source.leftOut(path)) continue;
      const isUpload = path === source.uploads || path.startsWith(`${source.uploads}/`);
      const from = join(source.folder, path);
      if (entry.isDirectory()) {
        if (!isUpload) folders.push(path);
        await walk(`${path}/`);
      } else if (!entry.isFile()) {
        continue;
      } else if (!isUpload) {
        files.push({ path, bytes: await readFile(from) });
      } else if (!entry.name.endsWith('.tmp')) {
        await upload(path, from);
      }
    }
  };
  await walk('');
  return { files, folders };
}

const manifestFor = (
  source: BackupSource,
  kind: ArchiveManifest['kind'],
  createdAt: string,
): ArchiveManifest => ({
  format: 1,
  kind,
  campaignId: source.record.id,
  campaignName: source.record.name,
  schemaVersion: source.schemaVersion,
  appVersion: source.appVersion,
  createdAt,
});

export async function makeBackup(
  root: string,
  source: BackupSource,
  request: BackupRequest,
): Promise<void> {
  const directory = directoryOf(root, source.record.id);
  const pool = join(directory, POOL);
  await mkdir(pool, { recursive: true });

  const snapshot = join(directory, `.snapshot-${randomBytes(6).toString('hex')}`);
  try {
    const uploads: Record<string, string> = {};
    const { files, folders } = await gather(source, snapshot, async (path, from) => {
      const hash = await hashOf(from);
      const kept = join(pool, hash);
      if (!existsSync(kept)) {
        await copyFile(from, `${kept}.tmp`);
        await rename(`${kept}.tmp`, kept);
      }
      uploads[path] = hash;
    });

    // Two backups in the same millisecond must not overwrite each other.
    let at = new Date(request.at);
    const target = () =>
      join(directory, `${at.toISOString().replaceAll(':', '-')} ${request.kind}.zip`);
    while (existsSync(target())) at = new Date(at.getTime() + 1);

    await writeArchive(
      target(),
      {
        ...manifestFor(source, 'backup', request.at),
        ...(request.sessionId ? { sessionId: request.sessionId } : {}),
        uploads,
      },
      files,
      folders,
    );
  } finally {
    await rm(snapshot, { force: true });
  }
  await prune(directory);
}

/**
 * The campaign as one self-contained zip, uploads inside, written to a temporary file of `directory` that the caller
 * removes once it has sent it.
 */
export async function makeExport(
  directory: string,
  source: BackupSource,
  at: string,
): Promise<string> {
  const target = join(directory, `.export-${randomBytes(6).toString('hex')}.zip`);
  const snapshot = `${target}.snapshot`;
  try {
    const uploads: Array<{ path: string; from: string }> = [];
    const { files, folders } = await gather(source, snapshot, async (path, from) => {
      uploads.push({ path, from });
    });
    await writeArchive(target, manifestFor(source, 'export', at), [...files, ...uploads], folders);
  } finally {
    await rm(snapshot, { force: true });
  }
  return target;
}

async function prune(directory: string): Promise<void> {
  for (const name of backupsToDrop(await readdir(directory))) await rm(join(directory, name));
  const remaining: ArchiveManifest[] = [];
  for (const name of await readdir(directory)) {
    if (!name.endsWith('.zip')) continue;
    try {
      remaining.push(await readManifest(join(directory, name)));
    } catch {
      return; // A backup that cannot be read may list anything: nothing is deleted from the pool.
    }
  }
  const pool = join(directory, POOL);
  for (const hash of unlistedUploads(await readdir(pool), remaining)) await rm(join(pool, hash));
}
/** Newest first, each with the bytes it added: its zip and the pool files no older backup lists. */
export async function listBackups(root: string, id: string): Promise<StoredBackup[]> {
  const directory = directoryOf(root, id);
  if (!existsSync(directory)) return [];
  const sizeOf = async (path: string) => (await stat(path).catch(() => null))?.size ?? 0;
  const seen = new Set<string>();
  const found: StoredBackup[] = [];
  const names = (await readdir(directory)).filter((name) => BACKUP_NAME.test(name)).sort();
  for (const file of names) {
    const { day, hour, minute, rest, kind } = BACKUP_NAME.exec(file)!.groups!;
    // An unreadable one is still listed, so that it can be deleted; restoring it is refused.
    const manifest = await readManifest(join(directory, file)).catch(() => null);
    let size = await sizeOf(join(directory, file));
    for (const hash of Object.values(manifest?.uploads ?? {})) {
      if (!seen.has(hash)) size += await sizeOf(join(directory, POOL, hash));
      seen.add(hash);
    }
    found.push({
      file,
      kind: kind as StoredBackup['kind'],
      createdAt: `${day}T${hour}:${minute}:${rest}`,
      sessionId: manifest?.sessionId ?? null,
      size,
    });
  }
  return found.reverse();
}

/** Every campaign that has backups, named as its newest readable one names it. */
export async function backedUp(root: string): Promise<Array<{ id: string; name: string }>> {
  if (!existsSync(root)) return [];
  const found: Array<{ id: string; name: string }> = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !CAMPAIGN_ID.test(entry.name)) continue;
    const files = (await readdir(join(root, entry.name)))
      .filter((name) => BACKUP_NAME.test(name))
      .sort()
      .reverse();
    if (files.length === 0) continue;
    let name = entry.name;
    for (const file of files) {
      const manifest = await readManifest(join(root, entry.name, file)).catch(() => null);
      if (!manifest) continue;
      name = manifest.campaignName;
      break;
    }
    found.push({ id: entry.name, name });
  }
  return found.sort((a, b) => a.name.localeCompare(b.name));
}

export async function deleteBackup(
  root: string,
  id: string,
  file: string,
  anyKind = false,
): Promise<void> {
  const path = backupPath(root, id, file);
  if (!anyKind && BACKUP_NAME.exec(file)!.groups!.kind !== 'manual')
    throw new DomainError('CONFLICT', { details: [{ code: 'AUTOMATIC_BACKUP' }] });
  await rm(path);
  await prune(directoryOf(root, id));
}

const refused = (code: string, path: string) =>
  new DomainError('ARCHIVE_INVALID', { details: [{ code, params: { path } }] });

/**
 * Builds a backup whole beside the campaign folder, uploads checked against their hashes, so that a bad one is
 * refused with the folder untouched. `apply` then moves it in; `kept` names the entries of the folder that stay.
 */
export async function prepareRestore(
  root: string,
  id: string,
  file: string,
  options: {
    folder: string;
    schemaVersion: number;
    kept(name: string): boolean;
    /** Whether what was extracted holds this campaign's own database. */
    isCampaign(staging: string): boolean;
  },
): Promise<PreparedRestore> {
  const archive = backupPath(root, id, file);
  // The real folder: moving between it and its neighbours then stays on one disk.
  const folder = await realpath(options.folder);
  const suffix = randomBytes(6).toString('hex');
  const staging = join(dirname(folder), `.restore-${suffix}`);
  const replaced = join(dirname(folder), `.replaced-${suffix}`);
  const discard = () => rm(staging, { recursive: true, force: true });
  try {
    const manifest = await extractArchive(archive, staging, options);
    if (manifest.kind !== 'backup' || manifest.campaignId !== id)
      throw refused('FOREIGN_BACKUP', file);
    for (const [path, hash] of Object.entries(manifest.uploads ?? {})) {
      const target = join(staging, path);
      await mkdir(dirname(target), { recursive: true });
      try {
        await copyFile(join(directoryOf(root, id), POOL, hash), target);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        throw refused('MISSING_UPLOAD', path);
      }
      if ((await hashOf(target)) !== hash) throw refused('ALTERED_UPLOAD', path);
    }
    if (!options.isCampaign(staging)) throw refused('FOREIGN_BACKUP', file);
  } catch (error) {
    await discard();
    throw error;
  }

  // Entry by entry, so that a failure half way puts the folder back as it was.
  // shortcut: a crash during these moves leaves the folder half replaced (the rest is in .replaced-* and in the
  // backup just taken); recover at open if it ever happens.
  const apply = async () => {
    await mkdir(replaced);
    const out: string[] = [];
    const into: string[] = [];
    try {
      for (const entry of await readdir(folder, { withFileTypes: true })) {
        // A link was never in a backup, so nothing could bring it back.
        if (entry.isSymbolicLink() || options.kept(entry.name)) continue;
        await rename(join(folder, entry.name), join(replaced, entry.name));
        out.push(entry.name);
      }
      for (const name of await readdir(staging)) {
        if (existsSync(join(folder, name))) continue; // what stayed wins
        await rename(join(staging, name), join(folder, name));
        into.push(name);
      }
    } catch (error) {
      for (const name of into) await rename(join(folder, name), join(staging, name));
      for (const name of out) await rename(join(replaced, name), join(folder, name));
      await rm(replaced, { recursive: true, force: true });
      throw error;
    }
    await rm(replaced, { recursive: true, force: true });
  };
  return { apply, discard };
}

const folderRefused = (code: string) =>
  new DomainError('CAMPAIGN_FOLDER_INVALID', { details: [{ code }] });

/** As `prepareRestore`, into a folder that is empty or not there yet, which a refusal leaves as it was. */
export async function prepareRebuild(
  root: string,
  id: string,
  file: string,
  options: Parameters<typeof prepareRestore>[3],
): Promise<PreparedRestore> {
  const { folder } = options;
  let made = false;
  try {
    await mkdir(folder);
    made = true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw folderRefused('NOT_A_FOLDER');
    const entries = await readdir(folder).catch(() => {
      throw folderRefused('NOT_A_FOLDER');
    });
    // The Finder leaves this in a folder that looks empty.
    if (entries.some((name) => name !== '.DS_Store')) throw folderRefused('FOLDER_NOT_EMPTY');
  }
  // Only ever removes an empty folder, so after `apply` it does nothing.
  const unmake = async () => {
    if (made) await rmdir(folder).catch(() => undefined);
  };
  try {
    const prepared = await prepareRestore(root, id, file, options);
    return {
      ...prepared,
      discard: async () => {
        await prepared.discard();
        await unmake();
      },
    };
  } catch (error) {
    await unmake();
    throw error;
  }
}
