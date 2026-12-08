import { beforeEach, describe, expect, it } from 'vitest';
import { DomainError, type Device, type TokenActor } from '@innboard/domain';
import { expectNoSecret, pngHeaderOnly } from '@innboard/test-utils';
import { AssetService } from '../src/asset-service.js';
import { CharacterService } from '../src/character-service.js';
import { charactersModule } from '../src/characters-module.js';
import type { CharacterHold, CharacterHoldRepository } from '../src/character-holds.js';
import { DeviceService } from '../src/device-service.js';
import { JoinTokenService } from '../src/join-token-service.js';
import { MapService } from '../src/map-service.js';
import { SnapshotService } from '../src/snapshot.js';
import { StateBus } from '../src/state-bus.js';
import { TokenService } from '../src/token-service.js';
import { tokensModule } from '../src/tokens-module.js';
import {
  FakeClock,
  FakeSecrets,
  InMemoryCharacterHoldRepository,
  InMemoryDeviceRepository,
  inMemoryCampaign,
  InMemoryMapStore,
  SequentialIds,
} from './support/fakes.js';

async function failure(run: () => Promise<unknown>): Promise<DomainError> {
  try {
    await run();
  } catch (error) {
    if (error instanceof DomainError) return error;
    throw error;
  }
  throw new Error('expected a DomainError');
}

/** A header-only PNG of this size; `tail` makes two pictures of one size differ, so they are two assets. */
const image = (width: number, height: number, tail = 0) => {
  const base = pngHeaderOnly(width, height);
  const out = new Uint8Array(base.length + tail);
  out.set(base);
  for (let i = 0; i < tail; i++) out[base.length + i] = i + 1;
  return out;
};

/** A 1400 x 1050 map with the starting 70 px grid is 20 columns by 15 rows. */
async function setup(holds?: CharacterHoldRepository) {
  const deviceRepository = new InMemoryDeviceRepository();
  const store = new InMemoryMapStore();
  const bus = new StateBus();
  const ids = new SequentialIds();
  const clock = new FakeClock();
  const secrets = new FakeSecrets();
  const joinTokens = new JoinTokenService({ clock, secrets });
  const campaign = inMemoryCampaign(store, { holds });
  const devices = new DeviceService({
    devices: deviceRepository,
    campaign,
    secrets,
    ids,
    clock,
    bus,
    tokens: joinTokens,
  });
  const assets = new AssetService({ campaign, secrets, ids, clock });
  const characters = new CharacterService({
    campaign,
    assets,
    portraits: { square: async (bytes) => bytes },
    ids,
    clock,
    bus,
  });
  const maps = new MapService({
    campaign,
    assets,
    ids,
    clock,
    bus,
  });
  const tokens = new TokenService({ campaign, ids, clock, bus });
  const snapshots = new SnapshotService(
    [tokensModule({ campaign }), charactersModule({ campaign, devices: deviceRepository })],
    bus,
  );
  const dungeon = await maps.createDungeon('Crypt');
  const map = await maps.createMapFromImage({
    bytes: image(1400, 1050),
    name: 'Crypt map 1',
    dungeonId: dungeon.id,
  });

  /** An assigned device of some class, as the GM would have set it up. */
  const joinAs = async (deviceClass: 'PLAYER' | 'INTERACTIVE' | 'DISPLAY'): Promise<Device> => {
    const { device } = await devices.join(undefined, 'Mozilla/5.0 (iPhone) Safari');
    return devices.assign(device.id, deviceClass);
  };
  const actorOf = async (device: Device): Promise<TokenActor> => {
    const fresh = (await deviceRepository.findById(device.id))!;
    return {
      kind: 'DEVICE',
      deviceClass: fresh.deviceClass!,
      characterId: await devices.heldCharacter(device.id),
    };
  };
  return {
    store,
    bus,
    clock,
    joinTokens,
    devices,
    characters,
    maps,
    tokens,
    snapshots,
    map,
    dungeon,
    joinAs,
    actorOf,
    view: async (viewer: Parameters<SnapshotService['project']>[1]) =>
      snapshots.project(await snapshots.load(), viewer, 'gm').modules,
  };
}
type World = Awaited<ReturnType<typeof setup>>;

describe('CharacterService', () => {
  let w: World;
  beforeEach(async () => (w = await setup()));

  it('makes a character together with its token, named after it and coloured', async () => {
    const mira = await w.characters.create('  Mira ');
    expect(mira.name).toBe('Mira');
    const definition = await w.store.definitionRepository.findByCharacterId(mira.id);
    expect(definition).toMatchObject({ name: 'Mira', glyph: 'M', characterId: mira.id });
    const second = await w.characters.create('Bran');
    const other = await w.store.definitionRepository.findByCharacterId(second.id);
    expect(other?.color).not.toBe(definition?.color);
  });

  it('never gives a new character the colour of one that is still there, even after a deletion', async () => {
    const colorOf = async (id: string) =>
      (await w.store.definitionRepository.findByCharacterId(id))!.color;
    const a = await w.characters.create('A');
    const b = await w.characters.create('B');
    const c = await w.characters.create('C');
    await w.characters.delete(b.id);
    const d = await w.characters.create('D');
    const colors = [await colorOf(a.id), await colorOf(c.id), await colorOf(d.id)];
    expect(new Set(colors).size).toBe(3);
  });

  it('renames the token with the character', async () => {
    const mira = await w.characters.create('Mira');
    await w.characters.rename(mira.id, 'Mirabel');
    expect((await w.store.definitionRepository.findByCharacterId(mira.id))?.name).toBe('Mirabel');
  });

  it('refuses an empty name and a twenty-first character, changing nothing', async () => {
    expect((await failure(() => w.characters.create('   '))).code).toBe('VALIDATION_ERROR');
    for (let i = 0; i < 20; i++) await w.characters.create(`PC ${i}`);
    expect((await failure(() => w.characters.create('One too many'))).details[0]?.code).toBe(
      'TOO_MANY_CHARACTERS',
    );
    expect(w.store.characters.size).toBe(20);
    expect(w.store.definitions.size).toBe(20);
  });

  it('deleting a character removes its token and placements and frees the phone that held it', async () => {
    const mira = await w.characters.create('Mira');
    const definition = (await w.store.definitionRepository.findByCharacterId(mira.id))!;
    await w.tokens.place(w.map.id, { definitionId: definition.id, column: 1, row: 1 });
    const phone = await w.joinAs('PLAYER');
    await w.devices.claimCharacter(phone.id, mira.id);

    await w.characters.delete(mira.id);

    expect(w.store.definitions.size).toBe(0);
    expect(w.store.instances.size).toBe(0);
    expect((await w.store.characterRepository.list()).length).toBe(0);
    expect(await w.devices.heldCharacter(phone.id)).toBeNull();
  });
});

describe('a phone and its character', () => {
  let w: World;
  beforeEach(async () => (w = await setup()));

  it('is claimed by one phone only: a second claim is CHARACTER_TAKEN and changes nothing', async () => {
    const mira = await w.characters.create('Mira');
    const first = await w.joinAs('PLAYER');
    const second = await w.joinAs('PLAYER');
    await w.devices.claimCharacter(first.id, mira.id);

    expect((await failure(() => w.devices.claimCharacter(second.id, mira.id))).code).toBe(
      'CHARACTER_TAKEN',
    );
    expect(await w.devices.heldCharacter(first.id)).toBe(mira.id);
    expect(await w.devices.heldCharacter(second.id)).toBeNull();
  });

  it('the service refuses a second holder by itself, even when the store would not', async () => {
    // The real database also has a unique key; this store has none, so only the service can say no.
    class LaxHoldRepository extends InMemoryCharacterHoldRepository {
      override async set(hold: CharacterHold): Promise<void> {
        this.rows.set(hold.characterId, hold.deviceId);
      }
    }
    const lax = await setup(new LaxHoldRepository());
    const mira = await lax.characters.create('Mira');
    const first = await lax.joinAs('PLAYER');
    const second = await lax.joinAs('PLAYER');
    await lax.devices.claimCharacter(first.id, mira.id);
    expect((await failure(() => lax.devices.claimCharacter(second.id, mira.id))).code).toBe(
      'CHARACTER_TAKEN',
    );
    const { device: waiting } = await lax.devices.join(undefined, 'Mozilla/5.0 (iPhone)');
    const { token } = lax.joinTokens.createCharacterToken(mira.id);
    expect((await failure(() => lax.devices.redeemJoinToken(waiting, token))).code).toBe(
      'CHARACTER_TAKEN',
    );
  });

  it('claiming the same character twice from the same phone is harmless; switching frees the old one', async () => {
    const mira = await w.characters.create('Mira');
    const bran = await w.characters.create('Bran');
    const phone = await w.joinAs('PLAYER');
    const other = await w.joinAs('PLAYER');
    await w.devices.claimCharacter(phone.id, mira.id);
    await w.devices.claimCharacter(phone.id, mira.id);
    await w.devices.claimCharacter(phone.id, bran.id);
    // Mira is free for someone else now.
    await expect(w.devices.claimCharacter(other.id, mira.id)).resolves.toBeDefined();
  });

  it('cannot be held by a tablet, a TV or a waiting device', async () => {
    const mira = await w.characters.create('Mira');
    const tablet = await w.joinAs('INTERACTIVE');
    expect((await failure(() => w.devices.claimCharacter(tablet.id, mira.id))).code).toBe(
      'BUSINESS_RULE_VIOLATION',
    );
    const { device: waiting } = await w.devices.join(undefined, 'Mozilla/5.0 (iPhone)');
    expect((await failure(() => w.devices.claimCharacter(waiting.id, mira.id))).code).toBe(
      'BUSINESS_RULE_VIOLATION',
    );
  });

  it('an unknown character is NOT_FOUND', async () => {
    const phone = await w.joinAs('PLAYER');
    expect((await failure(() => w.devices.claimCharacter(phone.id, 'nope'))).code).toBe(
      'NOT_FOUND',
    );
  });

  it('is released by the phone, and by the GM disconnecting it', async () => {
    const mira = await w.characters.create('Mira');
    const phone = await w.joinAs('PLAYER');
    await w.devices.claimCharacter(phone.id, mira.id);
    await w.devices.releaseCharacter(phone.id);
    expect(await w.devices.heldCharacter(phone.id)).toBeNull();

    await w.devices.claimCharacter(phone.id, mira.id);
    await w.devices.revoke(phone.id);
    const another = await w.joinAs('PLAYER');
    await expect(w.devices.claimCharacter(another.id, mira.id)).resolves.toBeDefined();
  });

  it('commits once per change, and not at all for a release that changes nothing', async () => {
    const mira = await w.characters.create('Mira');
    const phone = await w.joinAs('PLAYER');
    const before = w.bus.revision;
    await w.devices.releaseCharacter(phone.id);
    expect(w.bus.revision).toBe(before);
    await w.devices.claimCharacter(phone.id, mira.id);
    expect(w.bus.revision).toBe(before + 1);
  });
});

describe('a character QR code', () => {
  let w: World;
  beforeEach(async () => (w = await setup()));

  it('turns a waiting device into a phone holding that character, once', async () => {
    const mira = await w.characters.create('Mira');
    const { token } = w.joinTokens.createCharacterToken(mira.id);
    const { device } = await w.devices.join(undefined, 'Mozilla/5.0 (iPhone)');

    const redeemed = await w.devices.redeemJoinToken(device, token);
    expect(redeemed).toMatchObject({ deviceClass: 'PLAYER', status: 'ASSIGNED' });
    expect(await w.devices.heldCharacter(device.id)).toBe(mira.id);

    const { device: second } = await w.devices.join(undefined, 'Mozilla/5.0 (iPhone)');
    expect((await failure(() => w.devices.redeemJoinToken(second, token))).code).toBe(
      'JOIN_TOKEN_INVALID',
    );
  });

  it('a new code replaces the previous one for the same character', async () => {
    const mira = await w.characters.create('Mira');
    const old = w.joinTokens.createCharacterToken(mira.id).token;
    w.joinTokens.createCharacterToken(mira.id);
    const { device } = await w.devices.join(undefined, 'Mozilla/5.0 (iPhone)');
    expect((await failure(() => w.devices.redeemJoinToken(device, old))).code).toBe(
      'JOIN_TOKEN_INVALID',
    );
  });

  it('expires on its own', async () => {
    const mira = await w.characters.create('Mira');
    const { token } = w.joinTokens.createCharacterToken(mira.id);
    w.clock.advance(5 * 60_000 + 1);
    const { device } = await w.devices.join(undefined, 'Mozilla/5.0 (iPhone)');
    expect((await failure(() => w.devices.redeemJoinToken(device, token))).code).toBe(
      'JOIN_TOKEN_INVALID',
    );
  });

  it('answers CHARACTER_TAKEN when the character is already held, and is not spent by that', async () => {
    const mira = await w.characters.create('Mira');
    const holder = await w.joinAs('PLAYER');
    await w.devices.claimCharacter(holder.id, mira.id);
    const { token } = w.joinTokens.createCharacterToken(mira.id);
    const { device } = await w.devices.join(undefined, 'Mozilla/5.0 (iPhone)');

    expect((await failure(() => w.devices.redeemJoinToken(device, token))).code).toBe(
      'CHARACTER_TAKEN',
    );
    await w.devices.releaseCharacter(holder.id);
    await expect(w.devices.redeemJoinToken(device, token)).resolves.toMatchObject({
      deviceClass: 'PLAYER',
    });
    expect(await w.devices.heldCharacter(device.id)).toBe(mira.id);
  });

  it('a wrong guess spends nothing', async () => {
    const mira = await w.characters.create('Mira');
    const { token } = w.joinTokens.createCharacterToken(mira.id);
    const { device } = await w.devices.join(undefined, 'Mozilla/5.0 (iPhone)');
    await failure(() => w.devices.redeemJoinToken(device, 'guess'));
    await expect(w.devices.redeemJoinToken(device, token)).resolves.toBeDefined();
  });
});

describe('TokenService: definitions and instances', () => {
  let w: World;
  beforeEach(async () => (w = await setup()));

  it('four goblins are ONE definition and four numbered instances', async () => {
    const goblin = await w.tokens.createDefinition({ name: 'Goblin' });
    const placed = await w.tokens.place(w.map.id, {
      definitionId: goblin.id,
      column: 2,
      row: 2,
      count: 4,
    });
    expect(placed.map((i) => i.number)).toEqual([1, 2, 3, 4]);
    expect(w.store.definitions.size).toBe(1);
    expect(w.store.instances.size).toBe(4);
  });

  it('never reuses a number after an instance is deleted', async () => {
    const goblin = await w.tokens.createDefinition({ name: 'Goblin' });
    const [first, second] = await w.tokens.place(w.map.id, {
      definitionId: goblin.id,
      column: 0,
      row: 0,
      count: 2,
    });
    await w.tokens.deleteInstance(second!.id);
    const [again] = await w.tokens.place(w.map.id, { definitionId: goblin.id, column: 5, row: 5 });
    expect(first?.number).toBe(1);
    expect(again?.number).toBe(3);
  });

  it('places nothing when the request does not fit the grid, and spends no numbers', async () => {
    const goblin = await w.tokens.createDefinition({ name: 'Goblin' });
    const before = w.bus.revision;
    const error = await failure(() =>
      w.tokens.place(w.map.id, { definitionId: goblin.id, column: 19, row: 14, count: 2 }),
    );
    expect(error.details[0]?.code).toBe('OUTSIDE_GRID');
    expect(w.store.instances.size).toBe(0);
    expect((await w.store.definitionRepository.findById(goblin.id))?.nextNumber).toBe(1);
    expect(w.bus.revision).toBe(before);
  });

  it('limits a map to 200 tokens', async () => {
    const rat = await w.tokens.createDefinition({ name: 'Rat' });
    for (let i = 0; i < 10; i++)
      await w.tokens.place(w.map.id, { definitionId: rat.id, column: 0, row: i, count: 20 });
    expect(
      (await failure(() => w.tokens.place(w.map.id, { definitionId: rat.id, column: 0, row: 0 })))
        .details[0]?.code,
    ).toBe('TOO_MANY_TOKENS');
  });

  it('a player character is placed once per map, and its definition is only deleted with it', async () => {
    const mira = await w.characters.create('Mira');
    const definition = (await w.store.definitionRepository.findByCharacterId(mira.id))!;
    await w.tokens.place(w.map.id, { definitionId: definition.id, column: 1, row: 1 });
    expect(
      (
        await failure(() =>
          w.tokens.place(w.map.id, { definitionId: definition.id, column: 2, row: 2 }),
        )
      ).details[0]?.code,
    ).toBe('PC_ALREADY_PLACED');
    expect((await failure(() => w.tokens.deleteDefinition(definition.id))).details[0]?.code).toBe(
      'IS_PLAYER_CHARACTER',
    );
  });

  it('deleting a definition deletes its instances', async () => {
    const goblin = await w.tokens.createDefinition({ name: 'Goblin' });
    await w.tokens.place(w.map.id, { definitionId: goblin.id, column: 0, row: 0, count: 3 });
    await w.tokens.deleteDefinition(goblin.id);
    expect(w.store.instances.size).toBe(0);
  });

  it('hides and shows an instance, and the GM can move one anywhere in the grid', async () => {
    const goblin = await w.tokens.createDefinition({ name: 'Goblin' });
    const [one] = await w.tokens.place(w.map.id, { definitionId: goblin.id, column: 0, row: 0 });
    expect((await w.tokens.updateInstance(one!.id, { hidden: true })).hidden).toBe(true);
    expect(await w.tokens.updateInstance(one!.id, { column: 19, row: 14 })).toMatchObject({
      column: 19,
      row: 14,
    });
    expect(
      (await failure(() => w.tokens.updateInstance(one!.id, { column: 20 }))).details[0]?.code,
    ).toBe('OUTSIDE_GRID');
  });

  it('recalibrating the grid pulls tokens that fall outside into it', async () => {
    const goblin = await w.tokens.createDefinition({ name: 'Goblin' });
    const [far] = await w.tokens.place(w.map.id, { definitionId: goblin.id, column: 19, row: 14 });
    await w.maps.updateMap(w.map.id, { grid: { cellSize: 140 } });
    const moved = await w.store.instanceRepository.findById(far!.id);
    // 1400 x 1050 in 140 px squares is 10 columns by 7 rows: the last square is (9, 6).
    expect(moved).toMatchObject({ column: 9, row: 6 });
  });

  it('deleting a map deletes its tokens', async () => {
    const other = await w.maps.createMapFromImage({
      bytes: image(800, 600, 1),
      name: 'Second map',
      dungeonId: w.dungeon.id,
    });
    const goblin = await w.tokens.createDefinition({ name: 'Goblin' });
    await w.tokens.place(other.id, { definitionId: goblin.id, column: 0, row: 0, count: 2 });
    await w.maps.deleteMap(other.id);
    expect(w.store.instances.size).toBe(0);
  });
});

describe('TokenService.move: the rule that a phone moves only its own token', () => {
  let w: World;
  let mira: { id: string };
  let miraToken: string;
  let goblinToken: string;
  let hiddenToken: string;
  beforeEach(async () => {
    w = await setup();
    mira = await w.characters.create('Mira');
    const definition = (await w.store.definitionRepository.findByCharacterId(mira.id))!;
    miraToken = (
      await w.tokens.place(w.map.id, { definitionId: definition.id, column: 1, row: 1 })
    )[0]!.id;
    const goblin = await w.tokens.createDefinition({ name: 'Goblin' });
    goblinToken = (
      await w.tokens.place(w.map.id, { definitionId: goblin.id, column: 5, row: 5 })
    )[0]!.id;
    const lich = await w.tokens.createDefinition({ name: 'Skeleton king' });
    hiddenToken = (
      await w.tokens.place(w.map.id, { definitionId: lich.id, column: 8, row: 8, hidden: true })
    )[0]!.id;
  });

  const at = async (id: string) => {
    const { column, row } = (await w.store.instanceRepository.findById(id))!;
    return [column, row];
  };

  it("lets the phone that holds Mira move Mira's token", async () => {
    const phone = await w.joinAs('PLAYER');
    await w.devices.claimCharacter(phone.id, mira.id);
    await w.tokens.move(await w.actorOf(phone), miraToken, { column: 3, row: 4 });
    expect(await at(miraToken)).toEqual([3, 4]);
  });

  it('refuses the same phone any other visible token, and leaves it where it was', async () => {
    const phone = await w.joinAs('PLAYER');
    await w.devices.claimCharacter(phone.id, mira.id);
    const before = w.bus.revision;
    const error = await failure(async () =>
      w.tokens.move(await w.actorOf(phone), goblinToken, { column: 0, row: 0 }),
    );
    expect(error.code).toBe('FORBIDDEN');
    expect(await at(goblinToken)).toEqual([5, 5]);
    expect(w.bus.revision).toBe(before);
  });

  it('refuses a phone that holds nobody, and a phone that holds someone else', async () => {
    const bran = await w.characters.create('Bran');
    const holdsNothing = await w.joinAs('PLAYER');
    const holdsBran = await w.joinAs('PLAYER');
    await w.devices.claimCharacter(holdsBran.id, bran.id);
    for (const phone of [holdsNothing, holdsBran]) {
      const error = await failure(async () =>
        w.tokens.move(await w.actorOf(phone), miraToken, { column: 0, row: 0 }),
      );
      expect(error.code).toBe('FORBIDDEN');
    }
    expect(await at(miraToken)).toEqual([1, 1]);
  });

  it('the character of the move comes from the session: there is no field in the request to forge', async () => {
    const impostor = await w.joinAs('PLAYER');
    const actor = await w.actorOf(impostor);
    expect(actor).toEqual({ kind: 'DEVICE', deviceClass: 'PLAYER', characterId: null });
    expect((await failure(() => w.tokens.move(actor, miraToken, { column: 0, row: 0 }))).code).toBe(
      'FORBIDDEN',
    );
  });

  it('lets the tablet drag a PC and no other visible token, and gives a hidden one the same answer as a missing one', async () => {
    const tablet = await w.joinAs('INTERACTIVE');
    const actor = await w.actorOf(tablet);
    await w.tokens.move(actor, miraToken, { column: 2, row: 2 });
    expect(await at(miraToken)).toEqual([2, 2]);
    const before = w.bus.revision;
    expect(
      (await failure(() => w.tokens.move(actor, goblinToken, { column: 6, row: 6 }))).code,
    ).toBe('FORBIDDEN');
    expect(await at(goblinToken)).toEqual([5, 5]);
    expect(w.bus.revision).toBe(before);

    const hidden = await failure(() => w.tokens.move(actor, hiddenToken, { column: 0, row: 0 }));
    const missing = await failure(() =>
      w.tokens.move(actor, 'no-such-token', { column: 0, row: 0 }),
    );
    expect(hidden.code).toBe('NOT_FOUND');
    expect([hidden.code, hidden.message, hidden.details]).toEqual([
      missing.code,
      missing.message,
      missing.details,
    ]);
    expect(await at(hiddenToken)).toEqual([8, 8]);
  });

  it('refuses a TV the same way for a real token, a hidden one and a missing one', async () => {
    const tv = await w.actorOf(await w.joinAs('DISPLAY'));
    const answers = await Promise.all(
      [goblinToken, hiddenToken, 'no-such-token'].map(async (id) => {
        const error = await failure(() => w.tokens.move(tv, id, { column: 0, row: 0 }));
        return [error.code, error.message, error.details];
      }),
    );
    expect(answers[0]?.[0]).toBe('FORBIDDEN');
    expect(new Set(answers.map((a) => JSON.stringify(a))).size).toBe(1);
  });

  it('does not let a non-GM move a token on a map the table is not showing', async () => {
    const second = await w.maps.createMapFromImage({
      bytes: image(800, 600, 2),
      name: 'Second map',
      dungeonId: w.dungeon.id,
    });
    const rat = await w.tokens.createDefinition({ name: 'Rat' });
    const [onSecond] = await w.tokens.place(second.id, { definitionId: rat.id, column: 0, row: 0 });
    const tablet = await w.actorOf(await w.joinAs('INTERACTIVE'));
    expect(
      (await failure(() => w.tokens.move(tablet, onSecond!.id, { column: 1, row: 1 }))).code,
    ).toBe('NOT_FOUND');
    await w.tokens.move({ kind: 'GM' }, onSecond!.id, { column: 1, row: 1 });
  });

  it('refuses a square outside the grid and one that is not a whole number', async () => {
    const tablet = await w.actorOf(await w.joinAs('INTERACTIVE'));
    expect(
      (await failure(() => w.tokens.move(tablet, miraToken, { column: 20, row: 0 }))).details[0]
        ?.code,
    ).toBe('OUTSIDE_GRID');
    expect(
      (await failure(() => w.tokens.move(tablet, miraToken, { column: 1.5, row: 0 }))).code,
    ).toBe('VALIDATION_ERROR');
    expect(await at(miraToken)).toEqual([1, 1]);
  });

  it('announces nothing for a drop on the square it already stands on', async () => {
    const tablet = await w.actorOf(await w.joinAs('INTERACTIVE'));
    const before = w.bus.revision;
    await w.tokens.move(tablet, miraToken, { column: 1, row: 1 });
    expect(w.bus.revision).toBe(before);
  });
});

describe('what each viewer receives', () => {
  let w: World;
  beforeEach(async () => (w = await setup()));

  it('the GM sees every definition, every instance and who holds which character', async () => {
    const mira = await w.characters.create('Mira');
    const phone = await w.joinAs('PLAYER');
    await w.devices.claimCharacter(phone.id, mira.id);
    const lich = await w.tokens.createDefinition({ name: 'Skeleton king' });
    await w.tokens.place(w.map.id, { definitionId: lich.id, column: 4, row: 4, hidden: true });

    const modules = await w.view({ kind: 'GM' });
    expect(modules.tokens).toMatchObject({
      definitions: [{ name: 'Mira' }, { name: 'Skeleton king', placed: 1 }],
      instances: [{ label: 'Skeleton king 1', hidden: true }],
    });
    expect(modules.characters).toMatchObject({
      characters: [{ name: 'Mira', heldBy: { deviceId: phone.id } }],
    });
  });

  it('a tablet, a TV and a phone see the visible tokens on the active map, and only those', async () => {
    const mira = await w.characters.create('Mira');
    const miraDefinition = (await w.store.definitionRepository.findByCharacterId(mira.id))!;
    await w.tokens.place(w.map.id, { definitionId: miraDefinition.id, column: 1, row: 1 });
    const goblin = await w.tokens.createDefinition({ name: 'Goblin' });
    await w.tokens.place(w.map.id, { definitionId: goblin.id, column: 5, row: 5, count: 2 });
    const lich = await w.tokens.createDefinition({ name: 'Skeleton king' });
    await w.tokens.place(w.map.id, { definitionId: lich.id, column: 9, row: 9, hidden: true });
    const phone = await w.joinAs('PLAYER');
    await w.devices.claimCharacter(phone.id, mira.id);
    const tablet = await w.joinAs('INTERACTIVE');
    const tv = await w.joinAs('DISPLAY');

    const seen = async (device: Device) =>
      w.view({ kind: 'DEVICE', deviceClass: device.deviceClass!, deviceId: device.id });
    const onPhone = (await seen(phone)).tokens as {
      tokens: Array<{ label: string; own: boolean }>;
    };
    expect(onPhone.tokens.map((t) => [t.label, t.own])).toEqual([
      ['Mira', true],
      ['Goblin 1', false],
      ['Goblin 2', false],
    ]);
    const onTablet = (await seen(tablet)).tokens as { tokens: Array<{ own: boolean }> };
    expect(onTablet.tokens).toHaveLength(3);
    expect(onTablet.tokens.some((t) => t.own)).toBe(false);
    expect(((await seen(tv)).tokens as { tokens: unknown[] }).tokens).toHaveLength(3);
  });

  it('numbers only the visible copies, so a number never says how many are hidden', async () => {
    const goblin = await w.tokens.createDefinition({ name: 'Goblin' });
    const placed = await w.tokens.place(w.map.id, {
      definitionId: goblin.id,
      column: 2,
      row: 2,
      count: 4,
    });
    // Goblins 1, 2 and 4 stay hidden; only Goblin 3 is on show.
    for (const token of placed) {
      if (token.number !== 3) await w.tokens.updateInstance(token.id, { hidden: true });
    }
    const tablet = await w.joinAs('INTERACTIVE');
    const labels = async () =>
      (
        (await w.view({ kind: 'DEVICE', deviceClass: 'INTERACTIVE', deviceId: tablet.id }))
          .tokens as { tokens: Array<{ label: string }> }
      ).tokens.map((t) => t.label);

    expect(await labels()).toEqual(['Goblin 1']);

    // Revealing Goblin 1 gives two visible copies: they are numbered 1 and 2 on the table.
    await w.tokens.updateInstance(placed[0]!.id, { hidden: false });
    expect(await labels()).toEqual(['Goblin 1', 'Goblin 2']);

    // The GM still sees the stable numbers.
    const gm = (await w.view({ kind: 'GM' })).tokens as { instances: Array<{ label: string }> };
    expect(gm.instances.map((i) => i.label)).toEqual([
      'Goblin 1',
      'Goblin 2',
      'Goblin 3',
      'Goblin 4',
    ]);
  });

  it('shows a phone the characters with a taken flag, and which is its own, never by whom', async () => {
    const mira = await w.characters.create('Mira');
    await w.characters.create('Bran');
    const a = await w.joinAs('PLAYER');
    const b = await w.joinAs('PLAYER');
    await w.devices.claimCharacter(a.id, mira.id);

    const forB = (await w.view({ kind: 'DEVICE', deviceClass: 'PLAYER', deviceId: b.id }))
      .characters;
    expect(forB).toEqual({
      characters: [
        { id: mira.id, name: 'Mira', taken: true, portrait: null },
        { id: expect.any(String), name: 'Bran', taken: false, portrait: null },
      ],
      ownCharacterId: null,
    });
    const forA = (await w.view({ kind: 'DEVICE', deviceClass: 'PLAYER', deviceId: a.id }))
      .characters as { ownCharacterId: string };
    expect(forA.ownCharacterId).toBe(mira.id);
  });

  it("tells the screens the name under each PC's token, and no name for any other token or a phone", async () => {
    const mira = await w.characters.create('Mira');
    const miraDefinition = (await w.store.definitionRepository.findByCharacterId(mira.id))!;
    await w.tokens.place(w.map.id, { definitionId: miraDefinition.id, column: 1, row: 1 });
    const goblin = await w.tokens.createDefinition({ name: 'Goblin' });
    await w.tokens.place(w.map.id, { definitionId: goblin.id, column: 5, row: 5 });
    const named = async (deviceClass: 'INTERACTIVE' | 'DISPLAY' | 'PLAYER') =>
      (
        (await w.view({ kind: 'DEVICE', deviceClass, deviceId: 'x' })).tokens as {
          tokens: Array<{ label: string; name?: string }>;
        }
      ).tokens.map((t) => [t.label, 'name' in t ? t.name : 'no name']);

    // A TV's NPC label is the bare number: its name is the GM's to switch on.
    expect(await named('DISPLAY')).toEqual([
      ['Mira', 'Mira'],
      ['1', 'no name'],
    ]);
    expect(await named('INTERACTIVE')).toEqual([
      ['Mira', 'Mira'],
      ['Goblin 1', 'no name'],
    ]);
    expect(await named('PLAYER')).toEqual([
      ['Mira', 'no name'],
      ['Goblin 1', 'no name'],
    ]);
  });

  it('tells the tablet which tokens it may move, the PCs only, and tells nobody else', async () => {
    const mira = await w.characters.create('Mira');
    const miraDefinition = (await w.store.definitionRepository.findByCharacterId(mira.id))!;
    await w.tokens.place(w.map.id, { definitionId: miraDefinition.id, column: 1, row: 1 });
    const goblin = await w.tokens.createDefinition({ name: 'Goblin' });
    await w.tokens.place(w.map.id, { definitionId: goblin.id, column: 5, row: 5 });
    const movable = async (deviceClass: 'INTERACTIVE' | 'DISPLAY' | 'PLAYER') =>
      (
        (await w.view({ kind: 'DEVICE', deviceClass, deviceId: 'x' })).tokens as {
          tokens: Array<{ label: string; movable?: boolean }>;
        }
      ).tokens.map((t) => [t.label, 'movable' in t ? t.movable : 'not told']);

    expect(await movable('INTERACTIVE')).toEqual([
      ['Mira', true],
      ['Goblin 1', false],
    ]);
    for (const other of ['DISPLAY', 'PLAYER'] as const) {
      expect(await movable(other)).toEqual([
        ['Mira', 'not told'],
        [other === 'DISPLAY' ? '1' : 'Goblin 1', 'not told'],
      ]);
    }
  });

  it.each(['DISPLAY', 'INTERACTIVE'] as const)(
    'tells a %s screen which characters a phone holds, never which phone',
    async (deviceClass) => {
      const mira = await w.characters.create('Mira');
      const bran = await w.characters.create('Bran');
      const phone = await w.joinAs('PLAYER');
      await w.devices.claimCharacter(phone.id, mira.id);
      const screen = await w.joinAs(deviceClass);

      const seen = await w.view({ kind: 'DEVICE', deviceClass, deviceId: screen.id });
      expect(seen.characters).toEqual({
        characters: [
          { name: 'Mira', held: true, portrait: null },
          { name: 'Bran', held: false, portrait: null },
        ],
      });
      // A screen is told names only: not who holds a character, nor the id a handout is granted to.
      const received = [{ label: deviceClass, payload: seen }];
      for (const secret of [phone.id, phone.shortId, mira.id, bran.id])
        expectNoSecret(secret, received);
    },
  );

  it('gives a waiting device no characters at all', async () => {
    await w.characters.create('Mira');
    const waiting = await w.view({ kind: 'WAITING', shortId: 'K7P2' });
    expect(waiting).not.toHaveProperty('characters');
    expect(waiting).not.toHaveProperty('tokens');
  });

  it('a token on a map the table is not showing is not sent, and neither is its existence', async () => {
    const second = await w.maps.createMapFromImage({
      bytes: image(800, 600, 3),
      name: 'Second map',
      dungeonId: w.dungeon.id,
    });
    const rat = await w.tokens.createDefinition({ name: 'Rat' });
    await w.tokens.place(second.id, { definitionId: rat.id, column: 0, row: 0 });
    const tablet = await w.joinAs('INTERACTIVE');
    const modules = await w.view({
      kind: 'DEVICE',
      deviceClass: 'INTERACTIVE',
      deviceId: tablet.id,
    });
    expect(modules.tokens).toEqual({ tokens: [] });
  });

  it('SECRET SEARCH: nothing about a hidden token, a definition or a holder reaches a non-GM', async () => {
    const mira = await w.characters.create('Mira');
    const holder = await w.joinAs('PLAYER');
    await w.devices.claimCharacter(holder.id, mira.id);
    const secretName = 'Skeleton king of the Ashen Court';
    const lich = await w.tokens.createDefinition({ name: secretName, glyph: '☠' });
    const [hidden] = await w.tokens.place(w.map.id, {
      definitionId: lich.id,
      column: 9,
      row: 9,
      hidden: true,
    });
    const visibleGoblin = await w.tokens.createDefinition({ name: 'Goblin' });
    await w.tokens.place(w.map.id, { definitionId: visibleGoblin.id, column: 3, row: 3 });

    const other = await w.joinAs('PLAYER');
    const tablet = await w.joinAs('INTERACTIVE');
    const tv = await w.joinAs('DISPLAY');
    const viewers: Array<[string, Device]> = [
      ['PLAYER (other)', other],
      ['PLAYER (holder)', holder],
      ['INTERACTIVE', tablet],
      ['DISPLAY', tv],
    ];
    const received = await Promise.all(
      viewers.map(async ([label, device]) => ({
        label,
        payload: await w.view({
          kind: 'DEVICE',
          deviceClass: device.deviceClass!,
          deviceId: device.id,
        }),
      })),
    );
    received.push({
      label: 'WAITING',
      payload: await w.view({ kind: 'WAITING', shortId: 'K7P2' }),
    });

    // The hidden token's name, glyph, id and definition id.
    for (const secret of [secretName, '☠', hidden!.id, lich.id]) expectNoSecret(secret, received);
    // Who holds a character: no other device sees the holder's device id or short id.
    const everyoneButHolder = received.filter((r) => r.label !== 'PLAYER (holder)');
    expectNoSecret(holder.id, everyoneButHolder);
    expectNoSecret(holder.shortId, everyoneButHolder);
    // The table gets anonymous tokens: no definition id and no character link.
    expectNoSecret(visibleGoblin.id, received);
    expect(received.map((r) => JSON.stringify(r.payload)).join('')).not.toContain('characterId');
  });
});
