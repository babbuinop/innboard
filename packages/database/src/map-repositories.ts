import { asc, count, eq, or, sql } from 'drizzle-orm';
import type {
  AssetRepository,
  DungeonRepository,
  MapAreaRepository,
  MapRepository,
  TableStateRepository,
  UnitOfWork,
} from '@innboard/application';
import {
  cleanDrawnSettings,
  type Asset,
  type Dungeon,
  type DrawnSettings,
  type GameMap,
  type MapArea,
} from '@innboard/domain';
import type Database from 'better-sqlite3';
import type { AppDatabase } from './client.js';
import {
  assets,
  characters,
  dungeons,
  handouts,
  mapAreas,
  maps,
  tableState,
} from './campaign-schema.js';

const iso = (ms: number): string => new Date(ms).toISOString();
const ms = (value: string): number => Date.parse(value);

// ---- assets ---------------------------------------------------------------------------------------

const assetFromRow = (row: typeof assets.$inferSelect): Asset => ({
  id: row.id,
  fileName: row.fileName,
  // From the file's own extension, which we chose: a database from elsewhere may claim `text/html` (threat C4).
  mimeType: row.storageKey.endsWith('.png') ? 'image/png' : 'image/jpeg',
  type: row.type,
  sizeBytes: row.sizeBytes,
  storageKey: row.storageKey,
  checksum: row.checksum,
  width: row.width,
  height: row.height,
  createdAt: iso(row.createdAt),
  updatedAt: iso(row.updatedAt),
});

export class SqliteAssetRepository implements AssetRepository {
  constructor(private readonly db: AppDatabase) {}

  async insert(asset: Asset): Promise<void> {
    this.db
      .insert(assets)
      .values({ ...asset, createdAt: ms(asset.createdAt), updatedAt: ms(asset.updatedAt) })
      .run();
  }
  async findById(id: string): Promise<Asset | null> {
    const row = this.db.select().from(assets).where(eq(assets.id, id)).get();
    return row ? assetFromRow(row) : null;
  }
  async findByChecksum(checksum: string): Promise<Asset | null> {
    const row = this.db.select().from(assets).where(eq(assets.checksum, checksum)).get();
    return row ? assetFromRow(row) : null;
  }
  async list(): Promise<Asset[]> {
    return this.db.select().from(assets).all().map(assetFromRow);
  }
  async delete(id: string): Promise<void> {
    this.db.delete(assets).where(eq(assets.id, id)).run();
  }
  async isReferenced(id: string): Promise<boolean> {
    const byMaps = this.db
      .select({ total: count() })
      .from(maps)
      .where(or(eq(maps.backgroundAssetId, id), eq(maps.playerAssetId, id)))
      .get();
    if ((byMaps?.total ?? 0) > 0) return true;
    const byHandouts = this.db
      .select({ total: count() })
      .from(handouts)
      .where(eq(handouts.assetId, id))
      .get();
    if ((byHandouts?.total ?? 0) > 0) return true;
    const byCharacters = this.db
      .select({ total: count() })
      .from(characters)
      .where(eq(characters.avatarAssetId, id))
      .get();
    return (byCharacters?.total ?? 0) > 0;
  }
}

// ---- dungeons -------------------------------------------------------------------------------------

const dungeonFromRow = (row: typeof dungeons.$inferSelect): Dungeon => ({
  id: row.id,
  name: row.name,
  position: row.position,
  createdAt: iso(row.createdAt),
  updatedAt: iso(row.updatedAt),
});

const dungeonToRow = (dungeon: Dungeon): typeof dungeons.$inferInsert => ({
  ...dungeon,
  createdAt: ms(dungeon.createdAt),
  updatedAt: ms(dungeon.updatedAt),
});

export class SqliteDungeonRepository implements DungeonRepository {
  constructor(private readonly db: AppDatabase) {}

  async list(): Promise<Dungeon[]> {
    return this.db
      .select()
      .from(dungeons)
      .orderBy(asc(dungeons.position), asc(dungeons.createdAt))
      .all()
      .map(dungeonFromRow);
  }
  async findById(id: string): Promise<Dungeon | null> {
    const row = this.db.select().from(dungeons).where(eq(dungeons.id, id)).get();
    return row ? dungeonFromRow(row) : null;
  }
  async insert(dungeon: Dungeon): Promise<void> {
    this.db.insert(dungeons).values(dungeonToRow(dungeon)).run();
  }
  async update(dungeon: Dungeon): Promise<void> {
    this.db.update(dungeons).set(dungeonToRow(dungeon)).where(eq(dungeons.id, dungeon.id)).run();
  }
  async delete(id: string): Promise<void> {
    this.db.delete(dungeons).where(eq(dungeons.id, id)).run();
  }
}

// ---- maps -----------------------------------------------------------------------------------------

/** A drawn map's settings are one JSON document in the row; a document that does not parse is treated as the empty settings. */
const drawnFromRow = (row: typeof maps.$inferSelect): DrawnSettings | null => {
  if (row.source !== 'DRAWING') return null;
  try {
    return cleanDrawnSettings(
      row.drawnSettings === null ? undefined : (JSON.parse(row.drawnSettings) as DrawnSettings),
    );
  } catch {
    return cleanDrawnSettings(undefined);
  }
};

const mapFromRow = (row: typeof maps.$inferSelect): GameMap => ({
  id: row.id,
  dungeonId: row.dungeonId,
  position: row.position,
  name: row.name,
  caption: row.caption,
  source: row.source,
  backgroundAssetId: row.backgroundAssetId,
  playerAssetId: row.playerAssetId,
  drawingRef: row.drawingRef,
  drawn: drawnFromRow(row),
  width: row.width,
  height: row.height,
  grid: {
    enabled: row.gridEnabled,
    cellSize: row.gridCellSize,
    offsetX: row.gridOffsetX,
    offsetY: row.gridOffsetY,
  },
  createdAt: iso(row.createdAt),
  updatedAt: iso(row.updatedAt),
});

const mapToRow = (map: GameMap): typeof maps.$inferInsert => ({
  id: map.id,
  dungeonId: map.dungeonId,
  position: map.position,
  name: map.name,
  caption: map.caption,
  source: map.source,
  backgroundAssetId: map.backgroundAssetId,
  playerAssetId: map.playerAssetId,
  drawingRef: map.drawingRef,
  drawnSettings: map.drawn === null ? null : JSON.stringify(map.drawn),
  width: map.width,
  height: map.height,
  gridEnabled: map.grid.enabled,
  gridCellSize: map.grid.cellSize,
  gridOffsetX: map.grid.offsetX,
  gridOffsetY: map.grid.offsetY,
  createdAt: ms(map.createdAt),
  updatedAt: ms(map.updatedAt),
});

export class SqliteMapRepository implements MapRepository {
  constructor(private readonly db: AppDatabase) {}

  async list(): Promise<GameMap[]> {
    return this.db
      .select()
      .from(maps)
      .orderBy(asc(maps.position), asc(maps.createdAt))
      .all()
      .map(mapFromRow);
  }
  async findById(id: string): Promise<GameMap | null> {
    const row = this.db.select().from(maps).where(eq(maps.id, id)).get();
    return row ? mapFromRow(row) : null;
  }
  async insert(map: GameMap): Promise<void> {
    this.db.insert(maps).values(mapToRow(map)).run();
  }
  async update(map: GameMap): Promise<void> {
    this.db.update(maps).set(mapToRow(map)).where(eq(maps.id, map.id)).run();
  }
  async delete(id: string): Promise<void> {
    this.db.delete(maps).where(eq(maps.id, id)).run();
  }
  async count(): Promise<number> {
    return this.db.select({ total: count() }).from(maps).get()?.total ?? 0;
  }
  async countInDungeon(dungeonId: string): Promise<number> {
    return (
      this.db.select({ total: count() }).from(maps).where(eq(maps.dungeonId, dungeonId)).get()
        ?.total ?? 0
    );
  }
  async maxPosition(dungeonId: string): Promise<number> {
    const row = this.db
      .select({ highest: sql<number | null>`max(${maps.position})` })
      .from(maps)
      .where(eq(maps.dungeonId, dungeonId))
      .get();
    return row?.highest ?? -1;
  }
}

// ---- areas ----------------------------------------------------------------------------------------

const areaFromRow = (row: typeof mapAreas.$inferSelect): MapArea => ({
  id: row.id,
  mapId: row.mapId,
  name: row.name,
  column: row.column,
  row: row.row,
  width: row.width,
  height: row.height,
  hidden: row.hidden,
  createdAt: iso(row.createdAt),
  updatedAt: iso(row.updatedAt),
});

const areaToRow = (area: MapArea): typeof mapAreas.$inferInsert => ({
  ...area,
  createdAt: ms(area.createdAt),
  updatedAt: ms(area.updatedAt),
});

export class SqliteMapAreaRepository implements MapAreaRepository {
  constructor(private readonly db: AppDatabase) {}

  async list(): Promise<MapArea[]> {
    return this.db
      .select()
      .from(mapAreas)
      .orderBy(asc(mapAreas.createdAt), asc(mapAreas.id))
      .all()
      .map(areaFromRow);
  }
  async listForMap(mapId: string): Promise<MapArea[]> {
    return this.db
      .select()
      .from(mapAreas)
      .where(eq(mapAreas.mapId, mapId))
      .orderBy(asc(mapAreas.createdAt), asc(mapAreas.id))
      .all()
      .map(areaFromRow);
  }
  async findById(id: string): Promise<MapArea | null> {
    const row = this.db.select().from(mapAreas).where(eq(mapAreas.id, id)).get();
    return row ? areaFromRow(row) : null;
  }
  async insert(area: MapArea): Promise<void> {
    this.db.insert(mapAreas).values(areaToRow(area)).run();
  }
  async update(area: MapArea): Promise<void> {
    this.db.update(mapAreas).set(areaToRow(area)).where(eq(mapAreas.id, area.id)).run();
  }
  async delete(id: string): Promise<void> {
    this.db.delete(mapAreas).where(eq(mapAreas.id, id)).run();
  }
}

// ---- the table ------------------------------------------------------------------------------------

export class SqliteTableStateRepository implements TableStateRepository {
  constructor(private readonly db: AppDatabase) {}

  async activeMapId(): Promise<string | null> {
    return this.db.select().from(tableState).where(eq(tableState.id, 1)).get()?.activeMapId ?? null;
  }
  async setActiveMapId(id: string | null, now: Date): Promise<void> {
    this.db
      .insert(tableState)
      .values({ id: 1, activeMapId: id, updatedAt: now.getTime() })
      .onConflictDoUpdate({
        target: tableState.id,
        set: { activeMapId: id, updatedAt: now.getTime() },
      })
      .run();
  }
}

// ---- transactions ---------------------------------------------------------------------------------

/**
 * One SQLite transaction around some repository calls. The calls complete without waiting on anything
 * outside the database, so nothing else can run in between; if the work does wait on something, a second
 * `run` is refused instead of silently joining a transaction it does not belong to.
 */
export class SqliteUnitOfWork implements UnitOfWork {
  private running = false;

  constructor(private readonly sqlite: Database.Database) {}

  async run<T>(work: () => Promise<T>): Promise<T> {
    if (this.running)
      throw new Error('A unit of work is already running: they cannot be nested or overlap.');
    this.running = true;
    this.sqlite.exec('BEGIN IMMEDIATE');
    try {
      const result = await work();
      this.sqlite.exec('COMMIT');
      return result;
    } catch (error) {
      this.sqlite.exec('ROLLBACK');
      throw error;
    } finally {
      this.running = false;
    }
  }
}
