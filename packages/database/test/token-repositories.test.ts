import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createCharacter,
  createDefinition,
  createDungeon,
  createImageMap,
  createPcDefinition,
  DomainError,
  type Asset,
  type TokenInstance,
} from '@innboard/domain';
import { openDatabase, runCampaignMigrations, type DatabaseHandle } from '../src/client.js';
import { SqliteCharacterHoldRepository } from '../src/character-hold-repository.js';
import {
  SqliteAssetRepository,
  SqliteDungeonRepository,
  SqliteMapRepository,
} from '../src/map-repositories.js';
import {
  SqliteCharacterRepository,
  SqliteTokenDefinitionRepository,
  SqliteTokenInstanceRepository,
} from '../src/token-repositories.js';

const now = new Date('2026-11-24T10:00:00.456Z');
let dir: string;
let handle: DatabaseHandle;

function repos() {
  return {
    characters: new SqliteCharacterRepository(handle.db),
    definitions: new SqliteTokenDefinitionRepository(handle.db),
    instances: new SqliteTokenInstanceRepository(handle.db),
    holds: new SqliteCharacterHoldRepository(handle.db),
    maps: new SqliteMapRepository(handle.db),
    dungeons: new SqliteDungeonRepository(handle.db),
    assets: new SqliteAssetRepository(handle.db),
  };
}

async function aMap(r: ReturnType<typeof repos>, n = 1) {
  if (!(await r.dungeons.findById('dungeon-1')))
    await r.dungeons.insert(createDungeon({ id: 'dungeon-1', name: 'Keep', position: 0 }, now));
  const asset: Asset = {
    id: `asset-${n}`,
    fileName: 'map',
    mimeType: 'image/png',
    type: 'IMAGE',
    sizeBytes: 1,
    storageKey: `images/asset-${n}.png`,
    checksum: `sum-${n}`.padEnd(64, '0'),
    width: 1400,
    height: 1050,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
  await r.assets.insert(asset);
  const map = createImageMap(
    {
      id: `map-${n}`,
      dungeonId: 'dungeon-1',
      position: n,
      name: `Map ${n}`,
      assetId: asset.id,
      width: 1400,
      height: 1050,
    },
    now,
  );
  await r.maps.insert(map);
  return map;
}

const instance = (n: number, patch: Partial<TokenInstance> = {}): TokenInstance => ({
  id: `inst-${n}`,
  definitionId: 'def-goblin',
  mapId: 'map-1',
  number: n,
  column: n,
  row: 0,
  hidden: false,
  createdAt: now.toISOString(),
  updatedAt: now.toISOString(),
  ...patch,
});

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'innboard-tokens-'));
  handle = openDatabase(join(dir, 'campaign.sqlite'));
  runCampaignMigrations(handle);
});

afterEach(() => {
  handle.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('characters and their tokens', () => {
  it('round-trips a character, its PC definition and a placement, with ISO timestamps', async () => {
    const r = repos();
    const mira = createCharacter({ id: 'char-1', name: 'Mira' }, now);
    await r.characters.insert(mira);
    const definition = createPcDefinition({ id: 'def-mira', character: mira, colorIndex: 0 }, now);
    await r.definitions.insert(definition);
    await aMap(r);
    const placement = instance(1, { id: 'inst-mira', definitionId: 'def-mira', column: 4, row: 5 });
    await r.instances.insert(placement);

    expect(await r.characters.findById('char-1')).toEqual(mira);
    expect(await r.definitions.findByCharacterId('char-1')).toEqual(definition);
    expect(await r.instances.findById('inst-mira')).toEqual(placement);
    expect((await r.characters.findById('char-1'))?.createdAt).toBe('2026-11-24T10:00:00.456Z');
  });

  it('deleting a character takes its token and its placements, (the phone that held it is freed by the service: it lives in another database)', async () => {
    const r = repos();
    const mira = createCharacter({ id: 'char-1', name: 'Mira' }, now);
    await r.characters.insert(mira);
    await r.definitions.insert(
      createPcDefinition({ id: 'def-mira', character: mira, colorIndex: 0 }, now),
    );
    await aMap(r);
    await r.instances.insert(instance(1, { id: 'inst-mira', definitionId: 'def-mira' }));

    await r.characters.delete('char-1');

    expect(await r.definitions.list()).toEqual([]);
    expect(await r.instances.list()).toEqual([]);
  });

  it('refuses a second token definition for the same character', async () => {
    const r = repos();
    const mira = createCharacter({ id: 'char-1', name: 'Mira' }, now);
    await r.characters.insert(mira);
    await r.definitions.insert(
      createPcDefinition({ id: 'def-a', character: mira, colorIndex: 0 }, now),
    );
    await expect(
      r.definitions.insert(
        createPcDefinition({ id: 'def-b', character: mira, colorIndex: 1 }, now),
      ),
    ).rejects.toThrow(/UNIQUE/);
  });
});

describe('numbered instances', () => {
  async function goblinWithMap() {
    const r = repos();
    await r.definitions.insert(createDefinition({ id: 'def-goblin', name: 'Goblin' }, now));
    await aMap(r);
    return r;
  }

  it('keeps four goblins as one definition and four rows', async () => {
    const r = await goblinWithMap();
    for (const n of [1, 2, 3, 4]) await r.instances.insert(instance(n));
    expect(await r.definitions.list()).toHaveLength(1);
    expect(await r.instances.countOnMap('map-1')).toBe(4);
    expect(await r.instances.countOnMapForDefinition('map-1', 'def-goblin')).toBe(4);
    expect((await r.instances.listForMap('map-1')).map((i) => i.number)).toEqual([1, 2, 3, 4]);
  });

  it('refuses two instances with the same number for one definition', async () => {
    const r = await goblinWithMap();
    await r.instances.insert(instance(1));
    await expect(r.instances.insert(instance(1, { id: 'inst-other' }))).rejects.toThrow(/UNIQUE/);
  });

  it('refuses a square below zero and a number below one', async () => {
    const r = await goblinWithMap();
    await expect(r.instances.insert(instance(1, { column: -1 }))).rejects.toThrow(/CHECK/);
    await expect(r.instances.insert(instance(0))).rejects.toThrow(/CHECK/);
  });

  it('deleting a definition deletes its instances, and deleting a map deletes the ones on it', async () => {
    const r = await goblinWithMap();
    await aMap(r, 2);
    await r.instances.insert(instance(1));
    await r.instances.insert(instance(2, { mapId: 'map-2' }));

    await r.maps.delete('map-2');
    expect((await r.instances.list()).map((i) => i.id)).toEqual(['inst-1']);

    await r.definitions.delete('def-goblin');
    expect(await r.instances.list()).toEqual([]);
  });

  it('refuses an instance of a definition or a map that does not exist', async () => {
    const r = await goblinWithMap();
    await expect(r.instances.insert(instance(1, { definitionId: 'nope' }))).rejects.toThrow(
      /FOREIGN KEY/,
    );
    await expect(r.instances.insert(instance(1, { mapId: 'nope' }))).rejects.toThrow(/FOREIGN KEY/);
  });
});

describe('a phone holding a character (DOMAIN_MODEL §21.2a)', () => {
  const hold = (n: number, characterId = 'char-1') => ({ characterId, deviceId: `dev-${n}` });

  it('the database lets only ONE phone hold a character: the second gets CHARACTER_TAKEN and nothing changes', async () => {
    const r = repos();
    await r.characters.insert(createCharacter({ id: 'char-1', name: 'Mira' }, now));
    await r.holds.set(hold(1));

    const error = await r.holds.set(hold(2)).then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).code).toBe('CHARACTER_TAKEN');
    expect(await r.holds.list()).toEqual([hold(1)]);
  });

  it('a phone holds one character per campaign: another claim replaces its earlier hold', async () => {
    const r = repos();
    await r.characters.insert(createCharacter({ id: 'char-1', name: 'Mira' }, now));
    await r.characters.insert(createCharacter({ id: 'char-2', name: 'Bran' }, now));
    await r.holds.set(hold(1, 'char-1'));
    await r.holds.set(hold(1, 'char-2'));
    expect(await r.holds.list()).toEqual([hold(1, 'char-2')]);
    expect(await r.holds.findByCharacter('char-1')).toBeNull();
    expect((await r.holds.findByDevice('dev-1'))?.characterId).toBe('char-2');
  });

  it('claiming the character it already holds is harmless', async () => {
    const r = repos();
    await r.characters.insert(createCharacter({ id: 'char-1', name: 'Mira' }, now));
    await r.holds.set(hold(1));
    await r.holds.set(hold(1));
    expect(await r.holds.list()).toEqual([hold(1)]);
  });

  it('is deleted with its character, and a phone can let go (idempotently)', async () => {
    const r = repos();
    await r.characters.insert(createCharacter({ id: 'char-1', name: 'Mira' }, now));
    await r.characters.insert(createCharacter({ id: 'char-2', name: 'Bran' }, now));
    await r.holds.set(hold(1, 'char-1'));
    await r.holds.set(hold(2, 'char-2'));
    await r.characters.delete('char-1');
    expect(await r.holds.list()).toEqual([hold(2, 'char-2')]);
    await r.holds.clearDevice('dev-2');
    await r.holds.clearDevice('dev-2');
    expect(await r.holds.list()).toEqual([]);
  });

  it('refuses a hold on a character that does not exist', async () => {
    const r = repos();
    await expect(r.holds.set(hold(1, 'nope'))).rejects.toThrow(/FOREIGN KEY/);
  });
});
