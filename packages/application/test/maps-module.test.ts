import { beforeEach, describe, expect, it } from 'vitest';
import { expectNoSecret, pngHeaderOnly } from '@innboard/test-utils';
import { AssetService } from '../src/asset-service.js';
import { MapService } from '../src/map-service.js';
import { mapsModule, type MapsView } from '../src/maps-module.js';
import { SnapshotService, type Viewer } from '../src/snapshot.js';
import { StateBus } from '../src/state-bus.js';
import {
  FakeClock,
  FakeSecrets,
  inMemoryCampaign,
  InMemoryMapStore,
  SequentialIds,
} from './support/fakes.js';

const withTail = (bytes: Uint8Array, tail: number) => {
  const out = new Uint8Array(bytes.length + tail);
  out.set(bytes);
  out.fill(7, bytes.length);
  return out;
};

const viewers: Record<string, Viewer> = {
  gm: { kind: 'GM' },
  tv: { kind: 'DEVICE', deviceClass: 'DISPLAY', deviceId: 'tv' },
  waiting: { kind: 'WAITING', shortId: 'K7P2' },
};

async function setup() {
  const store = new InMemoryMapStore();
  const bus = new StateBus();
  const ids = new SequentialIds();
  const clock = new FakeClock();
  const campaign = inMemoryCampaign(store);
  const assets = new AssetService({ campaign, secrets: new FakeSecrets(), ids, clock });
  const service = new MapService({ campaign, assets, ids, clock, bus });
  const snapshots = new SnapshotService([mapsModule({ campaign })], bus);
  const dungeon = await service.createDungeon('Lich crypt');
  const map = await service.createMapFromImage({
    bytes: pngHeaderOnly(1400, 1050),
    name: 'Vault of the lich',
    caption: 'The cellar',
    dungeonId: dungeon.id,
  });
  const other = await service.createMapFromImage({
    bytes: withTail(pngHeaderOnly(800, 600), 3),
    name: 'Secret throne room',
    dungeonId: dungeon.id,
  });
  const hiddenArea = await service.createArea(map.id, {
    name: 'Treasure behind the false wall',
    column: 3,
    row: 5,
    width: 4,
    height: 3,
  });
  const shownArea = await service.createArea(map.id, {
    name: 'Entrance hall',
    column: 0,
    row: 0,
    width: 2,
    height: 2,
    hidden: false,
  });
  const project = async (viewer: Viewer) =>
    snapshots.project(await snapshots.load(), viewer, 'gm').modules.maps as MapsView | undefined;
  /** The GM's view; fails if the GM was given anything else. */
  const gmView = async () => {
    const view = await project(viewers.gm!);
    if (!view || !('dungeons' in view)) throw new Error('The GM did not get the GM view.');
    return view;
  };
  /** What a device at the table gets; fails if it was given anything else. */
  const tableView = async (viewer: Viewer = viewers.tv!) => {
    const view = await project(viewer);
    if (!view || !('map' in view)) throw new Error('The device did not get the table view.');
    return view;
  };
  return {
    store,
    service,
    map,
    other,
    hiddenArea,
    shownArea,
    project,
    gmView,
    tableView,
    snapshots,
  };
}

let t: Awaited<ReturnType<typeof setup>>;
beforeEach(async () => {
  t = await setup();
});

describe('what the GM receives', () => {
  it('every dungeon, map and area, with names, the calibration and both image addresses', async () => {
    const view = await t.gmView();
    expect(view.activeMapId).toBe(t.map.id);
    expect(view.dungeons).toHaveLength(1);
    const maps = view.dungeons[0]!.maps;
    expect(maps.map((m) => m.name)).toEqual(['Vault of the lich', 'Secret throne room']);
    expect(maps[0]).toMatchObject({
      columns: 20,
      rows: 15,
      hasPlayerVersion: false,
      large: false,
      playerUrl: null,
    });
    expect(maps[0]!.originalUrl).toMatch(
      new RegExp(
        `^/api/v1/campaigns/c-1/maps/${t.map.id}/image\\?variant=original&k=[0-9a-f]{12}$`,
      ),
    );
    expect(maps[0]!.areas.map((a) => a.name)).toEqual([
      'Treasure behind the false wall',
      'Entrance hall',
    ]);
  });

  it('flags a player version and a very large image', async () => {
    await t.service.setPlayerImage(t.map.id, withTail(pngHeaderOnly(1400, 1050), 5));
    const maps = (await t.gmView()).dungeons[0]!.maps;
    expect(maps[0]!.hasPlayerVersion).toBe(true);
    expect(maps[0]!.playerUrl).toMatch(/variant=player&k=/);
    const big = await t.service.createMapFromImage({
      bytes: pngHeaderOnly(5000, 4000),
      name: 'Huge',
      dungeonId: t.map.dungeonId,
    });
    const huge = (await t.gmView()).dungeons[0]!.maps.find((m) => m.id === big.id);
    expect(huge?.large).toBe(true);
  });
});

describe('what the table receives', () => {
  it('only the active map, by its caption, with anonymous covers over what is hidden', async () => {
    const view = await t.tableView();
    expect(view).toEqual({
      map: {
        id: t.map.id,
        caption: 'The cellar',
        width: 1400,
        height: 1050,
        columns: 20,
        rows: 15,
        grid: { enabled: true, cellSize: 70, offsetX: 0, offsetY: 0 },
        imageUrl: expect.stringMatching(
          new RegExp(`^/api/v1/campaigns/c-1/maps/${t.map.id}/image\\?k=[0-9a-f]{12}$`),
        ),
        covers: [{ column: 3, row: 5, width: 4, height: 3 }],
        unavailable: false,
      },
    });
  });

  it('follows the GM: activating another map swaps what the table gets', async () => {
    await t.service.setActiveMap(t.other.id);
    expect((await t.tableView()).map!.id).toBe(t.other.id);
    await t.service.setActiveMap(null);
    expect(await t.project(viewers.tv!)).toEqual({ map: null });
  });

  it('a revealed area adds no cover, a hidden one does, and nothing else changes', async () => {
    await t.service.updateArea(t.hiddenArea.id, { hidden: false });
    expect((await t.tableView()).map!.covers).toEqual([]);
    await t.service.updateArea(t.shownArea.id, { hidden: true });
    expect((await t.tableView()).map!.covers).toEqual([{ column: 0, row: 0, width: 2, height: 2 }]);
  });

  it('a waiting device receives nothing from this module, not even an empty entry', async () => {
    expect(await t.project(viewers.waiting!)).toBeUndefined();
    const snapshot = t.snapshots.project(await t.snapshots.load(), viewers.waiting!, 'join');
    expect(Object.keys(snapshot.modules)).toEqual([]);
  });

  it('serves the player version address once there is one, so the cache key changes', async () => {
    const before = (await t.tableView()).map!.imageUrl;
    await t.service.setPlayerImage(t.map.id, withTail(pngHeaderOnly(1400, 1050), 9));
    const after = (await t.tableView()).map!.imageUrl;
    expect(after).not.toBe(before);
  });
});

describe('secret search over everything the table receives', () => {
  it('no name, no area name, no id of an area or of another map, no storage key, no checksum', async () => {
    const asset = t.store.assets.get(t.map.backgroundAssetId!)!;
    const otherAsset = t.store.assets.get(t.other.backgroundAssetId!)!;
    const received = [
      { label: 'tv', payload: await t.project(viewers.tv!) },
      { label: 'waiting', payload: await t.project(viewers.waiting!) },
    ];
    const secrets = [
      'Vault of the lich',
      'Secret throne room',
      'Lich crypt',
      'Treasure behind the false wall',
      'Entrance hall',
      t.hiddenArea.id,
      t.shownArea.id,
      t.other.id,
      t.other.dungeonId,
      asset.id,
      asset.storageKey,
      asset.checksum,
      otherAsset.storageKey,
      otherAsset.checksum,
    ];
    for (const secret of secrets) expectNoSecret(secret, received);
  });

  it('the search is not blind: the GM view does contain those things', async () => {
    const gm = [{ label: 'gm', payload: await t.project(viewers.gm!) }];
    expect(() => expectNoSecret('Treasure behind the false wall', gm)).toThrow();
    expect(() => expectNoSecret('Secret throne room', gm)).toThrow();
  });
});
