import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * A connection to either database: the installation's (`schema.ts`) or a campaign's (`campaign-schema.ts`).
 * Repositories use the query builder with their own tables, so one type serves both.
 */
export type AppDatabase = BetterSQLite3Database;

export interface DatabaseHandle {
  readonly db: AppDatabase;
  /** The raw connection, for pragmas and diagnostics only. */
  readonly sqlite: Database.Database;
  close(): void;
}

/** Where the installation's SQL migrations live when running from source. Bundled apps pass their own copy. */
export function defaultMigrationsFolder(): string {
  return fileURLToPath(new URL('../migrations', import.meta.url));
}

/** Where the campaign database's SQL migrations live when running from source (ADR-030). */
export function defaultCampaignMigrationsFolder(): string {
  return fileURLToPath(new URL('../campaign-migrations', import.meta.url));
}

/**
 * Opens (creating if needed) the SQLite database. Foreign keys are enforced and, for file
 * databases, WAL mode is enabled (ARCHITECTURE §21).
 */
export function openDatabase(file: string): DatabaseHandle {
  const sqlite = new Database(file);
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 5000');
  if (file !== ':memory:') sqlite.pragma('journal_mode = WAL');
  const db = drizzle(sqlite);
  return { db, sqlite, close: () => sqlite.close() };
}

/** Applies every pending installation migration. Safe to call at every start. */
export function runMigrations(
  handle: DatabaseHandle,
  migrationsFolder = defaultMigrationsFolder(),
): void {
  migrate(handle.db, { migrationsFolder });
}

/** How many migrations a migration folder holds: the schema version it writes. */
export function migrationSetVersion(migrationsFolder: string): number {
  const journal = JSON.parse(
    readFileSync(join(migrationsFolder, 'meta', '_journal.json'), 'utf8'),
  ) as { entries: unknown[] };
  return journal.entries.length;
}

/**
 * Applies every pending campaign migration and records, in the database itself, the schema version that wrote
 * it (`PRAGMA user_version`, DOMAIN_MODEL §5.4), so a later InnBoard can tell an older or newer campaign apart.
 */
export function runCampaignMigrations(
  handle: DatabaseHandle,
  migrationsFolder = defaultCampaignMigrationsFolder(),
): void {
  migrate(handle.db, { migrationsFolder });
  handle.sqlite.pragma(`user_version = ${migrationSetVersion(migrationsFolder)}`);
}

/** The schema version recorded in a campaign database (0 for one never migrated). */
export function campaignSchemaVersion(handle: DatabaseHandle): number {
  return handle.sqlite.pragma('user_version', { simple: true }) as number;
}
