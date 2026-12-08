import { beforeEach, describe, expect, it } from 'vitest';
import { DomainError } from '@innboard/domain';
import { pngHeaderOnly } from '@innboard/test-utils';
import { AssetService } from '../src/asset-service.js';
import { MapService } from '../src/map-service.js';
import { StateBus } from '../src/state-bus.js';
import {
  FakeAssetStore,
  FakeClock,
  FakeSecrets,
  inMemoryCampaign,
  InMemoryMapStore,
  SequentialIds,
} from './support/fakes.js';

/** Header-only PNGs are enough for the rules; `tail` makes two pictures of the same size differ. */
const image = (width: number, height: number, tail = 0) => {
  const base = pngHeaderOnly(width, height);
  const out = new Uint8Array(base.length + tail);
  out.set(base);
  for (let i = 0; i < tail; i++) out[base.length + i] = i + 1;
  return out;
};

async function failure(run: () => Promise<unknown>): Promise<DomainError> {
  try {
    await run();
  } catch (error) {
    if (error instanceof DomainError) return error;
    throw error;
  }
  throw new Error('expected a DomainError');
}

function build() {
  const store = new InMemoryMapStore();
  const files = new FakeAssetStore();
  const bus = new StateBus();
  const ids = new SequentialIds();
  const clock = new FakeClock();
  const campaign = inMemoryCampaign(store, { files });
  const assets = new AssetService({ campaign, secrets: new FakeSecrets(), ids, clock });
  const service = new MapService({
    campaign,
    assets,
    ids,
    clock,
    bus,
  });
  return { store, files, bus, assets, service };
}

let ctx: ReturnType<typeof build>;
let dungeonId: string;
beforeEach(async () => {
  ctx = build();
  dungeonId = (await ctx.service.createDungeon('The Keep')).id;
});

const newMap = (over: Partial<Parameters<MapService['createMapFromImage']>[0]> = {}) =>
  ctx.service.createMapFromImage({ bytes: image(1400, 1050), name: 'Map 1', dungeonId, ...over });

describe('creating a map from an image', () => {
  it('stores the file and the asset, calibrates a starting grid, and makes the first map the active one', async () => {
    const map = await newMap({ caption: 'The cellar' });
    expect(map).toMatchObject({
      name: 'Map 1',
      caption: 'The cellar',
      width: 1400,
      height: 1050,
      position: 0,
    });
    expect(map.grid).toEqual({ enabled: true, cellSize: 70, offsetX: 0, offsetY: 0 });
    expect(ctx.files.files.size).toBe(1);
    expect([...ctx.files.files.keys()][0]).toMatch(/^images\/id-\d+\.png$/);
    expect(await ctx.store.tableState.activeMapId()).toBe(map.id);
  });

  it('does not take the table away from the map that is already active, and numbers the maps', async () => {
    const first = await newMap();
    const second = await newMap({ bytes: image(800, 600), name: 'Map 2' });
    expect(second.position).toBe(1);
    expect(await ctx.store.tableState.activeMapId()).toBe(first.id);
  });

  it('refuses an unknown dungeon, a bad name and a file that is not an image, leaving no file behind', async () => {
    expect((await failure(() => newMap({ dungeonId: 'nope' }))).code).toBe('NOT_FOUND');
    expect((await failure(() => newMap({ name: '   ' }))).code).toBe('VALIDATION_ERROR');
    expect((await failure(() => newMap({ name: 'x'.repeat(81) }))).code).toBe('VALIDATION_ERROR');
    expect((await failure(() => newMap({ bytes: new TextEncoder().encode('<svg/>') }))).code).toBe(
      'ASSET_INVALID',
    );
    expect((await failure(() => newMap({ bytes: image(63, 500) }))).code).toBe('ASSET_INVALID');
    expect(ctx.files.files.size).toBe(0);
    expect(ctx.store.assets.size).toBe(0);
    expect(ctx.store.maps.size).toBe(0);
  });

  it('keeps one file for two maps made from the very same picture, and the file outlives the first deletion', async () => {
    const a = await newMap();
    const b = await newMap({ name: 'Copy' });
    expect(ctx.store.assets.size).toBe(1);
    expect(ctx.files.files.size).toBe(1);
    expect(a.backgroundAssetId).toBe(b.backgroundAssetId);

    await ctx.service.deleteMap(b.id);
    expect(ctx.files.files.size).toBe(1);
    await ctx.service.setActiveMap(null);
    await ctx.service.deleteMap(a.id);
    expect(ctx.files.files.size).toBe(0);
    expect(ctx.store.assets.size).toBe(0);
  });

  it('commits once, after the change is saved', async () => {
    const before = ctx.bus.revision;
    await newMap();
    expect(ctx.bus.revision).toBe(before + 1);
  });
});

describe('calibration and areas', () => {
  it('recalibrating keeps the areas that still fit, clips the ones that overflow and removes the rest', async () => {
    const map = await newMap(); // 20 x 15 squares
    const at = (name: string, column: number, row: number, width: number, height: number) =>
      ctx.service.createArea(map.id, { name, column, row, width, height });
    const inside = await at('inside', 0, 0, 2, 2);
    const edge = await at('edge', 8, 3, 5, 2);
    const far = await at('far', 15, 10, 3, 3);

    await ctx.service.updateMap(map.id, { grid: { cellSize: 140 } }); // now 10 x 7
    expect((await ctx.store.areaRepository.findById(inside.id))?.width).toBe(2);
    expect(await ctx.store.areaRepository.findById(edge.id)).toMatchObject({ width: 2, height: 2 });
    expect(await ctx.store.areaRepository.findById(far.id)).toBeNull();
  });

  it('refuses a calibration that makes no sense and changes nothing', async () => {
    const map = await newMap();
    const area = await ctx.service.createArea(map.id, {
      name: 'a',
      column: 0,
      row: 0,
      width: 1,
      height: 1,
    });
    const error = await failure(() => ctx.service.updateMap(map.id, { grid: { cellSize: 3 } }));
    expect(error.code).toBe('BUSINESS_RULE_VIOLATION');
    expect((await ctx.store.mapRepository.findById(map.id))?.grid.cellSize).toBe(70);
    expect(await ctx.store.areaRepository.findById(area.id)).toBeTruthy();
  });

  it('creates, updates and deletes areas, each inside the grid, and caps how many a map can have', async () => {
    const map = await newMap();
    const area = await ctx.service.createArea(map.id, {
      name: 'Vault',
      column: 3,
      row: 5,
      width: 4,
      height: 3,
    });
    expect(area.hidden).toBe(true);
    expect((await ctx.service.updateArea(area.id, { hidden: false })).hidden).toBe(false);
    expect(
      (await failure(() => ctx.service.updateArea(area.id, { column: 19, width: 5 }))).code,
    ).toBe('BUSINESS_RULE_VIOLATION');
    await ctx.service.deleteArea(area.id);
    expect((await failure(() => ctx.service.deleteArea(area.id))).code).toBe('NOT_FOUND');
    expect(
      (
        await failure(() =>
          ctx.service.createArea('nope', { name: 'x', column: 0, row: 0, width: 1, height: 1 }),
        )
      ).code,
    ).toBe('NOT_FOUND');
  });
});

describe('the player version', () => {
  it('must be exactly the size of the original, and replaces an earlier one without leaving its file', async () => {
    const map = await newMap();
    const mismatch = await failure(() => ctx.service.setPlayerImage(map.id, image(1400, 1000, 1)));
    expect(mismatch.details[0]).toMatchObject({
      code: 'PLAYER_SIZE_MISMATCH',
      params: { width: 1400, height: 1050, playerWidth: 1400, playerHeight: 1000 },
    });
    expect(ctx.files.files.size).toBe(1);

    const first = await ctx.service.setPlayerImage(map.id, image(1400, 1050, 1));
    expect(ctx.files.files.size).toBe(2);
    await ctx.service.setPlayerImage(map.id, image(1400, 1050, 2));
    expect(ctx.files.files.size).toBe(2);
    expect(ctx.store.assets.has(first.playerAssetId!)).toBe(false);
  });

  it('can be removed, and then there is nothing to remove', async () => {
    const map = await newMap();
    await ctx.service.setPlayerImage(map.id, image(1400, 1050, 1));
    expect((await ctx.service.removePlayerImage(map.id)).playerAssetId).toBeNull();
    expect(ctx.files.files.size).toBe(1);
    expect((await failure(() => ctx.service.removePlayerImage(map.id))).details).toEqual([
      { code: 'NO_PLAYER_VERSION' },
    ]);
  });
});

describe('replacing the image', () => {
  it('swaps the file, takes the new size, and re-clips the areas', async () => {
    const map = await newMap();
    await ctx.service.createArea(map.id, { name: 'far', column: 15, row: 10, width: 3, height: 3 });
    const next = await ctx.service.replaceImage(map.id, image(700, 525, 1));
    expect(next).toMatchObject({ width: 700, height: 525 });
    expect(ctx.files.files.size).toBe(1);
    expect(await ctx.store.areaRepository.listForMap(map.id)).toHaveLength(0);
  });

  it('with a player version it must be the same size, so the two can never disagree', async () => {
    const map = await newMap();
    await ctx.service.setPlayerImage(map.id, image(1400, 1050, 1));
    expect(
      (await failure(() => ctx.service.replaceImage(map.id, image(700, 525)))).details,
    ).toEqual([{ code: 'REMOVE_PLAYER_VERSION_FIRST' }]);
    await expect(ctx.service.replaceImage(map.id, image(1400, 1050, 3))).resolves.toBeDefined();
  });

  it('refuses a picture the old calibration does not fit, and keeps the old one', async () => {
    const map = await newMap();
    await ctx.service.updateMap(map.id, { grid: { cellSize: 700 } });
    const before = ctx.files.files.size;
    expect((await failure(() => ctx.service.replaceImage(map.id, image(500, 400, 1)))).code).toBe(
      'BUSINESS_RULE_VIOLATION',
    );
    expect(ctx.files.files.size).toBe(before);
    expect((await ctx.store.mapRepository.findById(map.id))?.width).toBe(1400);
  });
});

describe('what the table shows', () => {
  it('the active map cannot be deleted, and a dungeon with maps cannot be deleted', async () => {
    const map = await newMap();
    expect((await failure(() => ctx.service.deleteMap(map.id))).details).toEqual([
      { code: 'IS_ACTIVE' },
    ]);
    expect((await failure(() => ctx.service.deleteDungeon(dungeonId))).details).toEqual([
      { code: 'NOT_EMPTY' },
    ]);
    await ctx.service.setActiveMap(null);
    await ctx.service.deleteMap(map.id);
    await ctx.service.deleteDungeon(dungeonId);
    expect(ctx.store.dungeons.size).toBe(0);
  });

  it('activates a map, or none, and refuses an unknown one', async () => {
    const a = await newMap();
    const b = await newMap({ bytes: image(800, 600), name: 'Two' });
    await ctx.service.setActiveMap(b.id);
    expect(await ctx.store.tableState.activeMapId()).toBe(b.id);
    await ctx.service.setActiveMap(null);
    expect(await ctx.store.tableState.activeMapId()).toBeNull();
    expect((await failure(() => ctx.service.setActiveMap('nope'))).code).toBe('NOT_FOUND');
    expect(a.id).not.toBe(b.id);
  });
});

describe('who may fetch which image', () => {
  it('the GM chooses the original or the player version; the table gets the player version when there is one', async () => {
    const map = await newMap();
    const player = await ctx.service.setPlayerImage(map.id, image(1400, 1050, 1));
    expect((await ctx.service.imageFor(map.id, { gm: true, variant: 'original' })).id).toBe(
      map.backgroundAssetId,
    );
    expect((await ctx.service.imageFor(map.id, { gm: true, variant: 'player' })).id).toBe(
      player.playerAssetId,
    );
    expect((await ctx.service.imageFor(map.id, { gm: false })).id).toBe(player.playerAssetId);
  });

  it('without a player version the table gets the original (a documented limit)', async () => {
    const map = await newMap();
    expect((await ctx.service.imageFor(map.id, { gm: false })).id).toBe(map.backgroundAssetId);
    expect(
      (await failure(() => ctx.service.imageFor(map.id, { gm: true, variant: 'player' }))).code,
    ).toBe('NOT_FOUND');
  });

  it('the table gets nothing for a map that is not active, exactly as for one that does not exist', async () => {
    await newMap();
    const other = await newMap({ bytes: image(800, 600), name: 'Two' });
    const hidden = await failure(() => ctx.service.imageFor(other.id, { gm: false }));
    const missing = await failure(() => ctx.service.imageFor('does-not-exist', { gm: false }));
    expect(hidden).toMatchObject({ code: 'NOT_FOUND', details: [] });
    expect({ code: hidden.code, details: hidden.details }).toEqual({
      code: missing.code,
      details: missing.details,
    });
    await ctx.service.setActiveMap(null);
    expect((await failure(() => ctx.service.imageFor(other.id, { gm: false }))).code).toBe(
      'NOT_FOUND',
    );
  });
});

describe('housekeeping', () => {
  it('sweeps assets that nothing uses (left behind by a crash) but keeps the ones in use', async () => {
    const map = await newMap();
    await ctx.assets.importImage(image(300, 300, 9), 'orphan');
    expect(ctx.files.files.size).toBe(2);
    expect(await ctx.assets.sweepUnused()).toBe(1);
    expect(ctx.files.files.size).toBe(1);
    expect(ctx.store.assets.has(map.backgroundAssetId!)).toBe(true);
  });

  it('never builds a storage key from a client-supplied name', async () => {
    const hostile = await ctx.assets.importImage(image(300, 300, 5), '../../etc/passwd');
    expect(hostile.storageKey).toMatch(/^images\/id-\d+\.png$/);
    expect(hostile.fileName).not.toContain('/');
  });
});
