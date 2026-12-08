import { randomBytes } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { PreparedImport } from '@innboard/application';
import { openDatabase, readCampaignDatabaseHeader } from '@innboard/database';
import { ARCHIVE_LIMITS, extractArchive, invalid, tooLarge } from './campaign-archive.js';

/*
 * Import (ADR-038): an export received into a temporary file, checked and extracted whole beside the campaign
 * folders, given its new identity there, and only then moved into place.
 */

export async function prepareImport(
  bytes: AsyncIterable<Uint8Array>,
  options: {
    /** Where the campaign folders are. */
    root: string;
    /** Where the file received waits to be read. */
    dataDir: string;
    id: string;
    schemaVersion: number;
    database: string;
    /** Entries that are this computer's to write, never trusted from a file. */
    ours: readonly string[];
  },
): Promise<PreparedImport> {
  const suffix = randomBytes(6).toString('hex');
  const received = join(options.dataDir, `.import-${suffix}.zip`);
  const staging = join(options.root, `.import-${suffix}`);
  const discard = () => rm(staging, { recursive: true, force: true });
  try {
    let size = 0;
    const cap = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        size += chunk.length;
        if (size > ARCHIVE_LIMITS.bytes) done(tooLarge(ARCHIVE_LIMITS.bytes));
        else done(null, chunk);
      },
    });
    await pipeline(bytes, cap, createWriteStream(received));
    await mkdir(options.root, { recursive: true });
    const manifest = await extractArchive(received, staging, options);
    // A backup's zip lacks its uploads, which stay in the pool beside it.
    if (manifest.kind !== 'export') throw invalid('NOT_AN_EXPORT');
    for (const name of options.ours)
      await rm(join(staging, name), { recursive: true, force: true });

    const file = join(staging, options.database);
    const header = readCampaignDatabaseHeader(file);
    if (!header) throw invalid('UNREADABLE');
    // The manifest's word is not the database's.
    if (header.schemaVersion > options.schemaVersion) throw invalid('TOO_NEW');
    // The database is someone else's: whatever it does when written to is the file's fault.
    let record;
    try {
      const database = openDatabase(file);
      try {
        database.sqlite.prepare('update campaign set id = ?').run(options.id);
      } finally {
        database.close();
      }
      record = readCampaignDatabaseHeader(file)?.record;
    } catch {
      throw invalid('UNREADABLE');
    }
    // A trigger in a crafted database could keep the old identity.
    if (record?.id !== options.id) throw invalid('UNREADABLE');
    return { record, moveTo: (path) => rename(staging, path), discard };
  } catch (error) {
    await discard();
    throw error;
  } finally {
    await rm(received, { force: true });
  }
}
