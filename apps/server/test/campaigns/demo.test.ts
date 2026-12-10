import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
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
import { buildDemoCampaign, demoMarkers, expectNoSecret } from '@innboard/test-utils';
import {
  bootTestServer,
  GM_COMPUTER_HEADER,
  TEST_GM_KEY,
  gmComputerClientFor,
  openSocket,
  sleep,
  TestClient,
  type Listening,
  type TestServer,
} from '../../src/harness/test-server.js';
import { writeDemoExports } from '../../src/harness/demo-exports.js';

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
    // The second and third are drawn by the fictional pack, not uploaded: they have no picture of their own.
    const drawn = demoMaps.filter((map) => map.source === 'DRAWING');
    expect(drawn.map((map) => map.name)).toEqual(['Reading room', 'The drowned gallery']);
    expect(drawn.map((map) => map.drawn?.rooms.map((room) => room.id))).toEqual([
      ['reading', 'stacks', 'study'],
      ['hall', 'annex', 'vault'],
    ]);
    expect(demoMaps.filter((map) => map.hasPlayerVersion)).toHaveLength(1);
    expect(demoMaps.filter((map) => map.error !== null)).toEqual([]);
    expect(demoMaps.flatMap((map) => map.areas).filter((area) => area.hidden)).toHaveLength(2);
    expect(maps.activeMapId).toBe(demoMaps.find((map) => map.name === 'Entrance hall')!.id);

    const characters = gmCharactersModuleSchema.parse(await data('/api/v1/characters'));
    expect(characters.characters).toHaveLength(2);
    expect(characters.characters.filter((character) => character.portrait === null)).toEqual([]);

    const tokens = gmTokensModuleSchema.parse(await data('/api/v1/token-definitions'));
    // Each character brings its own token definition; the demo adds three, one of them for the numbered instances.
    const own = tokens.definitions.filter((definition) => definition.characterId === null);
    expect(own).toHaveLength(3);
    expect(tokens.definitions).toHaveLength(5);
    const skeleton = own.find((definition) => definition.name === 'Skeleton')!;
    const instances = tokens.instances.filter((instance) => instance.definitionId === skeleton.id);
    expect(instances.map((instance) => instance.number).sort()).toEqual([1, 2, 3]);
    expect(tokens.instances).toHaveLength(6);
    expect(tokens.instances.filter((instance) => instance.hidden)).toHaveLength(1);

    const handouts = gmHandoutsModuleSchema.parse(await data('/api/v1/handouts'));
    expect(handouts.handouts.map((handout) => handout.contentType).sort()).toEqual([
      'DOCUMENT',
      'IMAGE',
    ]);
    expect(handouts.handouts.map((handout) => handout.status).sort()).toEqual([
      'DRAFT',
      'PUBLISHED',
    ]);

    // Ten notes through the notes routes: some of each kind, a session script, two key moments.
    const listed = notesResponseSchema.parse({ data: await data('/api/v1/notes') }).data;
    expect(listed).toHaveLength(10);
    expect(new Set(listed.map((note) => note.kind))).toEqual(new Set(NOTE_KINDS));
    expect(listed.filter((note) => note.kind === 'key-moment')).toHaveLength(2);
    expect(listed.filter((note) => note.kind === 'session-script')).toHaveLength(1);
  });

  it('draws and says every marker the secret searches look for', async () => {
    const { test } = await bootDemo();
    const pack = join(test.config.dataDir, 'campaigns', 'Demo campaign', 'pack', 'index.js');
    const source = readFileSync(pack, 'utf8');
    const texts = readFileSync(join(pack, '..', 'texts.js'), 'utf8');
    for (const marker of Object.values(demoMarkers)) expect(source + texts).toContain(marker);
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
    expect(after.dungeons[0]!.maps.flatMap((map) => map.areas)).toHaveLength(2);
  });
});

/**
 * One build read back as the GM sees it, split in two: `shape` holds everything but the words, `words` holds the
 * words. Entries follow the order the builder made them in, never the alphabet, which differs between languages.
 */
async function readBuild(language: 'en' | 'it') {
  const test = await bootTestServer({ campaign: 'none' });
  servers.push(test);
  const demo = await buildDemoCampaign(
    test.server.url,
    TEST_GM_KEY,
    { [GM_COMPUTER_HEADER]: '1' },
    language,
  );
  const gm = await gmComputerClientFor(test.server.url);
  const data = async (path: string) => {
    const reply = await gm.get(`/api/v1/campaigns/${demo.campaignId}${path}`);
    expect(reply.status, path).toBe(200);
    return (reply.json as { data: unknown }).data;
  };
  const words: string[] = [demo.name];

  const [dungeon] = gmMapsModuleSchema.parse(await data('/maps')).dungeons;
  const maps = [...demo.mapIds, demo.drawnMapId].map((id) =>
    dungeon!.maps.find((map) => map.id === id)!,
  );
  words.push(dungeon!.name);
  for (const map of maps) {
    words.push(map.name, map.caption!);
    words.push(...map.areas.filter(() => map.source !== 'DRAWING').map((area) => area.name));
    words.push(...(map.drawn?.rooms ?? []).map((room) => room.label));
    words.push(...(map.drawn?.overlays ?? []).map((overlay) => overlay.label));
  }

  const tokens = gmTokensModuleSchema.parse(await data('/token-definitions'));
  const definitions = Object.values(demo.definitionIds).map((id) =>
    tokens.definitions.find((definition) => definition.id === id)!,
  );
  words.push(...definitions.map((definition) => definition.name));

  const handouts = gmHandoutsModuleSchema.parse(await data('/handouts')).handouts;
  const [document, picture] = [demo.handoutIds.document, demo.handoutIds.picture].map((id) =>
    handouts.find((handout) => handout.id === id)!,
  );
  words.push(document!.title, picture!.title);

  // What a [[link]] may point at, by position.
  const targets = new Map<string, string>([
    ...demo.noteNames.map((name, i) => [name, `note ${i}`] as const),
    ...maps.map((map, i) => [map.name, `map ${i}`] as const),
    [document!.title, 'document'],
    [picture!.title, 'picture'],
  ]);
  const listed = notesResponseSchema.parse({ data: await data('/notes') }).data;
  const notes = [];
  for (const name of demo.noteNames) {
    const { content } = (await data(`/notes/${encodeURIComponent(name)}`)) as { content: string };
    words.push(name, content);
    notes.push({
      kind: listed.find((note) => note.name === name)!.kind,
      headings: content.match(/^#+ /gm),
      lines: content.split('\n').length,
      // Frontmatter that is not words.
      fields: content.match(/^\s*(kind|order|locked|value):.*$/gm),
      links: [...content.matchAll(/\[\[(.+?)\]\]/g)].map(
        (link) => targets.get(link[1]!) ?? `unresolved ${link[1]}`,
      ),
    });
  }

  return {
    words,
    folders: listed.map((note) => note.folder),
    shape: {
      maps: maps.map((map) => ({
        source: map.source,
        hasPlayerVersion: map.hasPlayerVersion,
        error: map.error,
        // By position: the test clock is frozen, so areas of one map come back in the order of their random ids.
        areas: map.areas
          .map(({ column, row, width, height, hidden }) => ({
            column,
            row,
            width,
            height,
            hidden,
          }))
          .sort((a, b) => a.row - b.row || a.column - b.column),
        rooms: map.drawn?.rooms.map((room) => room.id),
      })),
      colors: definitions.map((definition) => definition.color),
      definitions: definitions.map((definition) =>
        tokens.instances
          .filter((instance) => instance.definitionId === definition.id)
          .map(({ column, row, number, hidden }) => ({ column, row, number, hidden })),
      ),
      characters: demo.characterIds.length,
      handouts: [document!, picture!].map(({ contentType, status }) => ({ contentType, status })),
      notes,
    },
  };
}

describe('the demo campaign in Italian', () => {
  it('has the same structure as the English one, and Italian words and folders', async () => {
    const en = await readBuild('en');
    const it_ = await readBuild('it');
    expect(it_.shape).toEqual(en.shape);
    expect(it_.words.filter((word) => en.words.includes(word))).toEqual([]);
    expect(it_.folders).toContain('PNG');
    expect(it_.folders).not.toContain('NPCs');
  });
});

describe('secret search over the demo campaign', () => {
  /** A server on a copy made by **Try the demo campaign**, from the export the build ships. */
  async function bootCopy() {
    const demoDir = mkdtempSync(join(tmpdir(), 'innboard-demo-exports-'));
    try {
      await writeDemoExports(demoDir);
      const test = await bootTestServer({ campaign: 'none', demoDir });
      servers.push(test);
      const gm = await gmComputerClientFor(test.server.url);
      const made = await gm.post('/api/v1/campaigns/demo', {
        body: { language: 'en' },
        view: 'gm',
      });
      expect(made.status).toBe(201);
      return { test, gm };
    } finally {
      rmSync(demoDir, { recursive: true, force: true });
    }
  }

  it.each([
    ['the built campaign', bootDemo],
    ['a copy of it', bootCopy],
  ])(
    '%s: nothing hidden, no draft, name or path reaches a TV, a phone or a waiting device',
    async (_, boot) => {
      const { test, gm } = await boot();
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
        'demo/gallery',
        demoMarkers.vault,
        'Collapsed stair',
        'Water wraith',
        'Demo campaign',
        join(test.config.dataDir, 'campaigns'),
      ];
      for (const client of [tv, phone, waiting]) {
        for (const secret of secrets) expectNoSecret(secret, client.received);
      }
    },
  );
});
