import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  errorEnvelopeSchema,
  gmCharactersModuleSchema,
  gmDevicesResponseSchema,
  gmHandoutsModuleSchema,
  gmMapsModuleSchema,
  gmTokensModuleSchema,
} from '@innboard/contracts';
import { expectNoSecret } from '@innboard/test-utils';
import {
  bootTestServer,
  gmComputerClientFor,
  openSocket,
  TestClient,
  until,
  type Listening,
  type TestServer,
} from '../../src/harness/test-server.js';

/*
 * The campaign folder and a minimal library (ticket 02, ADR-030, API §8). Driven from outside: the GM's HTTP calls,
 * what each device's snapshot says, and what is on disk in the data folder.
 */

const servers: TestServer[] = [];
const sockets: Listening[] = [];

afterEach(async () => {
  for (const listening of sockets.splice(0)) listening.socket.close();
  for (const server of servers.splice(0).reverse()) await server.close();
});

const errorOf = (reply: { json: unknown }) => errorEnvelopeSchema.parse(reply.json).error;
const idOf = (reply: { json: unknown }) => (reply.json as { data: { id: string } }).data.id;

interface LibraryEntry {
  id: string;
  name: string;
  path: string;
  open: boolean;
  lastOpenedAt: string | null;
  availability: string;
}

async function boot(campaign: 'none' | 'empty' = 'none') {
  const test = await bootTestServer({ campaign });
  servers.push(test);
  const gm = await gmComputerClientFor(test.server.url);
  const library = async (): Promise<LibraryEntry[]> => {
    const reply = await gm.get('/api/v1/campaigns');
    expect(reply.status).toBe(200);
    return (reply.json as { data: LibraryEntry[] }).data;
  };
  const create = (name: unknown) => gm.post('/api/v1/campaigns', { body: { name }, view: 'gm' });
  const open = (id: string) => gm.post(`/api/v1/campaigns/${id}/open`, { view: 'gm' });
  const close = () => gm.post('/api/v1/campaigns/close', { view: 'gm' });
  const campaignsDir = join(test.config.dataDir, 'campaigns');
  return { test, gm, library, create, open, close, campaignsDir };
}

/** Everything the GM sees of the open campaign's content, as names. */
async function contentOf(gm: TestClient) {
  const data = async (path: string) => {
    const reply = await gm.get(path);
    expect(reply.status, `${path} answered ${reply.status}`).toBe(200);
    return (reply.json as { data: unknown }).data;
  };
  const maps = gmMapsModuleSchema.parse(await data('/api/v1/maps'));
  const characters = gmCharactersModuleSchema.parse(await data('/api/v1/characters'));
  const tokens = gmTokensModuleSchema.parse(await data('/api/v1/token-definitions'));
  const handouts = gmHandoutsModuleSchema.parse(await data('/api/v1/handouts'));
  return {
    dungeons: maps.dungeons.map((dungeon) => dungeon.name),
    characters: characters.characters.map((character) => character.name),
    tokens: tokens.definitions.map((definition) => definition.name).sort(),
    handouts: handouts.handouts.map((handout) => handout.title),
  };
}

async function prepare(gm: TestClient, word: string) {
  expect(
    (await gm.post('/api/v1/dungeons', { body: { name: `${word} dungeon` }, view: 'gm' })).status,
  ).toBe(201);
  expect(
    (await gm.post('/api/v1/characters', { body: { name: `${word} hero` }, view: 'gm' })).status,
  ).toBe(201);
  expect(
    (await gm.post('/api/v1/token-definitions', { body: { name: `${word} goblin` }, view: 'gm' }))
      .status,
  ).toBe(201);
  const handout = await gm.post('/api/v1/handouts', {
    body: { title: `${word} letter`, document: { heading: `${word} heading` } },
    view: 'gm',
  });
  expect(handout.status).toBe(201);
}

const EMPTY = { dungeons: [], characters: [], tokens: [], handouts: [] };

describe('with no campaign open', () => {
  it('has an empty library, and content and Start session answer CAMPAIGN_NOT_OPEN', async () => {
    const { gm, library, create, test } = await boot('none');
    expect(await library()).toEqual([]);

    // A campaign in the library that is not open: its content paths answer CAMPAIGN_NOT_OPEN.
    const closed = idOf(await create('Closed'));
    const scope = `/api/v1/campaigns/${closed}`;
    for (const path of ['/maps', '/characters', '/token-definitions', '/handouts']) {
      const reply = await gm.get(`${scope}${path}`, { exact: true });
      expect(reply.status, path).toBe(409);
      expect(errorOf(reply).code, path).toBe('CAMPAIGN_NOT_OPEN');
    }
    const write = await gm.post(`${scope}/dungeons`, {
      body: { name: 'Keep' },
      view: 'gm',
      exact: true,
    });
    expect([write.status, errorOf(write).code]).toEqual([409, 'CAMPAIGN_NOT_OPEN']);

    const start = await gm.post('/api/v1/session/start', { view: 'gm' });
    expect([start.status, errorOf(start).code]).toEqual([409, 'CAMPAIGN_NOT_OPEN']);
    expect(test.server.session.mode()).toBe('PLANNING');
  });

  it("tells the GM's snapshot that no campaign is open, with empty content", async () => {
    const { gm, test } = await boot('none');
    const listening = await openSocket(test.server.url, 'gm', gm);
    sockets.push(listening);
    await until(() => listening.snapshots.length > 0, 'the first snapshot');
    const modules = listening.snapshots.at(-1)!.modules as Record<string, unknown>;
    expect(modules.campaign).toBeNull();
    expect(gmMapsModuleSchema.parse(modules.maps).dungeons).toEqual([]);
  });
});

describe('creating a campaign', () => {
  it('makes its folder under <data>/campaigns/ and lists it, available and not open', async () => {
    const { create, library, campaignsDir } = await boot('none');
    const reply = await create('  The Forgotten Keep  ');
    expect(reply.status).toBe(201);
    const id = idOf(reply);

    const folder = join(campaignsDir, 'The Forgotten Keep');
    expect(readdirSync(folder)).toEqual(expect.arrayContaining(['assets', 'campaign.sqlite']));
    expect(await library()).toEqual([
      {
        id,
        name: 'The Forgotten Keep',
        description: null,
        path: folder,
        open: false,
        lastOpenedAt: null,
        availability: 'AVAILABLE',
        hasPack: false,
        packConfirmed: true,
        archived: false,
        createdAt: expect.any(String),
      },
    ]);
  });

  it('refuses a bad name and a folder that exists, and a refusal changes nothing', async () => {
    const { create, library, campaignsDir } = await boot('none');
    for (const name of ['', '   ', 'x'.repeat(121), 42]) {
      const reply = await create(name);
      expect([reply.status, errorOf(reply).code], String(name)).toEqual([400, 'VALIDATION_ERROR']);
    }

    // A folder already there, which is not ours: it must not be touched.
    mkdirSync(join(campaignsDir, 'Taken'), { recursive: true });
    writeFileSync(join(campaignsDir, 'Taken', 'notes.txt'), 'mine');
    const taken = await create('Taken');
    expect(taken.status).toBe(422);
    expect(errorOf(taken)).toMatchObject({
      code: 'CAMPAIGN_FOLDER_INVALID',
      details: [{ code: 'FOLDER_EXISTS' }],
    });
    expect(readdirSync(join(campaignsDir, 'Taken'))).toEqual(['notes.txt']);

    // A second campaign whose name makes the same folder.
    expect((await create('Twin')).status).toBe(201);
    const twin = await create('Twin');
    expect(errorOf(twin).details).toEqual([{ code: 'FOLDER_EXISTS' }]);

    expect((await library()).map((entry) => entry.name)).toEqual(['Twin']);
  });

  it('refuses a name that would leave the campaigns folder', async () => {
    const { create, library, campaignsDir } = await boot('none');
    expect((await create('../../escape')).status).toBe(400);
    expect(await library()).toEqual([]);
    expect(existsSync(join(campaignsDir, '..', '..', 'escape'))).toBe(false);
  });
});

describe('opening and closing', () => {
  it('opens a new campaign empty, switches between two that never see each other, and closes', async () => {
    const { gm, create, open, close, library } = await boot('none');
    const first = idOf(await create('First'));
    const second = idOf(await create('Second'));

    expect((await open(first)).status).toBe(204);
    expect(await contentOf(gm)).toEqual(EMPTY);
    await prepare(gm, 'Alpha');

    // Opening another closes the one before: one open entry, and nothing of the first is seen.
    expect((await open(second)).status).toBe(204);
    expect((await library()).filter((entry) => entry.open).map((entry) => entry.id)).toEqual([
      second,
    ]);
    expect(await contentOf(gm)).toEqual(EMPTY);
    // A page still naming the first campaign is refused, and writes nothing into the second (story 55).
    const stale = await gm.post(`/api/v1/campaigns/${first}/dungeons`, {
      body: { name: 'Stale' },
      view: 'gm',
      exact: true,
    });
    expect([stale.status, errorOf(stale).code]).toEqual([409, 'CAMPAIGN_NOT_OPEN']);
    expect(await contentOf(gm)).toEqual(EMPTY);
    await prepare(gm, 'Beta');

    expect((await open(first)).status).toBe(204);
    expect(await contentOf(gm)).toEqual({
      dungeons: ['Alpha dungeon'],
      characters: ['Alpha hero'],
      tokens: ['Alpha goblin', 'Alpha hero'],
      handouts: ['Alpha letter'],
    });

    expect((await close()).status).toBe(204);
    expect((await library()).some((entry) => entry.open)).toBe(false);
    expect(errorOf(await gm.get(`/api/v1/campaigns/${first}/maps`, { exact: true })).code).toBe(
      'CAMPAIGN_NOT_OPEN',
    );
    // Closing again is harmless.
    expect((await close()).status).toBe(204);

    expect((await open(second)).status).toBe(204);
    expect((await contentOf(gm)).dungeons).toEqual(['Beta dungeon']);
  });

  it('refuses an unknown campaign and a missing folder, and the open campaign stays open', async () => {
    const { gm, create, open, library } = await boot('none');
    const kept = idOf(await create('Kept'));
    const moved = idOf(await create('Moved'));
    await open(kept);
    await prepare(gm, 'Kept');

    const unknown = await open('00000000-0000-4000-8000-000000000000');
    expect([unknown.status, errorOf(unknown).code]).toEqual([404, 'CAMPAIGN_NOT_FOUND']);

    const entry = (await library()).find((row) => row.id === moved)!;
    renameSync(entry.path, `${entry.path} (elsewhere)`);
    expect((await library()).find((row) => row.id === moved)).toMatchObject({
      name: 'Moved',
      availability: 'MISSING',
    });
    const missing = await open(moved);
    expect(missing.status).toBe(409);
    expect(errorOf(missing)).toMatchObject({
      code: 'CAMPAIGN_UNAVAILABLE',
      details: [{ code: 'MISSING' }],
    });

    expect((await library()).filter((row) => row.open).map((row) => row.id)).toEqual([kept]);
    expect((await contentOf(gm)).dungeons).toEqual(['Kept dungeon']);
  });

  it("recomputes the GM's snapshot: the open campaign's id and name, then null", async () => {
    const { gm, test, create, open, close } = await boot('none');
    const listening = await openSocket(test.server.url, 'gm', gm);
    sockets.push(listening);
    const id = idOf(await create('Snapshot keep'));

    const campaignNow = () =>
      (listening.snapshots.at(-1)?.modules as Record<string, unknown> | undefined)?.campaign;
    await open(id);
    await until(() => (campaignNow() as { id?: string } | null)?.id === id, 'the open campaign');
    expect(campaignNow()).toEqual({ id, name: 'Snapshot keep', description: null });

    await close();
    await until(() => campaignNow() === null, 'no campaign');
  });
});

describe("a phone's character when the campaign changes", () => {
  it('stays with its campaign: kept when the same one reopens at start-up, nothing in another, back when switched back', async () => {
    const { gm, test, create, open } = await boot('none');
    const first = idOf(await create('First'));
    const second = idOf(await create('Second'));
    await open(first);
    const mira = idOf(await gm.post('/api/v1/characters', { body: { name: 'Mira' }, view: 'gm' }));
    const lan = await test.startSession();
    const phone = new TestClient(lan, 'phone');
    const shortId = await phone.join();
    const held = async () =>
      gmDevicesResponseSchema
        .parse((await gm.get('/api/v1/devices')).json)
        .data.find((device) => device.shortId === shortId)!.characterId;
    const deviceId = gmDevicesResponseSchema
      .parse((await gm.get('/api/v1/devices')).json)
      .data.find((device) => device.shortId === shortId)!.id;
    await gm.post(`/api/v1/devices/${deviceId}/assign`, {
      body: { deviceClass: 'PLAYER' },
      view: 'gm',
    });
    expect(
      (
        await phone.post('/api/v1/devices/me/character', {
          body: { characterId: mira },
          view: 'player',
        })
      ).status,
    ).toBe(200);
    expect(await held()).toBe(mira);

    // A restart reopens the same campaign: Mira is still its character, so the phone keeps her.
    const restarted = await test.restart();
    servers.push(restarted);
    const gmAgain = await gmComputerClientFor(restarted.server.url);
    const heldAfterRestart = gmDevicesResponseSchema
      .parse((await gmAgain.get('/api/v1/devices')).json)
      .data.find((device) => device.shortId === shortId)!.characterId;
    expect(heldAfterRestart).toBe(mira);

    // Another campaign has no Mira: the phone holds nothing there, and holds her again when the first comes back
    // (each campaign remembers its own holds, studio ticket 05).
    const heldNow = async () =>
      gmDevicesResponseSchema
        .parse((await gmAgain.get('/api/v1/devices')).json)
        .data.find((device) => device.shortId === shortId)!.characterId;
    await gmAgain.post(`/api/v1/campaigns/${second}/open`, { view: 'gm' });
    expect(await heldNow()).toBeNull();
    await gmAgain.post(`/api/v1/campaigns/${first}/open`, { view: 'gm' });
    expect(await heldNow()).toBe(mira);
  });
});

describe('start-up', () => {
  it('reopens the campaign that was open when the server stopped', async () => {
    const first = await boot('none');
    const id = idOf(await first.create('Persistent'));
    await first.open(id);
    await prepare(first.gm, 'Saved');

    const restarted = await first.test.restart();
    servers.push(restarted);
    const gm = await gmComputerClientFor(restarted.server.url);
    expect((await contentOf(gm)).dungeons).toEqual(['Saved dungeon']);
  });

  it('starts with no campaign open when none was, or when it can no longer be opened', async () => {
    const first = await boot('none');
    const closed = idOf(await first.create('Closed'));
    await first.open(closed);
    await first.close();

    let restarted = await first.test.restart();
    servers.push(restarted);
    let gm = await gmComputerClientFor(restarted.server.url);
    expect(errorOf(await gm.get(`/api/v1/campaigns/${closed}/maps`, { exact: true })).code).toBe(
      'CAMPAIGN_NOT_OPEN',
    );

    // Open it, then take its folder away (an unplugged drive): the next start begins on the library.
    expect((await gm.post(`/api/v1/campaigns/${closed}/open`, { view: 'gm' })).status).toBe(204);
    const folder = join(first.campaignsDir, 'Closed');
    await restarted.server.close(); // Windows cannot rename a folder with an open file
    renameSync(folder, `${folder} (unplugged)`);

    restarted = await bootTestServer({ dir: restarted.dir, campaign: 'none' });
    servers.push(restarted);
    gm = await gmComputerClientFor(restarted.server.url);
    expect(errorOf(await gm.get(`/api/v1/campaigns/${closed}/maps`, { exact: true })).code).toBe(
      'CAMPAIGN_NOT_OPEN',
    );
    const entries = ((await gm.get('/api/v1/campaigns')).json as { data: LibraryEntry[] }).data;
    expect(entries).toMatchObject([{ id: closed, open: false, availability: 'MISSING' }]);
  });
});

describe('what the table learns of the campaign', () => {
  it('gives a table device the campaign id, never its name or folder', async () => {
    const marker = 'Zq7-secret-campaign-name';
    const test = await bootTestServer({ campaign: 'none' });
    servers.push(test);
    const gm = await gmComputerClientFor(test.server.url);
    const id = idOf(await gm.post('/api/v1/campaigns', { body: { name: marker }, view: 'gm' }));
    await gm.post(`/api/v1/campaigns/${id}/open`, { view: 'gm' });
    const lan = await test.startSession();

    const phone = new TestClient(lan, 'phone');
    const tv = new TestClient(lan, 'tv');
    const waiting = new TestClient(lan, 'waiting');
    for (const [client, deviceClass] of [
      [phone, 'PLAYER'],
      [tv, 'DISPLAY'],
    ] as const) {
      const shortId = await client.join();
      const deviceId = gmDevicesResponseSchema
        .parse((await gm.get('/api/v1/devices')).json)
        .data.find((d) => d.shortId === shortId)!.id;
      await gm.post(`/api/v1/devices/${deviceId}/assign`, { body: { deviceClass }, view: 'gm' });
    }
    await waiting.join();

    const phoneSocket = await openSocket(lan, 'player', phone);
    const tvSocket = await openSocket(lan, 'display', tv);
    const waitingSocket = await openSocket(lan, 'join', waiting);
    sockets.push(phoneSocket, tvSocket, waitingSocket);
    await until(
      () => [phoneSocket, tvSocket, waitingSocket].every((s) => s.snapshots.length > 0),
      'every snapshot',
    );
    await phone.get('/api/v1/devices/me');
    await phone.get('/api/v1/devices/me/characters');

    for (const socket of [phoneSocket, tvSocket]) {
      expect((socket.snapshots.at(-1)!.modules as Record<string, unknown>).campaign).toEqual({
        id,
      });
    }
    // A waiting device sees nothing of the game, not even which campaign is open.
    expect(
      (waitingSocket.snapshots.at(-1)!.modules as Record<string, unknown>).campaign,
    ).toBeUndefined();

    for (const client of [phone, tv, waiting]) {
      expectNoSecret(marker, client.received);
      expectNoSecret(test.config.dataDir, client.received);
    }
  });
});
