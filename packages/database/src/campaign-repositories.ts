import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { desc, eq, sql } from 'drizzle-orm';
import type {
  CampaignLibraryRepository,
  CampaignLibraryRow,
  CampaignRecord,
} from '@innboard/application';
import type { AppDatabase } from './client.js';
import { campaign } from './campaign-schema.js';
import { campaignLibrary } from './schema.js';

const iso = (ms: number): string => new Date(ms).toISOString();
const ms = (value: string): number => Date.parse(value);

const libraryFromRow = (row: typeof campaignLibrary.$inferSelect): CampaignLibraryRow => ({
  id: row.id,
  path: row.path,
  name: row.name,
  description: row.description,
  open: row.isOpen,
  lastOpenedAt: row.lastOpenedAt === null ? null : iso(row.lastOpenedAt),
  createdAt: iso(row.createdAt),
  packConfirmed: row.packConfirmed,
  archived: row.archived,
});

/** The installation's campaign library (DOMAIN_MODEL §5.4). */
export class SqliteCampaignLibraryRepository implements CampaignLibraryRepository {
  constructor(private readonly db: AppDatabase) {}

  async list(): Promise<CampaignLibraryRow[]> {
    return this.db
      .select()
      .from(campaignLibrary)
      .orderBy(
        // Most recently opened first, then never opened ones, newest first.
        sql`${campaignLibrary.lastOpenedAt} is null`,
        desc(campaignLibrary.lastOpenedAt),
        desc(campaignLibrary.createdAt),
      )
      .all()
      .map(libraryFromRow);
  }

  async findById(id: string): Promise<CampaignLibraryRow | null> {
    const row = this.db.select().from(campaignLibrary).where(eq(campaignLibrary.id, id)).get();
    return row ? libraryFromRow(row) : null;
  }

  async findOpen(): Promise<CampaignLibraryRow | null> {
    const row = this.db
      .select()
      .from(campaignLibrary)
      .where(eq(campaignLibrary.isOpen, true))
      .get();
    return row ? libraryFromRow(row) : null;
  }

  async insert(row: CampaignLibraryRow): Promise<void> {
    this.db
      .insert(campaignLibrary)
      .values({
        id: row.id,
        path: row.path,
        name: row.name,
        description: row.description,
        isOpen: row.open,
        lastOpenedAt: row.lastOpenedAt === null ? null : ms(row.lastOpenedAt),
        createdAt: ms(row.createdAt),
        packConfirmed: row.packConfirmed,
        archived: row.archived,
      })
      .run();
  }

  async confirmPack(id: string): Promise<void> {
    this.db
      .update(campaignLibrary)
      .set({ packConfirmed: true })
      .where(eq(campaignLibrary.id, id))
      .run();
  }

  async markOpen(id: string, at: string, name: string, description: string | null): Promise<void> {
    this.db.transaction((tx) => {
      tx.update(campaignLibrary)
        .set({ isOpen: false })
        .where(eq(campaignLibrary.isOpen, true))
        .run();
      tx.update(campaignLibrary)
        .set({ isOpen: true, lastOpenedAt: ms(at), name, description })
        .where(eq(campaignLibrary.id, id))
        .run();
    });
  }

  async markClosed(): Promise<void> {
    this.db
      .update(campaignLibrary)
      .set({ isOpen: false })
      .where(eq(campaignLibrary.isOpen, true))
      .run();
  }

  async relocate(
    id: string,
    path: string,
    name: string,
    description: string | null,
    packConfirmed?: boolean,
  ): Promise<void> {
    this.db
      .update(campaignLibrary)
      // Drizzle leaves out an `undefined` column, so the entry keeps its answer.
      .set({ path, name, description, packConfirmed })
      .where(eq(campaignLibrary.id, id))
      .run();
  }

  async rename(id: string, name: string): Promise<void> {
    this.db.update(campaignLibrary).set({ name }).where(eq(campaignLibrary.id, id)).run();
  }

  async describe(id: string, description: string | null): Promise<void> {
    this.db.update(campaignLibrary).set({ description }).where(eq(campaignLibrary.id, id)).run();
  }

  async setArchived(id: string, archived: boolean): Promise<void> {
    this.db.update(campaignLibrary).set({ archived }).where(eq(campaignLibrary.id, id)).run();
  }

  async remove(id: string): Promise<void> {
    this.db.delete(campaignLibrary).where(eq(campaignLibrary.id, id)).run();
  }
}

/** The campaign database's one `campaign` row: what the folder says about itself. */
export class SqliteCampaignRecordRepository {
  constructor(private readonly db: AppDatabase) {}

  get(): CampaignRecord | null {
    // `select *`, not the schema's columns: a folder is inspected before it is upgraded, so newer ones may be absent.
    const row = this.db.get<
      | { id: string; name: string; description?: string; created_at: number; updated_at: number }
      | undefined
    >(sql`select * from campaign where slot = 1`);
    return row
      ? {
          id: row.id,
          name: row.name,
          description: row.description ?? null,
          createdAt: iso(row.created_at),
          updatedAt: iso(row.updated_at),
        }
      : null;
  }

  /** Renames the one campaign row. */
  rename(name: string, at: string): void {
    this.db
      .update(campaign)
      .set({ name, updatedAt: ms(at) })
      .where(eq(campaign.slot, 1))
      .run();
  }

  /** Describes the one campaign row, or clears the description with `null`. */
  describe(description: string | null, at: string): void {
    this.db
      .update(campaign)
      .set({ description, updatedAt: ms(at) })
      .where(eq(campaign.slot, 1))
      .run();
  }

  insert(record: CampaignRecord): void {
    this.db
      .insert(campaign)
      .values({
        slot: 1,
        id: record.id,
        name: record.name,
        description: record.description,
        createdAt: ms(record.createdAt),
        updatedAt: ms(record.updatedAt),
      })
      .run();
  }
}

/** What a campaign database says about itself, read without changing it. */
export interface CampaignDatabaseHeader {
  record: CampaignRecord;
  /** The schema version that wrote it (`PRAGMA user_version`). */
  schemaVersion: number;
}

/**
 * Reads a file's campaign row and schema version, or `null` when it is not a campaign database (not SQLite, no
 * campaign table, no campaign row). It never writes: the connection runs no pragma and a clean close leaves the
 * folder as it found it. A newer or older schema is read the same way, so it works for any version.
 */
export function readCampaignDatabaseHeader(file: string): CampaignDatabaseHeader | null {
  const attempt = (readonly: boolean): CampaignDatabaseHeader | null => {
    const sqlite = new Database(file, { fileMustExist: true, readonly });
    try {
      const record = new SqliteCampaignRecordRepository(drizzle(sqlite)).get();
      if (!record) return null;
      return {
        record,
        schemaVersion: sqlite.pragma('user_version', { simple: true }) as number,
      };
    } finally {
      sqlite.close();
    }
  };
  try {
    return attempt(false);
  } catch {
    // Not a database, no such table, or a folder this account cannot write to: a read-only look decides.
    try {
      return attempt(true);
    } catch {
      return null;
    }
  }
}
