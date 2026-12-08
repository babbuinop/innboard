import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createArea,
  createDrawnMap,
  createDungeon,
  createImageMap,
  type Asset,
  type GameMap,
} from '@innboard/domain';
import { openDatabase, runCampaignMigrations, type DatabaseHandle } from '../src/client.js';
import {
  SqliteAssetRepository,
  SqliteDungeonRepository,
  SqliteMapAreaRepository,
  SqliteMapRepository,
  SqliteTableStateRepository,
  SqliteUnitOfWork,
} from '../src/map-repositories.js';

const now = new Date('2026-11-23T15:00:00.123Z');
let dir: string;
let handle: DatabaseHandle;

const asset = (n: number, over: Partial<Asset> = {}): Asset => ({
  id: `asset-${n}`,
  fileName: 'map',
  mimeType: 'image/png',
  type: 'IMAGE',
  sizeBytes: 1000,
  storageKey: `images/asset-${n}.png`,
  checksum: `sum-${n}`.padEnd(64, '0'),
  width: 1400,
  height: 1050,
  createdAt: now.toISOString(),
  updatedAt: now.toISOString(),
  ...over,
});

function repos() {
  return {
    assets: new SqliteAssetRepository(handle.db),
    dungeons: new SqliteDungeonRepository(handle.db),
    maps: new SqliteMapRepository(handle.db),
    areas: new SqliteMapAreaRepository(handle.db),
    table: new SqliteTableStateRepository(handle.db),
    uow: new SqliteUnitOfWork(handle.sqlite),
  };
}

async function aMap(
  r: ReturnType<typeof repos>,
  n = 1,
  over: Partial<GameMap> = {},
): Promise<GameMap> {
  if (!(await r.dungeons.findById('d-1')))
    await r.dungeons.insert(createDungeon({ id: 'd-1', name: 'Keep', position: 0 }, now));
  if (!(await r.assets.findById(`asset-${n}`))) await r.assets.insert(asset(n));
  const map = {
    ...createImageMap(
      {
        id: `m-${n}`,
        dungeonId: 'd-1',
        position: n,
        name: `Map ${n}`,
        caption: 'cap',
        assetId: `asset-${n}`,
        width: 1400,
        height: 1050,
      },
      now,
    ),
    ...over,
  };
  await r.maps.insert(map);
  return map;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'innboard-maps-'));
  handle = openDatabase(join(dir, 'innboard.sqlite'));
  runCampaignMigrations(handle);
});
afterEach(() => {
  handle.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('round trips', () => {
  it('stores an asset, a dungeon and a map and reads them back unchanged, with ISO timestamps', async () => {
    const r = repos();
    const map = await aMap(r);
    expect(await r.assets.findById('asset-1')).toEqual(asset(1));
    expect(await r.dungeons.findById('d-1')).toMatchObject({
      name: 'Keep',
      createdAt: '2026-11-23T15:00:00.123Z',
    });
    expect(await r.maps.findById('m-1')).toEqual(map);
    expect(map.grid).toEqual({ enabled: true, cellSize: 70, offsetX: 0, offsetY: 0 });
  });

  it('stores a drawn map with its settings and reads it back unchanged', async () => {
    const r = repos();
    await r.dungeons.insert(createDungeon({ id: 'd-1', name: 'Keep', position: 0 }, now));
    const drawn = createDrawnMap(
      {
        id: 'm-d',
        dungeonId: 'd-1',
        position: 0,
        name: 'Tower',
        caption: 'Ground floor',
        drawingRef: 'fictional/rooms',
        width: 1660,
        height: 880,
        cellSize: 40,
        settings: {
          revealed: { hall: true, vault: false },
          overlays: { barricade: true },
          options: { grid: true, coords: false, lights: true },
        },
      },
      now,
    );
    await r.maps.insert(drawn);
    expect(await r.maps.findById('m-d')).toEqual(drawn);
    // An image map comes back with no settings at all.
    const image = await aMap(r, 1);
    expect((await r.maps.findById('m-1'))?.drawn).toBeNull();
    expect(image.drawn).toBeNull();
  });

  it('keeps maps and dungeons in their order', async () => {
    const r = repos();
    await aMap(r, 2);
    await aMap(r, 1);
    expect((await r.maps.list()).map((m) => m.id)).toEqual(['m-1', 'm-2']);
    await r.dungeons.insert(createDungeon({ id: 'd-0', name: 'First', position: -1 }, now));
    expect((await r.dungeons.list()).map((d) => d.id)).toEqual(['d-0', 'd-1']);
  });

  it('counts, and finds the highest position of a dungeon', async () => {
    const r = repos();
    expect(await r.maps.count()).toBe(0);
    await r.dungeons.insert(createDungeon({ id: 'd-1', name: 'Keep', position: 0 }, now));
    expect(await r.maps.maxPosition('d-1')).toBe(-1);
    await aMap(r, 1);
    await aMap(r, 5);
    expect(await r.maps.maxPosition('d-1')).toBe(5);
    expect(await r.maps.count()).toBe(2);
    expect(await r.maps.countInDungeon('d-1')).toBe(2);
    expect(await r.maps.countInDungeon('other')).toBe(0);
  });

  it('stores areas, including the SQL keywords column and row, and lists them per map', async () => {
    const r = repos();
    const map = await aMap(r);
    const area = createArea(
      { id: 'a-1', mapId: map.id, name: 'Vault', column: 3, row: 5, width: 4, height: 3 },
      map,
      now,
    );
    await r.areas.insert(area);
    expect(await r.areas.findById('a-1')).toEqual(area);
    await r.areas.update({ ...area, hidden: false });
    expect((await r.areas.listForMap('m-1'))[0]?.hidden).toBe(false);
    expect(await r.areas.listForMap('other')).toEqual([]);
    await r.areas.delete('a-1');
    expect(await r.areas.list()).toEqual([]);
  });

  it('remembers which map the table shows, and none', async () => {
    const r = repos();
    await aMap(r);
    expect(await r.table.activeMapId()).toBeNull();
    await r.table.setActiveMapId('m-1', now);
    expect(await r.table.activeMapId()).toBe('m-1');
    await r.table.setActiveMapId('m-1', now); // setting it again is fine
    await r.table.setActiveMapId(null, now);
    expect(await r.table.activeMapId()).toBeNull();
    expect(handle.sqlite.prepare('select count(*) as n from table_state').get()).toEqual({ n: 1 });
  });

  it('survives a reopen of the database file', async () => {
    const r = repos();
    await aMap(r);
    await r.table.setActiveMapId('m-1', now);
    handle.close();
    handle = openDatabase(join(dir, 'innboard.sqlite'));
    runCampaignMigrations(handle);
    const again = repos();
    expect((await again.maps.findById('m-1'))?.name).toBe('Map 1');
    expect(await again.table.activeMapId()).toBe('m-1');
  });
});

describe('assets', () => {
  it('finds an asset by checksum, and refuses two assets with the same one', async () => {
    const r = repos();
    await r.assets.insert(asset(1));
    expect((await r.assets.findByChecksum(asset(1).checksum))?.id).toBe('asset-1');
    await expect(r.assets.insert(asset(2, { checksum: asset(1).checksum }))).rejects.toThrow(
      /UNIQUE/,
    );
    await expect(r.assets.insert(asset(3, { storageKey: asset(1).storageKey }))).rejects.toThrow(
      /UNIQUE/,
    );
  });

  it('knows whether a map still uses an asset, as its original or its player version', async () => {
    const r = repos();
    const map = await aMap(r);
    await r.assets.insert(asset(9));
    expect(await r.assets.isReferenced('asset-1')).toBe(true);
    expect(await r.assets.isReferenced('asset-9')).toBe(false);
    await r.maps.update({ ...map, playerAssetId: 'asset-9' });
    expect(await r.assets.isReferenced('asset-9')).toBe(true);
  });

  it('will not delete an asset a map still uses (the database itself refuses)', async () => {
    const r = repos();
    await aMap(r);
    await expect(r.assets.delete('asset-1')).rejects.toThrow(/FOREIGN KEY/);
  });
});

describe('referential integrity', () => {
  it('will not delete a dungeon that still has maps', async () => {
    const r = repos();
    await aMap(r);
    await expect(r.dungeons.delete('d-1')).rejects.toThrow(/FOREIGN KEY/);
  });

  it('deleting a map deletes its areas, and empties the table if it was the active one', async () => {
    const r = repos();
    const map = await aMap(r);
    await r.areas.insert(
      createArea(
        { id: 'a-1', mapId: map.id, name: 'x', column: 0, row: 0, width: 1, height: 1 },
        map,
        now,
      ),
    );
    await r.table.setActiveMapId('m-1', now);
    await r.maps.delete('m-1');
    expect(await r.areas.list()).toEqual([]);
    expect(await r.table.activeMapId()).toBeNull();
  });

  it('refuses a map in a dungeon that does not exist, and an area on a map that does not exist', async () => {
    const r = repos();
    await r.assets.insert(asset(1));
    const orphan = createImageMap(
      {
        id: 'm-x',
        dungeonId: 'nope',
        position: 0,
        name: 'x',
        assetId: 'asset-1',
        width: 1400,
        height: 1050,
      },
      now,
    );
    await expect(r.maps.insert(orphan)).rejects.toThrow(/FOREIGN KEY/);
    const map = await aMap(r);
    const area = createArea(
      { id: 'a-1', mapId: map.id, name: 'x', column: 0, row: 0, width: 1, height: 1 },
      map,
      now,
    );
    await expect(r.areas.insert({ ...area, mapId: 'nope' })).rejects.toThrow(/FOREIGN KEY/);
  });
});

describe('constraints the database enforces on its own', () => {
  const raw = (sql: string, ...values: unknown[]) => handle.sqlite.prepare(sql).run(...values);

  it('a map needs a name of 1 to 80 characters, a positive size and a sensible grid', async () => {
    const r = repos();
    await aMap(r);
    const insert = (over: Record<string, unknown>) => {
      const row = {
        id: crypto.randomUUID(),
        name: 'ok',
        width: 100,
        height: 100,
        cell: 8,
        ox: 0,
        oy: 0,
        ...over,
      };
      return raw(
        `insert into maps (id, dungeon_id, position, name, caption, source, background_asset_id, width, height, grid_enabled, grid_cell_size, grid_offset_x, grid_offset_y, created_at, updated_at)
         values (?, 'd-1', 0, ?, '', 'IMAGE', 'asset-1', ?, ?, 1, ?, ?, ?, 0, 0)`,
        row.id,
        row.name,
        row.width,
        row.height,
        row.cell,
        row.ox,
        row.oy,
      );
    };
    expect(() => insert({})).not.toThrow();
    expect(() => insert({ name: '' })).toThrow(/CHECK/);
    expect(() => insert({ name: 'x'.repeat(81) })).toThrow(/CHECK/);
    expect(() => insert({ width: 0 })).toThrow(/CHECK/);
    expect(() => insert({ cell: 7 })).toThrow(/CHECK/);
    expect(() => insert({ ox: -1 })).toThrow(/CHECK/);
  });

  it('an image map must have its original, and a drawn map must name its drawing', async () => {
    const r = repos();
    await aMap(r);
    const insert = (source: string, asset: string | null, drawing: string | null) =>
      raw(
        `insert into maps (id, dungeon_id, position, name, caption, source, background_asset_id, drawing_ref, width, height, grid_enabled, grid_cell_size, grid_offset_x, grid_offset_y, created_at, updated_at)
         values (?, 'd-1', 0, 'n', '', ?, ?, ?, 100, 100, 1, 10, 0, 0, 0, 0)`,
        crypto.randomUUID(),
        source,
        asset,
        drawing,
      );
    expect(() => insert('IMAGE', null, null)).toThrow(/CHECK/);
    expect(() => insert('DRAWING', null, null)).toThrow(/CHECK/);
    expect(() => insert('DRAWING', null, 'floor-1')).not.toThrow();
    expect(() => insert('PHOTO', 'asset-1', null)).toThrow(/CHECK/);
  });

  it('an area has a positive size, a position inside the plane and a name', async () => {
    const r = repos();
    await aMap(r);
    const insert = (over: Record<string, unknown>) => {
      const row = { name: 'a', column: 0, row: 0, width: 1, height: 1, ...over };
      return raw(
        `insert into map_areas (id, map_id, name, "column", "row", width, height, hidden, created_at, updated_at) values (?, 'm-1', ?, ?, ?, ?, ?, 1, 0, 0)`,
        crypto.randomUUID(),
        row.name,
        row.column,
        row.row,
        row.width,
        row.height,
      );
    };
    expect(() => insert({})).not.toThrow();
    expect(() => insert({ width: 0 })).toThrow(/CHECK/);
    expect(() => insert({ column: -1 })).toThrow(/CHECK/);
    expect(() => insert({ name: '' })).toThrow(/CHECK/);
  });

  it('there is only ever one table-state row', () => {
    raw('insert into table_state (id, updated_at) values (1, 0)');
    expect(() => raw('insert into table_state (id, updated_at) values (2, 0)')).toThrow(/CHECK/);
  });
});

describe('the unit of work', () => {
  const firstMap = (id = 'm-1', dungeonId = 'd-1') =>
    createImageMap(
      { id, dungeonId, position: 0, name: 'One', assetId: 'asset-1', width: 1400, height: 1050 },
      now,
    );

  it('commits everything when the work succeeds', async () => {
    const r = repos();
    await r.dungeons.insert(createDungeon({ id: 'd-1', name: 'Keep', position: 0 }, now));
    await r.assets.insert(asset(1));
    await r.uow.run(async () => {
      await r.maps.insert(firstMap());
      await r.table.setActiveMapId('m-1', now);
    });
    expect(await r.maps.count()).toBe(1);
    expect(await r.table.activeMapId()).toBe('m-1');
  });

  it('undoes everything when the work fails half way', async () => {
    const r = repos();
    await r.dungeons.insert(createDungeon({ id: 'd-1', name: 'Keep', position: 0 }, now));
    await r.assets.insert(asset(1));
    await expect(
      r.uow.run(async () => {
        await r.maps.insert(firstMap());
        await r.table.setActiveMapId('m-1', now);
        throw new Error('the second step failed');
      }),
    ).rejects.toThrow('the second step failed');
    expect(await r.maps.count()).toBe(0);
    expect(await r.table.activeMapId()).toBeNull();
  });

  it('undoes everything when the database itself refuses a step', async () => {
    const r = repos();
    await r.dungeons.insert(createDungeon({ id: 'd-1', name: 'Keep', position: 0 }, now));
    await r.assets.insert(asset(1));
    await expect(
      r.uow.run(async () => {
        await r.maps.insert(firstMap('m-1'));
        await r.maps.insert(firstMap('m-2', 'no-such-dungeon'));
      }),
    ).rejects.toThrow(/FOREIGN KEY/);
    expect(await r.maps.count()).toBe(0);
  });

  it('refuses to be nested or to overlap, instead of silently joining a transaction it does not own', async () => {
    const r = repos();
    await expect(r.uow.run(async () => r.uow.run(async () => 1))).rejects.toThrow(
      /already running/,
    );
    // and it recovers: a later, ordinary use works
    await expect(r.uow.run(async () => 'fine')).resolves.toBe('fine');
  });
});
