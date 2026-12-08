import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assignDevice, createDevice, revokeDevice, type Device } from '@innboard/domain';
import { openDatabase, runMigrations, type DatabaseHandle } from '../src/client.js';
import { SqliteDeviceRepository } from '../src/device-repository.js';

const t0 = new Date('2026-11-23T15:00:00.000Z');
let dir: string;
let handle: DatabaseHandle;
let repository: SqliteDeviceRepository;

const make = (n: number, shortId: string, at = t0): Device =>
  createDevice({ id: `d-${n}`, shortId, name: 'iPad · Safari', cookieHash: `hash-${n}` }, at);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'innboard-devices-'));
  handle = openDatabase(join(dir, 'innboard.sqlite'));
  runMigrations(handle);
  repository = new SqliteDeviceRepository(handle.db);
});
afterEach(() => {
  handle.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('SqliteDeviceRepository', () => {
  it('round-trips a device, with millisecond timestamps as ISO strings', async () => {
    const device = make(1, 'K7P2', new Date('2026-11-23T15:00:00.123Z'));
    await repository.insert(device);
    expect(await repository.findById('d-1')).toEqual(device);
    expect(await repository.findByCookieHash('hash-1')).toEqual(device);
    expect(await repository.findByShortId('K7P2')).toEqual(device);
  });

  it('finds nothing for unknown keys', async () => {
    expect(await repository.findById('x')).toBeNull();
    expect(await repository.findByCookieHash('x')).toBeNull();
    expect(await repository.findByShortId('ZZZZ')).toBeNull();
  });

  it('persists an assignment and a revocation', async () => {
    const waiting = make(1, 'K7P2');
    await repository.insert(waiting);
    await repository.update(assignDevice(waiting, 'DISPLAY', t0));
    expect(await repository.findById('d-1')).toMatchObject({
      status: 'ASSIGNED',
      deviceClass: 'DISPLAY',
    });
    await repository.update(
      revokeDevice((await repository.findById('d-1'))!, new Date('2026-11-23T16:00:00.000Z')),
    );
    expect(await repository.findById('d-1')).toMatchObject({
      status: 'REVOKED',
      deviceClass: null,
      revokedAt: '2026-11-23T16:00:00.000Z',
    });
  });

  it('lists waiting devices first, then by when they joined, and leaves revoked ones out', async () => {
    const early = make(1, 'AAA2', new Date('2026-11-23T15:00:00.000Z'));
    const late = make(2, 'BBB2', new Date('2026-11-23T15:10:00.000Z'));
    const gone = make(3, 'CCC2', new Date('2026-11-23T15:20:00.000Z'));
    for (const device of [early, late, gone]) await repository.insert(device);
    await repository.update(assignDevice(early, 'PLAYER', t0));
    await repository.update(revokeDevice(gone, t0));
    expect((await repository.list()).map((d) => d.id)).toEqual(['d-2', 'd-1']);
  });

  it('counts by status', async () => {
    await repository.insert(make(1, 'AAA2'));
    await repository.insert(make(2, 'BBB2'));
    await repository.update(assignDevice(make(2, 'BBB2'), 'DISPLAY', t0));
    expect(await repository.count('WAITING')).toBe(1);
    expect(await repository.count('ASSIGNED')).toBe(1);
    expect(await repository.count('REVOKED')).toBe(0);
  });

  it('keeps assignments across a reopen of the database file', async () => {
    await repository.insert(make(1, 'K7P2'));
    await repository.update(assignDevice(make(1, 'K7P2'), 'INTERACTIVE', t0));
    handle.close();
    handle = openDatabase(join(dir, 'innboard.sqlite'));
    runMigrations(handle);
    expect(await new SqliteDeviceRepository(handle.db).findByCookieHash('hash-1')).toMatchObject({
      status: 'ASSIGNED',
      deviceClass: 'INTERACTIVE',
    });
  });
});

describe('devices table constraints', () => {
  const insert = (status: string, deviceClass: string | null, id = crypto.randomUUID()) =>
    handle.sqlite
      .prepare(
        "insert into devices (id, short_id, name, device_class, status, cookie_hash, created_at, updated_at) values (?, ?, 'n', ?, ?, ?, 0, 0)",
      )
      .run(id, id.slice(0, 4), deviceClass, status, id);

  it('lets valid rows in', () => {
    expect(() => insert('WAITING', null)).not.toThrow();
    expect(() => insert('ASSIGNED', 'DISPLAY')).not.toThrow();
    expect(() => insert('REVOKED', null)).not.toThrow();
  });

  it('refuses a device that is GM, or any class that is not a browser class', () => {
    for (const value of ['GM', 'ADMIN', 'display'])
      expect(() => insert('ASSIGNED', value), value).toThrow(/CHECK/);
  });

  it('refuses a waiting device with a class and an assigned one without', () => {
    expect(() => insert('WAITING', 'DISPLAY')).toThrow(/CHECK/);
    expect(() => insert('ASSIGNED', null)).toThrow(/CHECK/);
  });

  it('refuses an unknown status', () => {
    expect(() => insert('ONLINE', null)).toThrow(/CHECK/);
  });

  it('refuses a duplicate short id or cookie hash', async () => {
    await repository.insert(make(1, 'K7P2'));
    await expect(repository.insert({ ...make(2, 'K7P2') })).rejects.toThrow(/UNIQUE/);
    await expect(repository.insert({ ...make(3, 'ZZZ2'), cookieHash: 'hash-1' })).rejects.toThrow(
      /UNIQUE/,
    );
  });

  it('has no link to campaigns (devices belong to the installation, ADR-023)', () => {
    const columns = handle.sqlite
      .prepare("select name from pragma_table_info('devices')")
      .all() as Array<{ name: string }>;
    expect(columns.map((c) => c.name)).not.toContain('campaign_id');
    // No foreign key at all: the character a phone holds lives in the open campaign's own database (ADR-030).
    const links = handle.sqlite
      .prepare('select "table" as target from pragma_foreign_key_list(\'devices\')')
      .all() as Array<{ target: string }>;
    expect(links).toEqual([]);
  });
});
