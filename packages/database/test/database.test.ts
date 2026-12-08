import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  campaignSchemaVersion,
  defaultCampaignMigrationsFolder,
  migrationSetVersion,
  openDatabase,
  runCampaignMigrations,
  runMigrations,
  type DatabaseHandle,
} from '../src/client.js';
import {
  SqliteCampaignLibraryRepository,
  SqliteCampaignRecordRepository,
} from '../src/campaign-repositories.js';
import { SqliteDatabaseProbe } from '../src/probe.js';

let dir: string;
let handle: DatabaseHandle;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'innboard-db-'));
  handle = openDatabase(join(dir, 'innboard.sqlite'));
  runMigrations(handle);
});

afterEach(() => {
  handle.close();
  rmSync(dir, { recursive: true, force: true });
});

const tablesOf = (db: DatabaseHandle) =>
  (
    db.sqlite
      .prepare(
        "select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name not like '__drizzle%' order by name",
      )
      .all() as Array<{ name: string }>
  ).map((row) => row.name);

describe('connection', () => {
  it('enforces foreign keys and uses WAL', () => {
    expect(handle.sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(handle.sqlite.pragma('journal_mode', { simple: true })).toBe('wal');
  });

  it('applies migrations idempotently', () => {
    expect(() => runMigrations(handle)).not.toThrow();
  });
});

describe('two databases (ADR-030)', () => {
  it('keeps only the devices and the campaign library in the installation', () => {
    expect(tablesOf(handle)).toEqual(['campaign_library', 'devices']);
  });

  it('keeps the campaign row and every content table in a campaign database, and records its version', () => {
    const campaign = openDatabase(join(dir, 'campaign.sqlite'));
    runCampaignMigrations(campaign);
    expect(tablesOf(campaign)).toEqual([
      'assets',
      'campaign',
      'character_holds',
      'characters',
      'dungeons',
      'handout_grants',
      'handouts',
      'map_areas',
      'maps',
      'scene_marks',
      'screen_handouts',
      'sessions',
      'table_state',
      'token_definitions',
      'token_instances',
    ]);
    expect(campaignSchemaVersion(campaign)).toBe(
      migrationSetVersion(defaultCampaignMigrationsFolder()),
    );
    expect(campaignSchemaVersion(campaign)).toBeGreaterThan(0);
    campaign.close();
  });
});

describe('the campaign row', () => {
  let campaign: DatabaseHandle;
  beforeEach(() => {
    campaign = openDatabase(':memory:');
    runCampaignMigrations(campaign);
  });
  afterEach(() => campaign.close());

  const record = {
    id: 'a5a6c1f8-4a3e-4b0f-8e65-2d92a1c81b23',
    name: 'The Forgotten Keep',
    description: null as string | null,
    createdAt: '2026-11-23T15:30:00.123Z',
    updatedAt: '2026-11-23T15:30:00.123Z',
  };

  it('round-trips, keeping millisecond timestamps as ISO strings', () => {
    const repository = new SqliteCampaignRecordRepository(campaign.db);
    expect(repository.get()).toBeNull();
    repository.insert(record);
    expect(repository.get()).toEqual(record);
  });

  it('describes the campaign, and clears the description', () => {
    const repository = new SqliteCampaignRecordRepository(campaign.db);
    repository.insert(record);
    repository.describe('A short tale', '2026-11-24T10:00:00.000Z');
    expect(repository.get()).toMatchObject({
      description: 'A short tale',
      updatedAt: '2026-11-24T10:00:00.000Z',
    });
    repository.describe(null, '2026-11-24T11:00:00.000Z');
    expect(repository.get()!.description).toBeNull();
  });

  it('is one row: a second campaign never fits in the same database', () => {
    const repository = new SqliteCampaignRecordRepository(campaign.db);
    repository.insert(record);
    expect(() => repository.insert({ ...record, id: 'other' })).toThrow();
  });

  it('refuses an empty or over-long name', () => {
    const repository = new SqliteCampaignRecordRepository(campaign.db);
    expect(() => repository.insert({ ...record, name: '' })).toThrow(/CHECK/);
    expect(() => repository.insert({ ...record, name: 'x'.repeat(121) })).toThrow(/CHECK/);
  });
});

describe('SqliteCampaignLibraryRepository', () => {
  const entry = (id: string, path: string, createdAt = '2026-11-23T15:30:00.000Z') => ({
    id,
    path,
    name: `Campaign ${id}`,
    description: null as string | null,
    open: false,
    lastOpenedAt: null,
    createdAt,
    packConfirmed: false,
    archived: false,
  });

  it('lists the most recently opened first, then the others newest first', async () => {
    const library = new SqliteCampaignLibraryRepository(handle.db);
    await library.insert(entry('a', '/c/a', '2026-11-20T00:00:00.000Z'));
    await library.insert(entry('b', '/c/b', '2026-11-21T00:00:00.000Z'));
    await library.insert(entry('c', '/c/c', '2026-11-22T00:00:00.000Z'));
    await library.markOpen('a', '2026-11-25T00:00:00.000Z', 'Campaign a', null);
    expect((await library.list()).map((row) => row.id)).toEqual(['a', 'c', 'b']);
  });

  it('keeps at most one open entry, and remembers it until closed', async () => {
    const library = new SqliteCampaignLibraryRepository(handle.db);
    await library.insert(entry('a', '/c/a'));
    await library.insert(entry('b', '/c/b'));
    await library.markOpen('a', '2026-11-25T00:00:00.000Z', 'Renamed in its folder', null);
    await library.markOpen('b', '2026-11-26T00:00:00.000Z', 'Campaign b', null);
    expect((await library.list()).filter((row) => row.open).map((row) => row.id)).toEqual(['b']);
    expect(await library.findById('a')).toMatchObject({
      name: 'Renamed in its folder',
      lastOpenedAt: '2026-11-25T00:00:00.000Z',
    });
    await library.markClosed();
    expect(await library.findOpen()).toBeNull();
  });

  it('remembers a confirmed pack, and a new entry starts unconfirmed', async () => {
    const library = new SqliteCampaignLibraryRepository(handle.db);
    await library.insert(entry('a', '/c/a'));
    expect((await library.findById('a'))!.packConfirmed).toBe(false);
    await library.confirmPack('a');
    expect((await library.findById('a'))!.packConfirmed).toBe(true);
  });

  it('archives and unarchives an entry without changing anything else', async () => {
    const library = new SqliteCampaignLibraryRepository(handle.db);
    await library.insert(entry('a', '/c/a'));
    const before = await library.findById('a');
    await library.setArchived('a', true);
    expect(await library.findById('a')).toEqual({ ...before, archived: true });
    await library.setArchived('a', false);
    expect(await library.findById('a')).toEqual(before);
  });

  it('keeps a description, takes the one in the folder on open and on relocate, and clears it', async () => {
    const library = new SqliteCampaignLibraryRepository(handle.db);
    await library.insert({ ...entry('a', '/c/a'), description: 'First' });
    expect((await library.findById('a'))!.description).toBe('First');
    await library.describe('a', 'Second');
    expect((await library.findById('a'))!.description).toBe('Second');
    await library.markOpen('a', '2026-11-25T00:00:00.000Z', 'Campaign a', 'From the folder');
    expect((await library.findById('a'))!.description).toBe('From the folder');
    await library.relocate('a', '/c/moved', 'Campaign a', 'Moved with it');
    expect((await library.findById('a'))!.description).toBe('Moved with it');
    await library.describe('a', null);
    expect((await library.findById('a'))!.description).toBeNull();
  });

  it('refuses two entries for one folder, and a second open row in the table itself', async () => {
    const library = new SqliteCampaignLibraryRepository(handle.db);
    await library.insert(entry('a', '/c/a'));
    await expect(library.insert(entry('b', '/c/a'))).rejects.toThrow(/UNIQUE/);
    await library.insert({ ...entry('c', '/c/c'), open: true });
    await expect(library.insert({ ...entry('d', '/c/d'), open: true })).rejects.toThrow(/UNIQUE/);
  });
});

describe('SqliteDatabaseProbe', () => {
  it('reports CONNECTED while open and UNAVAILABLE once closed', async () => {
    const probe = new SqliteDatabaseProbe(handle);
    expect(await probe.check()).toBe('CONNECTED');
    handle.close();
    expect(await probe.check()).toBe('UNAVAILABLE');
    handle = openDatabase(':memory:');
  });
});
