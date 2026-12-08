import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  gmCharactersModuleSchema,
  gmDevicesResponseSchema,
  gmHandoutsModuleSchema,
  gmMapsModuleSchema,
  notesResponseSchema,
  gmTokensModuleSchema,
} from '@innboard/contracts';
import { NOTE_KINDS } from '@innboard/domain';
import { expectNoSecret, fictionalPackMarkers } from '@innboard/test-utils';
import {
  bootTestServer,
  gmComputerClientFor,
  openSocket,
  sleep,
  TestClient,
  type Listening,
  type TestServer,
} from '../../src/harness/test-server.js';

/*
 * The demo campaign fixture (ticket 03, spec "The demo fixture"). It is built through the public HTTP API, so what
 * these tests read back is what the README promises.
 */

const servers: TestServer[] = [];
const sockets: Listening[] = [];
afterEach(async () => {
  for (const listening of sockets.splice(0)) listening.socket.close();
  for (const server of servers.splice(0).reverse()) await server.close();
});

async function bootDemo() {
  const test = await bootTestServer({ campaign: 'demo' });
  servers.push(test);
  const gm = await gmComputerClientFor(test.server.url);
  const data = async (path: string) => {
    const reply = await gm.get(path);
    expect(reply.status, path).toBe(200);
    return (reply.json as { data: unknown }).data;
  };
  return { test, gm, data };
}

describe('the demo campaign', () => {
  it('is in the library and open', async () => {
    const { gm } = await bootDemo();
    const library = (await gm.get('/api/v1/campaigns')).json as {
      data: Array<{ name: string; open: boolean; availability: string }>;
    };
    expect(library.data).toHaveLength(1);
    expect(library.data[0]).toMatchObject({ name: 'Demo campaign', open: true });
  });

  it('holds what its README says', async () => {
    const { data } = await bootDemo();
    const maps = gmMapsModuleSchema.parse(await data('/api/v1/maps'));
    expect(maps.dungeons).toHaveLength(1);
    const demoMaps = maps.dungeons[0]!.maps;
    expect(demoMaps).toHaveLength(3);
    // The third is drawn by the fictional pack, not uploaded: it has no picture of its own.
    const drawn = demoMaps.filter((map) => map.source === 'DRAWING');
    expect(drawn.map((map) => map.name)).toEqual(['The drowned gallery']);
    expect(drawn[0]!.drawn?.rooms.map((room) => room.id)).toEqual(['hall', 'annex', 'vault']);
    expect(demoMaps.filter((map) => map.hasPlayerVersion)).toHaveLength(1);
    expect(demoMaps.filter((map) => map.error !== null)).toEqual([]);
    expect(demoMaps.flatMap((map) => map.areas).filter((area) => area.hidden)).toHaveLength(1);

    const characters = gmCharactersModuleSchema.parse(await data('/api/v1/characters'));
    expect(characters.characters).toHaveLength(2);

    const tokens = gmTokensModuleSchema.parse(await data('/api/v1/token-definitions'));
    // Each character brings its own token definition; the demo adds one more, for the numbered instances.
    const own = tokens.definitions.filter((definition) => definition.characterId === null);
    expect(own).toHaveLength(1);
    expect(tokens.definitions).toHaveLength(3);
    const instances = tokens.instances.filter((instance) => instance.definitionId === own[0]!.id);
    expect(instances.map((instance) => instance.number).sort()).toEqual([1, 2, 3]);
    expect(tokens.instances).toHaveLength(3);

    const handouts = gmHandoutsModuleSchema.parse(await data('/api/v1/handouts'));
    expect(handouts.handouts.map((handout) => handout.contentType).sort()).toEqual([
      'DOCUMENT',
      'IMAGE',
    ]);

    // Ten notes through the notes routes: some of each kind, a session script, two key moments.
    const listed = notesResponseSchema.parse({ data: await data('/api/v1/notes') }).data;
    expect(listed).toHaveLength(10);
    expect(new Set(listed.map((note) => note.kind))).toEqual(new Set(NOTE_KINDS));
    expect(listed.filter((note) => note.kind === 'key-moment')).toHaveLength(2);
    expect(listed.filter((note) => note.kind === 'session-script')).toHaveLength(1);
  });

  it('is a real folder with its database and pictures on disk', async () => {
    const { test } = await bootDemo();
    const folder = join(test.config.dataDir, 'campaigns');
    expect(readdirSync(folder)).toContain('Demo campaign');
    const demo = join(folder, 'Demo campaign');
    expect(readdirSync(demo).length).toBeGreaterThan(0);
    expect(existsSync(join(demo, 'assets'))).toBe(true);
    expect(readdirSync(join(demo, 'assets')).length).toBeGreaterThan(0);
  });

  it('reopens from its folder after a restart, with the same content', async () => {
    const { test } = await bootDemo();
    const restarted = await test.restart();
    servers.push(restarted);
    const gm = await gmComputerClientFor(restarted.server.url);
    const reply = await gm.get('/api/v1/maps');
    expect(reply.status).toBe(200);
    const after = gmMapsModuleSchema.parse((reply.json as { data: unknown }).data);
    const names = after.dungeons.flatMap((dungeon) => dungeon.maps.map((map) => map.name)).sort();
    expect(names).toEqual(['Entrance hall', 'Reading room', 'The drowned gallery']);
    expect(after.dungeons[0]!.maps.flatMap((map) => map.areas)).toHaveLength(1);
  });
});

describe('secret search over the demo campaign', () => {
  it('no hidden area, draft handout, other map, campaign name or folder path reaches a TV, a phone or a waiting device', async () => {
    const { test, gm } = await bootDemo();
    const lan = await test.startSession();
    const device = async (label: string, deviceClass?: string) => {
      const client = new TestClient(lan, label);
      const shortId = await client.join();
      if (deviceClass) {
        const id = gmDevicesResponseSchema
          .parse((await gm.get('/api/v1/devices')).json)
          .data.find((d) => d.shortId === shortId)!.id;
        await gm.post(`/api/v1/devices/${id}/assign`, { body: { deviceClass }, view: 'gm' });
      }
      return client;
    };
    const tv = await device('tv', 'DISPLAY');
    const phone = await device('phone', 'PLAYER');
    const waiting = await device('waiting');
    for (const [view, client] of [
      ['display', tv],
      ['player', phone],
      ['join', waiting],
    ] as const)
      sockets.push(await openSocket(lan, view, client));
    await sleep(200);

    // Positive control: they did receive snapshots, and the TV got the active map (the one holding the hidden area),
    // so an empty search below means something.
    for (const listening of sockets) expect(listening.snapshots.length).toBeGreaterThan(0);
    const tvMaps = JSON.stringify(sockets[0]!.snapshots.at(-1)!.modules.maps);
    expect(tvMaps).toContain('/maps/');

    const secrets = [
      'Hidden vault',
      'A water-stained letter',
      'The water remembers.',
      'A torn plan',
      'Reading room',
      'The Sunken Archive',
      'The drowned gallery',
      'fictional/rooms',
      fictionalPackMarkers.vault,
      'Demo campaign',
      join(test.config.dataDir, 'campaigns'),
    ];
    for (const client of [tv, phone, waiting]) {
      for (const secret of secrets) expectNoSecret(secret, client.received);
    }
  });
});
