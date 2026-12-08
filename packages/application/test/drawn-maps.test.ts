import { describe, expect, it } from 'vitest';
import { DomainError, type DrawnSettings, type GameMap } from '@innboard/domain';
import { AssetService } from '../src/asset-service.js';
import { noDrawings } from '../src/drawing-source.js';
import { MapService } from '../src/map-service.js';
import { mapsModule, type MapsView } from '../src/maps-module.js';
import { SnapshotService, type Viewer } from '../src/snapshot.js';
import { StateBus } from '../src/state-bus.js';
import {
  FakeClock,
  FakeSecrets,
  fakeDrawings,
  inMemoryCampaign,
  InMemoryMapStore,
  SequentialIds,
} from './support/fakes.js';

/** Where the fake drawing's rooms are in its picture, in picture units. */
const HALL_RECTS = [{ x: 80, y: 80, width: 200, height: 120 }];
const VAULT_RECTS = [
  { x: 80, y: 200, width: 120, height: 80 },
  { x: 200, y: 200, width: 40, height: 40 },
];

const gm: Viewer = { kind: 'GM' };
const tv: Viewer = { kind: 'DEVICE', deviceClass: 'DISPLAY', deviceId: 'tv' };
const waiting: Viewer = { kind: 'WAITING', shortId: 'K7P2' };

async function setup() {
  const store = new InMemoryMapStore();
  const bus = new StateBus();
  const ids = new SequentialIds();
  const clock = new FakeClock();
  const campaign = inMemoryCampaign(store, { drawings: fakeDrawings() });
  const assets = new AssetService({ campaign, secrets: new FakeSecrets(), ids, clock });
  const service = new MapService({ campaign, assets, ids, clock, bus });
  const snapshots = new SnapshotService([mapsModule({ campaign })], bus);
  const dungeon = await service.createDungeon('Tower');
  const map = await service.createDrawnMap({
    name: 'The secret tower',
    caption: 'Ground floor',
    dungeonId: dungeon.id,
    drawingRef: 'fake/rooms',
  });
  /** Changes what the GM has set on the map, the way a later ticket's commands will. */
  const settle = (change: (map: GameMap) => Partial<GameMap>) => {
    store.maps.set(map.id, { ...store.maps.get(map.id)!, ...change(store.maps.get(map.id)!) });
  };
  const settings = (change: (drawn: DrawnSettings) => Partial<DrawnSettings>) =>
    settle((current) => ({ drawn: { ...current.drawn!, ...change(current.drawn!) } }));
  const view = async (viewer: Viewer): Promise<MapsView | undefined> =>
    snapshots.project(
      await snapshots.load(),
      viewer,
      viewer.kind === 'GM' ? 'gm' : viewer.kind === 'DEVICE' ? 'display' : 'join',
    ).modules.maps as MapsView | undefined;
  const gmMap = async () => {
    const maps = await view(gm);
    if (!maps || !('dungeons' in maps)) throw new Error('not the GM view');
    return maps.dungeons[0]!.maps[0]!;
  };
  const tableMap = async () => {
    const maps = await view(tv);
    if (!maps || !('map' in maps)) throw new Error('not the table view');
    return maps.map;
  };
  const key = (url: string | undefined) => new URL(url ?? '', 'http://x').searchParams.get('k');
  return { store, service, map, dungeon, settle, settings, view, gmMap, tableMap, key };
}

describe('creating a drawn map', () => {
  it('takes its size and grid from the drawing, and the first map ever becomes the active one', async () => {
    const { map, store } = await setup();
    expect(map).toMatchObject({
      source: 'DRAWING',
      drawingRef: 'fake/rooms',
      width: 1660,
      height: 880,
      grid: { enabled: true, cellSize: 40, offsetX: 0, offsetY: 0 },
      backgroundAssetId: null,
      playerAssetId: null,
    });
    expect(store.active).toBe(map.id);
  });

  it('refuses a drawing the pack does not provide, and keeps nothing', async () => {
    const { service, dungeon, store } = await setup();
    const before = store.maps.size;
    await expect(
      service.createDrawnMap({ name: 'Nope', dungeonId: dungeon.id, drawingRef: 'fake/missing' }),
    ).rejects.toMatchObject({ code: 'DRAWING_UNAVAILABLE' });
    expect(store.maps.size).toBe(before);
  });
});

describe('what each viewer receives of a drawn map', () => {
  it('gives the GM the map by its address, with no player picture to upload and no covers to draw', async () => {
    const { gmMap, map } = await setup();
    const shown = await gmMap();
    expect(shown).toMatchObject({
      id: map.id,
      name: 'The secret tower',
      source: 'DRAWING',
      hasPlayerVersion: false,
      large: false,
      areas: [],
      width: 1660,
      height: 880,
    });
    expect(shown.originalUrl).toMatch(
      new RegExp(`^/api/v1/campaigns/c-1/maps/${map.id}/drawing\\.svg\\?k=[0-9a-f]{16}$`),
    );
  });

  it('gives the table the caption, the address and no cover: and no name, id or label of the drawing', async () => {
    const { tableMap, map, view } = await setup();
    const shown = await tableMap();
    expect(shown).toMatchObject({ id: map.id, caption: 'Ground floor', covers: [] });
    expect(shown?.imageUrl).toMatch(/\/drawing\.svg\?k=[0-9a-f]{16}$/);
    const text = JSON.stringify(await view(tv));
    for (const secret of [
      'The secret tower',
      'fake/rooms',
      'Hidden vault',
      'vault',
      'Barricade',
      'barricade',
      'revealed',
      'overlays',
      'rects',
    ])
      expect(text, secret).not.toContain(secret);
  });

  it('gives a waiting device nothing', async () => {
    const { view } = await setup();
    expect(await view(waiting)).toBeUndefined();
  });

  it('gives the GM the address of the players’ drawing too, under the table’s key', async () => {
    const { gmMap, tableMap, map, key } = await setup();
    const { playerUrl } = await gmMap();
    expect(playerUrl).toMatch(
      new RegExp(
        `^/api/v1/campaigns/c-1/maps/${map.id}/drawing\\.svg\\?k=[0-9a-f]{16}&variant=player$`,
      ),
    );
    expect(key(playerUrl!)).toBe(key((await tableMap())?.imageUrl));
  });

  it('draws any map for the players when the GM asks, and never the GM’s drawing for the table', async () => {
    const { service, map, dungeon } = await setup();
    const other = await service.createDrawnMap({
      name: 'Not on the table',
      dungeonId: dungeon.id,
      drawingRef: 'fake/second',
    });
    expect(await service.drawingFor(map.id, { gm: true })).toContain('gm revealed=');
    expect(await service.drawingFor(other.id, { gm: true, variant: 'player' })).toContain(
      'table revealed=',
    );
    expect(await service.drawingFor(map.id, { gm: false, variant: 'original' })).toContain(
      'table revealed=',
    );
    await expect(
      service.drawingFor(other.id, { gm: false, variant: 'player' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('gives the table and the GM different keys, so each fetches its own drawing', async () => {
    const { gmMap, tableMap, key } = await setup();
    expect(key((await gmMap()).originalUrl)).not.toBe(key((await tableMap())?.imageUrl));
  });
});

describe('the render key', () => {
  it('changes for the table when what the table sees changes, and only then', async () => {
    const { tableMap, settings, settle, key } = await setup();
    const keyNow = async () => key((await tableMap())?.imageUrl);
    const first = await keyNow();

    // Not seen by the table: the GM's name for the map, the calibration, a hidden room staying hidden.
    settle(() => ({ name: 'Another private name' }));
    expect(await keyNow(), 'the GM name').toBe(first);
    settle((current) => ({ grid: { ...current.grid, cellSize: 20 } }));
    expect(await keyNow(), 'the calibration').toBe(first);
    settings(() => ({ revealed: { vault: false } }));
    expect(await keyNow(), 'a room that stays hidden').toBe(first);
    settings(() => ({ overlays: { barricade: false } }));
    expect(await keyNow(), 'an overlay that stays off').toBe(first);
    settings(() => ({ revealed: { ghost: true } }));
    expect(await keyNow(), 'a room the drawing does not have').toBe(first);

    // Seen by the table.
    const seen: string[] = [first!];
    const expectNew = async (what: string) => {
      const next = (await keyNow())!;
      expect(seen, what).not.toContain(next);
      seen.push(next);
    };
    settings(() => ({ revealed: { vault: true } }));
    await expectNew('a room revealed');
    settings(() => ({ overlays: { barricade: true } }));
    await expectNew('an overlay switched on');
    settings((current) => ({ options: { ...current.options, lights: false } }));
    await expectNew('a display option');
    settle(() => ({ caption: 'Basement' }));
    await expectNew('the caption');
  });

  it('changes for the GM when anything the GM sees changes, the name and a room hidden again included', async () => {
    const { gmMap, settings, settle, key } = await setup();
    const keyNow = async () => key((await gmMap()).originalUrl);
    const seen = [(await keyNow())!];
    const expectNew = async (what: string) => {
      const next = (await keyNow())!;
      expect(seen, what).not.toContain(next);
      seen.push(next);
    };
    settle(() => ({ name: 'Another private name' }));
    await expectNew('the name');
    settings(() => ({ revealed: { vault: true } }));
    await expectNew('a room revealed');
    settings(() => ({ revealed: { vault: false } }));
    expect(await keyNow(), 'hidden again is the state it was').toBe(seen[1]);
  });
});

describe('adding a drawn map from the pack', () => {
  it("lists the pack's drawings with whether a map uses each", async () => {
    const { service } = await setup();
    expect(await service.listDrawings()).toEqual([
      { drawingRef: 'fake/rooms', used: true },
      { drawingRef: 'fake/second', used: false },
      { drawingRef: 'fake/broken', used: false },
    ]);
  });

  it('lists nothing for a campaign whose pack did not load', async () => {
    const campaign = inMemoryCampaign(new InMemoryMapStore(), { drawings: noDrawings });
    const ids = new SequentialIds();
    const clock = new FakeClock();
    const assets = new AssetService({ campaign, secrets: new FakeSecrets(), ids, clock });
    const service = new MapService({ campaign, assets, ids, clock, bus: new StateBus() });
    expect(await service.listDrawings()).toEqual([]);
  });

  it('refuses a drawing a map already uses, and an unknown one, and changes nothing', async () => {
    const { service, dungeon, store } = await setup();
    const before = store.maps.size;
    await expect(
      service.createDrawnMap({ name: 'Again', dungeonId: dungeon.id, drawingRef: 'fake/rooms' }),
    ).rejects.toMatchObject({
      code: 'BUSINESS_RULE_VIOLATION',
      details: [{ code: 'DRAWING_IN_USE' }],
    });
    await expect(
      service.createDrawnMap({ name: 'Nope', dungeonId: dungeon.id, drawingRef: 'fake/none' }),
    ).rejects.toMatchObject({ code: 'DRAWING_UNAVAILABLE' });
    expect(store.maps.size).toBe(before);
  });

  it('creates a map from an unused drawing, with its name and caption', async () => {
    const { service, dungeon, view } = await setup();
    const made = await service.createDrawnMap({
      name: 'The cellar',
      caption: 'Below',
      dungeonId: dungeon.id,
      drawingRef: 'fake/second',
    });
    const maps = await view(gm);
    if (!maps || !('dungeons' in maps)) throw new Error('not the GM view');
    expect(maps.dungeons[0]!.maps.map((m) => m.id)).toContain(made.id);
    expect((await service.listDrawings()).find((d) => d.drawingRef === 'fake/second')?.used).toBe(
      true,
    );
  });
});

describe('a map that cannot be drawn', () => {
  async function broken() {
    const s = await setup();
    const made = await s.service.createDrawnMap({
      name: 'The broken floor',
      caption: 'Somewhere',
      dungeonId: s.dungeon.id,
      drawingRef: 'fake/broken',
    });
    s.store.active = made.id;
    return { ...s, made };
  }

  it('is marked for the GM with the stable code, and the other maps stay fine', async () => {
    const { view, made } = await broken();
    const maps = await view(gm);
    if (!maps || !('dungeons' in maps)) throw new Error('not the GM view');
    const all = maps.dungeons[0]!.maps;
    expect(all.find((m) => m.id === made.id)?.error).toBe('DRAWING_UNAVAILABLE');
    expect(all.filter((m) => m.id !== made.id).map((m) => m.error)).toEqual([null]);
  });

  it('shows the table "unavailable" with no address, name, id or drawing', async () => {
    const { view } = await broken();
    const maps = await view(tv);
    if (!maps || !('map' in maps)) throw new Error('not the table view');
    expect(maps.map).toMatchObject({ unavailable: true, imageUrl: '', covers: [] });
    const everything = JSON.stringify(maps);
    for (const secret of ['fake/broken', 'The broken floor', 'DRAWING_UNAVAILABLE', 'drawing.svg'])
      expect(everything).not.toContain(secret);
  });

  it('is available for the table when it can be drawn', async () => {
    const { tableMap } = await setup();
    expect((await tableMap())?.unavailable).toBe(false);
  });
});

describe('the drawing itself', () => {
  it('is drawn for the table only for the active map, and for the GM for any drawn map', async () => {
    const { service, map, dungeon } = await setup();
    const other = await service.createDrawnMap({
      name: 'The cellar',
      dungeonId: dungeon.id,
      drawingRef: 'fake/second',
    });
    expect(await service.drawingFor(map.id, { gm: false })).toContain('table');
    expect(await service.drawingFor(other.id, { gm: true })).toContain('gm');
    await expect(service.drawingFor(other.id, { gm: false })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(service.drawingFor('no-such-map', { gm: true })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('is drawn with what the GM set, for the class that asks', async () => {
    const { service, map, settings } = await setup();
    settings(() => ({ revealed: { vault: true }, overlays: { barricade: true } }));
    const forTable = await service.drawingFor(map.id, { gm: false });
    expect(forTable).toContain('revealed=vault');
    expect(forTable).toContain('overlays=barricade');
  });

  it('says it cannot be drawn when the pack fails, to the GM with the stable code', async () => {
    const { service, map, settle } = await setup();
    settle(() => ({ drawingRef: 'fake/throws' }));
    const error = await service.drawingFor(map.id, { gm: true }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).code).toBe('DRAWING_UNAVAILABLE');
  });

  it('has none for an image map', async () => {
    const { service, store, map } = await setup();
    store.maps.set('image-map', {
      ...store.maps.get(map.id)!,
      id: 'image-map',
      source: 'IMAGE',
      drawingRef: null,
      drawn: null,
    });
    await expect(service.drawingFor('image-map', { gm: true })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('what the GM sets on a drawn map', () => {
  it('shows the GM its rooms and overlays by label, with what is revealed and on, and the display options', async () => {
    const { gmMap, service, map } = await setup();
    expect((await gmMap()).drawn).toEqual({
      rooms: [
        { id: 'hall', label: 'Entrance hall', revealed: false, rects: HALL_RECTS },
        { id: 'vault', label: 'Hidden vault', revealed: false, rects: VAULT_RECTS },
      ],
      overlays: [{ id: 'barricade', label: 'Barricade', on: false }],
      options: { grid: true, coords: true, lights: true },
    });
    await service.updateDrawn(map.id, {
      revealed: { hall: true },
      overlays: { barricade: true },
      options: { coords: false },
    });
    expect((await gmMap()).drawn).toEqual({
      rooms: [
        { id: 'hall', label: 'Entrance hall', revealed: true, rects: HALL_RECTS },
        { id: 'vault', label: 'Hidden vault', revealed: false, rects: VAULT_RECTS },
      ],
      overlays: [{ id: 'barricade', label: 'Barricade', on: true }],
      options: { grid: true, coords: false, lights: true },
    });
  });

  it('changes the table render key for what the table sees, and the picture the table is drawn with', async () => {
    const { service, map, tableMap, key } = await setup();
    const before = key((await tableMap())!.imageUrl);
    await service.updateDrawn(map.id, { revealed: { vault: true } });
    const revealed = key((await tableMap())!.imageUrl);
    expect(revealed).not.toBe(before);
    await service.updateDrawn(map.id, { overlays: { barricade: true } });
    const overlaid = key((await tableMap())!.imageUrl);
    expect(overlaid).not.toBe(revealed);
    await service.updateDrawn(map.id, { options: { lights: false } });
    expect(key((await tableMap())!.imageUrl)).not.toBe(overlaid);
    expect(await service.drawingFor(map.id, { gm: false })).toContain('revealed=vault');
  });

  it('gives the table no room, overlay or option, by id or by name', async () => {
    const { service, map, tableMap } = await setup();
    await service.updateDrawn(map.id, { revealed: { vault: true }, overlays: { barricade: true } });
    const table = JSON.stringify(await tableMap());
    for (const secret of [
      'vault',
      'Hidden vault',
      'barricade',
      'Barricade',
      'Entrance hall',
      'hall',
    ])
      expect(table).not.toContain(secret);
  });

  it('refuses an unknown room, overlay or option and changes nothing, not even the part that was valid', async () => {
    const { service, map, store, gmMap } = await setup();
    const before = structuredClone(store.maps.get(map.id));
    for (const patch of [
      { revealed: { hall: true, cellar: true } },
      { overlays: { barricade: true, portcullis: true } },
      { revealed: { hall: true }, options: { fog: true } },
    ]) {
      await expect(service.updateDrawn(map.id, patch as never)).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
      });
    }
    expect(store.maps.get(map.id)).toEqual(before);
    expect((await gmMap()).drawn!.rooms.every((room) => !room.revealed)).toBe(true);
  });

  it('refuses an image map and an unknown map, and changes nothing', async () => {
    const { service, store, map } = await setup();
    store.maps.set('image-map', {
      ...store.maps.get(map.id)!,
      id: 'image-map',
      source: 'IMAGE',
      drawingRef: null,
      drawn: null,
    });
    const before = structuredClone(store.maps.get('image-map'));
    for (const patch of [
      { overlays: { barricade: true } },
      { options: { grid: false } },
      { revealed: { hall: true } },
    ]) {
      await expect(service.updateDrawn('image-map', patch)).rejects.toMatchObject({
        code: 'BUSINESS_RULE_VIOLATION',
      });
    }
    await expect(
      service.updateDrawn('no-such-map', { options: { grid: false } }),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(store.maps.get('image-map')).toEqual(before);
  });

  it('still switches the display options when the drawing cannot be drawn, but cannot name its rooms', async () => {
    const { service, map, settle, gmMap } = await setup();
    settle(() => ({ drawingRef: 'fake/throws' }));
    await service.updateDrawn(map.id, { options: { grid: false } });
    expect((await gmMap()).drawn).toEqual({
      rooms: [],
      overlays: [],
      options: { grid: false, coords: true, lights: true },
    });
    await expect(service.updateDrawn(map.id, { revealed: { hall: true } })).rejects.toMatchObject({
      code: 'DRAWING_UNAVAILABLE',
    });
  });
});
