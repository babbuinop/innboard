import {
  checkImage,
  clampInstances,
  clipAreasToGrid,
  createArea,
  createDrawnMap,
  createDungeon,
  createImageMap,
  DomainError,
  gridDimensions,
  renameDungeon,
  updateArea,
  updateDrawnSettings,
  updateMap,
  type Asset,
  type AreaRect,
  type DrawnPatch,
  type DrawnSettings,
  type Dungeon,
  type GameMap,
  type MapArea,
  type MapPatch,
} from '@innboard/domain';
import type { AssetService } from './asset-service.js';
import type { CampaignScope, OpenCampaign } from './open-campaign.js';
import type { Clock, IdGenerator } from './ports.js';
import type { StateBus } from './state-bus.js';

export const MAX_AREAS_PER_MAP = 200;

export interface MapServiceDeps {
  /** The open campaign's dungeons, maps, areas, token placements, active map and unit of work. */
  campaign: OpenCampaign;
  assets: AssetService;
  ids: IdGenerator;
  clock: Clock;
  bus: StateBus;
}

/** Who is asking for an image: the GM may ask for either version, anyone else gets only what the table shows. */
export type ImageAudience = { gm: true; variant: 'original' | 'player' } | { gm: false };

/** Dungeons, their maps and areas, and which map the table shows (ADR-025). Every change commits once, after it is saved. */
export class MapService {
  constructor(private readonly deps: MapServiceDeps) {}

  private get campaign(): CampaignScope {
    return this.deps.campaign.current();
  }

  private get now(): Date {
    return this.deps.clock.now();
  }

  // ---- dungeons -------------------------------------------------------------------------------

  async createDungeon(name: unknown): Promise<Dungeon> {
    const existing = await this.campaign.dungeons.list();
    const position =
      existing.reduce((highest, dungeon) => Math.max(highest, dungeon.position), -1) + 1;
    const dungeon = createDungeon(
      { id: this.deps.ids.next(), name: String(name ?? ''), position },
      this.now,
    );
    await this.campaign.dungeons.insert(dungeon);
    this.deps.bus.commit();
    return dungeon;
  }

  async updateDungeon(id: string, patch: { name?: unknown; position?: unknown }): Promise<Dungeon> {
    const next = renameDungeon(await this.requireDungeon(id), patch, this.now);
    await this.campaign.dungeons.update(next);
    this.deps.bus.commit();
    return next;
  }

  async deleteDungeon(id: string): Promise<void> {
    await this.requireDungeon(id);
    if ((await this.campaign.maps.countInDungeon(id)) > 0) {
      throw new DomainError('CONFLICT', { details: [{ code: 'NOT_EMPTY' }] });
    }
    await this.campaign.dungeons.delete(id);
    this.deps.bus.commit();
  }

  // ---- maps -----------------------------------------------------------------------------------

  /** Creates a map from an uploaded image. The first map ever created becomes the one the table shows. */
  async createMapFromImage(input: {
    bytes: Uint8Array;
    name: unknown;
    dungeonId: string;
    caption?: unknown;
  }): Promise<GameMap> {
    const dungeon = await this.requireDungeon(input.dungeonId);
    const info = checkImage(input.bytes);
    // Check the name and the caption now, so a bad request never leaves a file behind.
    createImageMap(
      {
        id: 'check',
        dungeonId: dungeon.id,
        position: 0,
        name: input.name,
        caption: input.caption,
        assetId: 'check',
        width: info.width,
        height: info.height,
      },
      this.now,
    );

    const asset = await this.deps.assets.importImage(input.bytes, 'map');
    try {
      const map = await this.campaign.uow.run(async () => {
        const created = createImageMap(
          {
            id: this.deps.ids.next(),
            dungeonId: dungeon.id,
            position: (await this.campaign.maps.maxPosition(dungeon.id)) + 1,
            name: input.name,
            caption: input.caption,
            assetId: asset.id,
            width: asset.width ?? info.width,
            height: asset.height ?? info.height,
          },
          this.now,
        );
        const firstEver = (await this.campaign.maps.count()) === 0;
        await this.campaign.maps.insert(created);
        if (firstEver) await this.campaign.table.setActiveMapId(created.id, this.now);
        return created;
      });
      this.deps.bus.commit();
      return map;
    } catch (error) {
      await this.deps.assets.releaseIfUnused(asset.id);
      throw error;
    }
  }

  /**
   * Creates a drawn map from one of the open campaign's drawings (ADR-032). The pack must provide the drawing: the map's
   * size and the grid it starts from come from it. The first map ever created becomes the one the table shows.
   * Only fixtures reach this for now; the studio's control comes with its own ticket.
   */
  async createDrawnMap(input: {
    name: unknown;
    caption?: unknown;
    dungeonId: string;
    drawingRef: unknown;
    settings?: Partial<DrawnSettings>;
  }): Promise<GameMap> {
    const dungeon = await this.requireDungeon(input.dungeonId);
    const drawingRef = String(input.drawingRef ?? '').trim();
    const geometry = this.campaign.drawings.describe(drawingRef);
    const map = await this.campaign.uow.run(async () => {
      // One map per drawing: the studio offers only unused drawings, and the server holds the same line.
      if ((await this.campaign.maps.list()).some((existing) => existing.drawingRef === drawingRef))
        throw new DomainError('BUSINESS_RULE_VIOLATION', { details: [{ code: 'DRAWING_IN_USE' }] });
      const created = createDrawnMap(
        {
          id: this.deps.ids.next(),
          dungeonId: dungeon.id,
          position: (await this.campaign.maps.maxPosition(dungeon.id)) + 1,
          name: input.name,
          caption: input.caption,
          drawingRef: input.drawingRef,
          width: geometry.width,
          height: geometry.height,
          cellSize: geometry.squareSize,
          settings: input.settings,
        },
        this.now,
      );
      const firstEver = (await this.campaign.maps.count()) === 0;
      await this.campaign.maps.insert(created);
      if (firstEver) await this.campaign.table.setActiveMapId(created.id, this.now);
      return created;
    });
    this.deps.bus.commit();
    return map;
  }

  async updateMap(id: string, patch: MapPatch): Promise<GameMap> {
    const map = await this.requireMap(id);
    if (patch.dungeonId !== undefined) await this.requireDungeon(patch.dungeonId);
    const next = updateMap(map, patch, this.now);
    await this.campaign.uow.run(async () => {
      await this.campaign.maps.update(next);
      if (patch.grid) {
        await this.clipAreas(next);
        await this.clampTokens(next);
      }
    });
    this.deps.bus.commit();
    return next;
  }

  /**
   * Reveals or hides rooms, switches overlays and display options on a drawn map (ADR-032). One command, all or
   * nothing: an id the drawing does not have refuses the whole of it. Naming rooms or overlays needs the drawing, so a
   * pack that cannot describe it refuses with `DRAWING_UNAVAILABLE`; the display options need no drawing.
   */
  async updateDrawn(id: string, patch: DrawnPatch): Promise<GameMap> {
    const map = await this.requireMap(id);
    const needsDrawing = patch.revealed !== undefined || patch.overlays !== undefined;
    let ids = { rooms: [] as string[], overlays: [] as string[] };
    if (map.source === 'DRAWING' && map.drawingRef && needsDrawing) {
      const geometry = this.campaign.drawings.describe(map.drawingRef);
      ids = {
        rooms: geometry.rooms.map((room) => room.id),
        overlays: geometry.overlays.map((overlay) => overlay.id),
      };
    }
    const next = updateDrawnSettings(map, patch, ids, this.now);
    await this.campaign.maps.update(next);
    this.deps.bus.commit();
    return next;
  }

  /** Replaces the GM's original image. With a player version, the new image must be the same size. */
  async replaceImage(id: string, bytes: Uint8Array): Promise<GameMap> {
    const map = this.requireImageMap(await this.requireMap(id));
    const info = checkImage(bytes);
    if (map.playerAssetId && (info.width !== map.width || info.height !== map.height)) {
      throw new DomainError('BUSINESS_RULE_VIOLATION', {
        details: [{ code: 'REMOVE_PLAYER_VERSION_FIRST' }],
      });
    }
    // The old calibration must still make sense on the new picture: refuse before touching anything.
    const resized: GameMap = { ...map, width: info.width, height: info.height };
    updateMap(resized, { grid: map.grid }, this.now);

    const asset = await this.deps.assets.importImage(bytes, 'map');
    const previous = map.backgroundAssetId;
    try {
      const next = await this.campaign.uow.run(async () => {
        const changed: GameMap = {
          ...resized,
          backgroundAssetId: asset.id,
          updatedAt: this.now.toISOString(),
        };
        await this.campaign.maps.update(changed);
        await this.clipAreas(changed);
        await this.clampTokens(changed);
        return changed;
      });
      await this.deps.assets.releaseIfUnused(previous);
      this.deps.bus.commit();
      return next;
    } catch (error) {
      await this.deps.assets.releaseIfUnused(asset.id);
      throw error;
    }
  }

  async setPlayerImage(id: string, bytes: Uint8Array): Promise<GameMap> {
    const map = this.requireImageMap(await this.requireMap(id));
    const info = checkImage(bytes);
    if (info.width !== map.width || info.height !== map.height) {
      throw new DomainError('BUSINESS_RULE_VIOLATION', {
        details: [
          {
            code: 'PLAYER_SIZE_MISMATCH',
            params: {
              width: map.width,
              height: map.height,
              playerWidth: info.width,
              playerHeight: info.height,
            },
          },
        ],
      });
    }
    const asset = await this.deps.assets.importImage(bytes, 'player');
    const previous = map.playerAssetId;
    const next: GameMap = { ...map, playerAssetId: asset.id, updatedAt: this.now.toISOString() };
    try {
      await this.campaign.maps.update(next);
    } catch (error) {
      await this.deps.assets.releaseIfUnused(asset.id);
      throw error;
    }
    await this.deps.assets.releaseIfUnused(previous);
    this.deps.bus.commit();
    return next;
  }

  /** The map goes back to showing the table the original image. */
  async removePlayerImage(id: string): Promise<GameMap> {
    const map = await this.requireMap(id);
    if (!map.playerAssetId)
      throw new DomainError('NOT_FOUND', { details: [{ code: 'NO_PLAYER_VERSION' }] });
    const previous = map.playerAssetId;
    const next: GameMap = { ...map, playerAssetId: null, updatedAt: this.now.toISOString() };
    await this.campaign.maps.update(next);
    await this.deps.assets.releaseIfUnused(previous);
    this.deps.bus.commit();
    return next;
  }

  async deleteMap(id: string): Promise<void> {
    const map = await this.requireMap(id);
    if ((await this.campaign.table.activeMapId()) === id) {
      throw new DomainError('CONFLICT', { details: [{ code: 'IS_ACTIVE' }] });
    }
    await this.campaign.maps.delete(id);
    await this.deps.assets.releaseIfUnused(map.backgroundAssetId);
    await this.deps.assets.releaseIfUnused(map.playerAssetId);
    this.deps.bus.commit();
  }

  // ---- areas ----------------------------------------------------------------------------------

  async createArea(
    mapId: string,
    input: AreaRect & { name: unknown; hidden?: boolean },
  ): Promise<MapArea> {
    const map = this.requireImageMap(await this.requireMap(mapId));
    if ((await this.campaign.areas.listForMap(mapId)).length >= MAX_AREAS_PER_MAP) {
      throw new DomainError('BUSINESS_RULE_VIOLATION', {
        details: [{ code: 'TOO_MANY_AREAS', params: { max: MAX_AREAS_PER_MAP } }],
      });
    }
    const area = createArea({ ...input, id: this.deps.ids.next(), mapId }, map, this.now);
    await this.campaign.areas.insert(area);
    this.deps.bus.commit();
    return area;
  }

  async updateArea(
    id: string,
    patch: Partial<AreaRect> & { name?: unknown; hidden?: unknown },
  ): Promise<MapArea> {
    const area = await this.requireArea(id);
    const next = updateArea(area, patch, await this.requireMap(area.mapId), this.now);
    await this.campaign.areas.update(next);
    this.deps.bus.commit();
    return next;
  }

  async deleteArea(id: string): Promise<void> {
    await this.requireArea(id);
    await this.campaign.areas.delete(id);
    this.deps.bus.commit();
  }

  // ---- what the table shows ---------------------------------------------------------------------

  async setActiveMap(id: string | null): Promise<void> {
    if (id !== null) await this.requireMap(id);
    await this.campaign.table.setActiveMapId(id, this.now);
    this.deps.bus.commit();
  }

  /**
   * The asset to send for a map's image. Anyone but the GM gets only the **active** map, and only the
   * version a player may see; any other map answers exactly as if it did not exist.
   */
  async imageFor(mapId: string, audience: ImageAudience): Promise<Asset> {
    const map = await this.campaign.maps.findById(mapId);
    if (!map) throw new DomainError('NOT_FOUND');
    if (audience.gm) {
      const id = audience.variant === 'player' ? map.playerAssetId : map.backgroundAssetId;
      if (!id) throw new DomainError('NOT_FOUND');
      return this.deps.assets.require(id);
    }
    if ((await this.campaign.table.activeMapId()) !== mapId) throw new DomainError('NOT_FOUND');
    const id = map.playerAssetId ?? map.backgroundAssetId;
    if (!id) throw new DomainError('NOT_FOUND');
    return this.deps.assets.require(id);
  }

  /**
   * A drawn map drawn for one class of viewer (ADR-032). The GM gets any drawn map, in the GM's drawing or, asking for
   * the player variant, as the table would draw it. Everyone else gets the table's drawing of the active one, whatever
   * they ask for. Anything else answers as if the map did not exist. A pack or drawing that fails is
   * `DRAWING_UNAVAILABLE`: the route turns that into a plain "not found" for the table.
   */
  async drawingFor(
    mapId: string,
    audience: { gm: boolean; variant?: 'original' | 'player' },
  ): Promise<string> {
    const map = await this.campaign.maps.findById(mapId);
    if (!map || map.source !== 'DRAWING' || !map.drawn || !map.drawingRef)
      throw new DomainError('NOT_FOUND');
    if (!audience.gm && (await this.campaign.table.activeMapId()) !== mapId)
      throw new DomainError('NOT_FOUND');
    // A drawing that cannot be drawn is unavailable to both: the table's route answers it as "not found".
    if (!this.campaign.drawings.isAvailable(map.drawingRef))
      throw new DomainError('DRAWING_UNAVAILABLE');
    return this.campaign.drawings.render(
      { drawingRef: map.drawingRef, name: map.name, caption: map.caption, settings: map.drawn },
      audience.gm && audience.variant !== 'player' ? 'gm' : 'table',
    );
  }

  // ---- helpers --------------------------------------------------------------------------------

  /**
   * The drawings the open campaign's pack provides, and whether a map already uses each (ADR-032). GM only: the ids
   * are the pack's own. A pack that did not load is `DRAWING_UNAVAILABLE`.
   */
  async listDrawings(): Promise<Array<{ drawingRef: string; used: boolean }>> {
    let ids: string[];
    try {
      ids = this.campaign.drawings.drawingIds();
    } catch (error) {
      // No pack, or one that did not load: there is nothing to add, and that is not an error for the studio to report.
      if (error instanceof DomainError && error.code === 'DRAWING_UNAVAILABLE') return [];
      throw error;
    }
    const used = new Set((await this.campaign.maps.list()).map((map) => map.drawingRef));
    return ids.map((drawingRef) => ({ drawingRef, used: used.has(drawingRef) }));
  }

  /** A picture, a player version and areas are an image map's: a drawn map has rooms and overlays instead. */
  private requireImageMap(map: GameMap): GameMap {
    if (map.source !== 'IMAGE')
      throw new DomainError('BUSINESS_RULE_VIOLATION', { details: [{ code: 'DRAWN_MAP' }] });
    return map;
  }

  /** After a recalibration: areas are clipped to the new grid, and those that no longer fit are removed. */
  private async clipAreas(map: GameMap): Promise<void> {
    const { columns, rows } = gridDimensions(map.width, map.height, map.grid);
    const areas = await this.campaign.areas.listForMap(map.id);
    const { kept, removedIds } = clipAreasToGrid(areas, columns, rows, this.now);
    const before = new Map(areas.map((area) => [area.id, area]));
    for (const area of kept)
      if (before.get(area.id) !== area) await this.campaign.areas.update(area);
    for (const id of removedIds) await this.campaign.areas.delete(id);
  }

  /** After a recalibration: a token left outside the new grid is pulled to the nearest square. */
  private async clampTokens(map: GameMap): Promise<void> {
    const grid = gridDimensions(map.width, map.height, map.grid);
    const changed = clampInstances(
      await this.campaign.instances.listForMap(map.id),
      grid,
      this.now,
    );
    for (const instance of changed) await this.campaign.instances.update(instance);
  }

  private async requireDungeon(id: string): Promise<Dungeon> {
    const dungeon = await this.campaign.dungeons.findById(id);
    if (!dungeon)
      throw new DomainError('NOT_FOUND', { details: [{ field: 'dungeonId', code: 'UNKNOWN' }] });
    return dungeon;
  }

  private async requireMap(id: string): Promise<GameMap> {
    const map = await this.campaign.maps.findById(id);
    if (!map) throw new DomainError('NOT_FOUND');
    return map;
  }

  private async requireArea(id: string): Promise<MapArea> {
    const area = await this.campaign.areas.findById(id);
    if (!area) throw new DomainError('NOT_FOUND');
    return area;
  }
}
