import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { defaultMigrationsFolder } from '../src/client.js';

const folder = defaultMigrationsFolder();
const migrations = readdirSync(folder)
  .filter((file) => file.endsWith('.sql'))
  .sort();
/** The migration that moved holds into the campaign database (release 0.6, studio ticket 05). */
const holdsMoved = migrations.findIndex((file) => file.startsWith('0011_'));

function apply(db: Database.Database, file: string): void {
  const sql = readFileSync(join(folder, file), 'utf8');
  for (const statement of sql.split('--> statement-breakpoint')) db.exec(statement);
}

describe('upgrading a database that already has data', () => {
  it('keeps the devices of release 0.3 when characters arrive (migration 0003)', () => {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    const before = migrations.findIndex((file) => file.startsWith('0003_'));
    expect(before).toBe(3);
    for (const file of migrations.slice(0, before)) apply(db, file);

    db.prepare(
      `insert into devices (id, short_id, name, device_class, status, cookie_hash, last_seen_at, created_at, updated_at)
       values ('d1', 'K7P2', 'iPad', 'PLAYER', 'ASSIGNED', 'hash-1', 1000, 1000, 1000),
              ('d2', 'M4QX', 'iPhone', null, 'WAITING', 'hash-2', null, 2000, 2000)`,
    ).run();

    for (const file of migrations.slice(before, holdsMoved)) apply(db, file);

    expect(
      db.prepare('select id, short_id, status, character_id from devices order by id').all(),
    ).toEqual([
      { id: 'd1', short_id: 'K7P2', status: 'ASSIGNED', character_id: null },
      { id: 'd2', short_id: 'M4QX', status: 'WAITING', character_id: null },
    ]);
    // Foreign keys are still intact after the table was rebuilt.
    expect(db.prepare('pragma foreign_key_check').all()).toEqual([]);
    db.close();
  });

  it('keeps the devices of release 0.4 and gives them no label (migration 0005)', () => {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    const at = migrations.findIndex((file) => file.startsWith('0005_'));
    expect(at).toBeGreaterThan(0);
    for (const file of migrations.slice(0, at)) apply(db, file);
    db.prepare(
      `insert into devices (id, short_id, name, device_class, status, cookie_hash, created_at, updated_at)
       values ('d1', 'K7P2', 'iPad', 'DISPLAY', 'ASSIGNED', 'hash-1', 1000, 1000)`,
    ).run();
    for (const file of migrations.slice(at)) apply(db, file);

    expect(db.prepare('select id, label from devices').all()).toEqual([{ id: 'd1', label: null }]);
    // The database itself refuses an empty or over-long label.
    const set = (label: string) => () =>
      db.prepare('update devices set label = ? where id = ?').run(label, 'd1');
    expect(set('Living room TV')).not.toThrow();
    expect(set('')).toThrow(/CHECK/);
    expect(set('x'.repeat(41))).toThrow(/CHECK/);
    db.close();
  });
  it('keeps the document handouts and their grants, and gives the handouts no picture (migration 0007)', () => {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    const at = migrations.findIndex((file) => file.startsWith('0007_'));
    expect(at).toBeGreaterThan(0);
    for (const file of migrations.slice(0, at)) apply(db, file);
    db.prepare(
      `insert into handouts (id, title, content_type, status, document_json, created_at, updated_at)
       values ('h1', 'The ferryman', 'DOCUMENT', 'DRAFT', '{"heading":"Oswin"}', 1000, 1000)`,
    ).run();
    db.prepare(
      `insert into characters (id, name, created_at, updated_at) values ('c1', 'Mira', 1000, 1000)`,
    ).run();
    db.prepare(`insert into handout_grants (handout_id, character_id) values ('h1', 'c1')`).run();

    // The real migrator runs a migration inside one transaction, where `PRAGMA foreign_keys=OFF` does nothing:
    // rebuilding the handouts table must not delete its grants (they cascade from it). Up to release 0.5 only:
    // release 0.6 drops the installation's handouts (ADR-030).
    const release06 = migrations.findIndex((file) => file.startsWith('0009_'));
    for (const file of migrations.slice(at, release06)) {
      db.transaction(() => {
        const sql = readFileSync(join(folder, file), 'utf8');
        for (const statement of sql.split('--> statement-breakpoint')) db.exec(statement);
      })();
    }

    expect(db.prepare('select id, title, asset_id from handouts').all()).toEqual([
      { id: 'h1', title: 'The ferryman', asset_id: null },
    ]);
    expect(db.prepare('select handout_id, character_id from handout_grants').all()).toEqual([
      { handout_id: 'h1', character_id: 'c1' },
    ]);
    // The database itself refuses a picture that does not exist.
    const insert = () =>
      db
        .prepare(
          `insert into handouts (id, title, content_type, status, asset_id, created_at, updated_at)
           values ('h2', 'Garrison', 'IMAGE', 'DRAFT', 'no-such-asset', 1, 1)`,
        )
        .run();
    expect(insert).toThrow(/FOREIGN KEY/);
    expect(db.prepare('pragma foreign_key_check').all()).toEqual([]);
    db.close();
  });

  it('keeps the devices of release 0.5 and drops the installation-level content (ADR-030, migration 0009)', () => {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    const at = migrations.findIndex((file) => file.startsWith('0009_'));
    expect(at, 'the release 0.6 installation migration').toBeGreaterThan(0);
    for (const file of migrations.slice(0, at)) apply(db, file);

    // A release 0.5 installation with a bit of everything, and a phone holding a character.
    db.exec(`
      insert into assets (id, file_name, mime_type, type, size_bytes, storage_key, checksum, created_at, updated_at)
        values ('a1', 'keep.png', 'image/png', 'IMAGE', 10, 'k1', 'c1', 1, 1);
      insert into dungeons (id, name, position, created_at, updated_at) values ('dg1', 'Keep', 0, 1, 1);
      insert into maps (id, dungeon_id, position, name, source, background_asset_id, width, height,
                        grid_enabled, grid_cell_size, grid_offset_x, grid_offset_y, created_at, updated_at)
        values ('m1', 'dg1', 0, 'Hall', 'IMAGE', 'a1', 100, 100, 1, 50, 0, 0, 1, 1);
      insert into map_areas (id, map_id, name, column, row, width, height, hidden, created_at, updated_at)
        values ('ar1', 'm1', 'Vault', 0, 0, 1, 1, 1, 1, 1);
      insert into table_state (id, active_map_id, updated_at) values (1, 'm1', 1);
      insert into characters (id, name, created_at, updated_at) values ('c1', 'Mira', 1, 1);
      insert into token_definitions (id, name, glyph, color, character_id, created_at, updated_at)
        values ('t1', 'Mira', 'M', '#aabbcc', 'c1', 1, 1);
      insert into token_instances (id, definition_id, map_id, number, column, row, hidden, created_at, updated_at)
        values ('ti1', 't1', 'm1', 1, 0, 0, 0, 1, 1);
      insert into handouts (id, title, content_type, status, document_json, created_at, updated_at)
        values ('h1', 'Letter', 'DOCUMENT', 'PUBLISHED', '{}', 1, 1);
      insert into handout_grants (handout_id, character_id) values ('h1', 'c1');
      insert into screen_handouts (target, handout_id) values ('interactive', 'h1');
      insert into devices (id, short_id, name, device_class, status, cookie_hash, character_id, label, created_at, updated_at)
        values ('d1', 'K7P2', 'iPhone', 'PLAYER', 'ASSIGNED', 'hash-1', 'c1', 'Anna', 1000, 1000),
               ('d2', 'M4QX', 'TV', 'DISPLAY', 'ASSIGNED', 'hash-2', null, null, 2000, 2000);
    `);

    // As the real migrator does: each migration in one transaction, where `PRAGMA foreign_keys=OFF` does nothing.
    for (const file of migrations.slice(at, holdsMoved)) {
      db.transaction(() => {
        const sql = readFileSync(join(folder, file), 'utf8');
        for (const statement of sql.split('--> statement-breakpoint')) db.exec(statement);
      })();
    }

    // The devices survive with their class and label; the hold named a character that is gone.
    expect(
      db
        .prepare('select id, short_id, device_class, label, character_id from devices order by id')
        .all(),
    ).toEqual([
      { id: 'd1', short_id: 'K7P2', device_class: 'PLAYER', label: 'Anna', character_id: null },
      { id: 'd2', short_id: 'M4QX', device_class: 'DISPLAY', label: null, character_id: null },
    ]);
    // Every content table, and the unused `campaigns`, left the installation; the library replaced them.
    const tables = (
      db
        .prepare(
          "select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name",
        )
        .all() as Array<{ name: string }>
    ).map((row) => row.name);
    expect(tables).toEqual(['campaign_library', 'devices']);
    expect(db.prepare('select count(*) as n from campaign_library').get()).toEqual({ n: 0 });
    expect(db.prepare('pragma foreign_key_check').all()).toEqual([]);
    db.close();
  });

  it('forgets which phone held which character: the campaigns keep that now (ADR-030, migration 0011)', () => {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    expect(holdsMoved, 'the studio ticket 05 installation migration').toBeGreaterThan(0);
    for (const file of migrations.slice(0, holdsMoved)) apply(db, file);
    db.exec(`
      insert into devices (id, short_id, name, device_class, status, cookie_hash, character_id, label, created_at, updated_at)
        values ('d1', 'K7P2', 'iPhone', 'PLAYER', 'ASSIGNED', 'hash-1', 'c1', 'Anna', 1000, 1000),
               ('d2', 'M4QX', 'TV', 'DISPLAY', 'ASSIGNED', 'hash-2', null, null, 2000, 2000);
    `);

    db.transaction(() => {
      const sql = readFileSync(join(folder, migrations[holdsMoved]!), 'utf8');
      for (const statement of sql.split('--> statement-breakpoint')) db.exec(statement);
    })();

    const columns = (db.prepare('pragma table_info(devices)').all() as Array<{ name: string }>).map(
      (column) => column.name,
    );
    expect(columns).not.toContain('character_id');
    expect(
      db.prepare('select id, short_id, device_class, label from devices order by id').all(),
    ).toEqual([
      { id: 'd1', short_id: 'K7P2', device_class: 'PLAYER', label: 'Anna' },
      { id: 'd2', short_id: 'M4QX', device_class: 'DISPLAY', label: null },
    ]);
    // The unique keys of the rebuilt table are still there.
    expect(() =>
      db
        .prepare(
          "insert into devices (id, short_id, name, status, cookie_hash, created_at, updated_at) values ('d3', 'K7P2', 'x', 'WAITING', 'hash-3', 1, 1)",
        )
        .run(),
    ).toThrow(/UNIQUE/);
    expect(db.prepare('pragma foreign_key_check').all()).toEqual([]);
    db.close();
  });
});
