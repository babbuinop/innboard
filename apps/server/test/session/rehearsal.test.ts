import { afterEach, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import {
  gmDevicesResponseSchema,
  gmHandoutsModuleSchema,
  gmMapsResponseSchema,
  gmTokensModuleSchema,
} from '@innboard/contracts';
import {
  expectNoSecret,
  fictionalPackDir,
  fictionalPackMarkers as marker,
} from '@innboard/test-utils';
import { Evening, type Device } from '../../src/harness/index.js';
import {
  bootTestServer,
  gmClientFor,
  until,
  type TestServer,
} from '../../src/harness/test-server.js';

/*
 * The rehearsal (release 0.7, ticket 06): an evening on the fictional demo campaign, played over real Socket.IO by the
 * GM, a tablet, a TV and two phones. It follows the shape of the private pack's recorded evening, beat by beat, with
 * no campaign content. At each beat it asks what every screen sees; at the end it searches everything every non-GM
 * device received for what must never have reached it.
 */

const servers: TestServer[] = [];
const evenings: Evening[] = [];
afterEach(async () => {
  for (const evening of evenings.splice(0)) evening.closeSockets();
  while (servers.length > 0) await servers.pop()!.close();
});

async function evening() {
  const test = await bootTestServer({ campaign: 'demo' });
  servers.push(test);
  const lan = await test.startSession();
  const gm = await gmClientFor(test.server.url);
  const evening = new Evening(lan, gm);
  evenings.push(evening);
  const data = async (path: string) => ((await gm.get(path)).json as { data: unknown }).data;

  const characters = await evening.characters();
  const characterId = (name: string) => characters.find((c) => c.name === name)!.id;

  const tablet = await evening.tablet();
  const tv = await evening.tv();
  const ada = await evening.phone('ada-phone', 'Ada');
  const bram = await evening.phone('bram-phone', 'Bram');

  const mapsOfGm = async () =>
    gmMapsResponseSchema
      .parse((await gm.get('/api/v1/maps')).json)
      .data.dungeons.flatMap((d) => d.maps);
  const mapNamed = async (name: string) => (await mapsOfGm()).find((m) => m.name === name)!;
  const setTableMap = async (mapId: string) =>
    expect((await gm.put('/api/v1/table/map', { body: { mapId } })).status).toBe(204);

  return {
    test,
    gm,
    data,
    tablet,
    tv,
    ada,
    bram,
    screens: evening.devices,
    characterId,
    tableMap: (s: Device) => s.tableMap(),
    tableTokens: (s: Device) => s.tableTokens(),
    picture: (s: Device) => s.picture(),
    everyScreen: evening.everyDevice.bind(evening),
    mapNamed,
    setTableMap,
    move: (s: Device, payload: { instanceId: string; column: number; row: number }) =>
      s.moveToken(payload.instanceId, payload.column, payload.row),
    latest: (s: Device, module: string) => s.latest(module),
  };
}

describe('an evening on the demo campaign', () => {
  it('plays maps, rooms, an overlay, tokens and handouts on every screen, and keeps every secret from every non-GM device', async () => {
    const t = await evening();
    const entrance = await t.mapNamed('Entrance hall');
    const reading = await t.mapNamed('Reading room');
    const gallery = await t.mapNamed('The drowned gallery');

    // Beat 1: the table opens on the first map, with its hidden vault covered.
    await t.everyScreen('the first map, with its hidden area covered', (s) => {
      const map = t.tableMap(s);
      return map?.id === entrance.id && map.covers.length === 1;
    });

    // Beat 2: the GM switches to the drawn map. Nothing is revealed yet: no screen has the vault or the barricade.
    await t.setTableMap(gallery.id);
    await t.everyScreen('the drawn map on every screen', (s) => t.tableMap(s)?.id === gallery.id);
    await t.everyScreen('no hidden room and no overlay in the first picture', async (s) => {
      const svg = await t.picture(s);
      return svg.includes('<svg') && !svg.includes(marker.vault) && !svg.includes(marker.barricade);
    });

    // Beat 3: two rooms are revealed; the picture changes on every screen, and the vault is still not in it.
    const patch = async (body: unknown) =>
      expect(
        (await t.gm.patch(`/api/v1/maps/${gallery.id}/drawn`, { body, view: 'gm' })).status,
      ).toBe(204);
    const before = await t.picture(t.tv);
    await patch({ revealed: { hall: true, annex: true } });
    await t.everyScreen('the revealed rooms, and not the vault', async (s) => {
      const svg = await t.picture(s);
      return (
        svg.includes('Annex') && !svg.includes(marker.vault) && !svg.includes(marker.barricade)
      );
    });
    expect(await t.picture(t.tv)).not.toBe(before);

    // Beat 4: the barricade is switched on, then off again.
    await patch({ overlays: { barricade: true } });
    await t.everyScreen('the barricade on every screen', async (s) =>
      (await t.picture(s)).includes(marker.barricade),
    );
    await patch({ overlays: { barricade: false } });
    await t.everyScreen(
      'the barricade gone from every screen',
      async (s) => !(await t.picture(s)).includes(marker.barricade),
    );

    // Beat 5: the characters and two skeletons are placed (Ada on the spawn square), and the phones move their own.
    const tokens = gmTokensModuleSchema.parse(await t.data('/api/v1/token-definitions'));
    const place = async (definitionId: string, body: Record<string, unknown> = {}) =>
      expect(
        (
          await t.gm.post(`/api/v1/maps/${gallery.id}/tokens`, {
            body: { definitionId, ...body },
            view: 'gm',
          })
        ).status,
      ).toBe(201);
    const pc = (name: string) =>
      tokens.definitions.find((d) => d.characterId === t.characterId(name))!;
    await place(pc('Ada').id);
    await place(pc('Bram').id, { column: 3, row: 5 });
    await place(tokens.definitions.find((d) => d.name === 'Skeleton')!.id, {
      column: 8,
      row: 3,
      count: 2,
    });
    await t.everyScreen('four tokens on every screen', (s) => t.tableTokens(s).length === 4);
    const at = (s: Device, label: string) =>
      t.tableTokens(s).find((token) => token.label === label);
    expect([at(t.tablet, 'Ada')?.column, at(t.tablet, 'Ada')?.row]).toEqual([4, 5]);

    const instances = gmTokensModuleSchema.parse(
      await t.data('/api/v1/token-definitions'),
    ).instances;
    const adaToken = instances.find((i) => i.label === 'Ada')!.id;
    const bramToken = instances.find((i) => i.label === 'Bram')!.id;
    expect(await t.move(t.ada, { instanceId: adaToken, column: 6, row: 2 })).toEqual({ ok: true });
    await t.everyScreen('Ada moved on every screen', (s) => {
      const ada = at(s, 'Ada');
      return ada?.column === 6 && ada.row === 2;
    });
    expect(await t.move(t.ada, { instanceId: bramToken, column: 0, row: 0 })).toEqual({
      ok: false,
      code: 'FORBIDDEN',
    });
    expect(at(t.tv, 'Bram')).toMatchObject({ column: 3, row: 5 });

    // Beat 6: a switch to an image map and back. Its three skeletons are on it; the drawn map still has its four tokens.
    await t.setTableMap(reading.id);
    await t.everyScreen(
      'the reading room with its three skeletons',
      (s) => t.tableMap(s)?.id === reading.id && t.tableTokens(s).length === 3,
    );
    await t.setTableMap(gallery.id);
    await t.everyScreen(
      'the drawn map again, with its four tokens',
      (s) => t.tableMap(s)?.id === gallery.id && t.tableTokens(s).length === 4,
    );

    // Beat 7: a handout is published, granted to Ada alone, and shown on the tablet and the TV.
    const handouts = gmHandoutsModuleSchema.parse(await t.data('/api/v1/handouts')).handouts;
    const letter = handouts.find((h) => h.title === 'A water-stained letter')!;
    expect((await t.gm.post(`/api/v1/handouts/${letter.id}/publish`, { view: 'gm' })).status).toBe(
      204,
    );
    expect(
      (await t.gm.put(`/api/v1/handouts/${letter.id}/grants/${t.characterId('Ada')}`)).status,
    ).toBe(204);
    const tvId = gmDevicesResponseSchema
      .parse((await t.gm.get('/api/v1/devices')).json)
      .data.find((d) => d.deviceClass === 'DISPLAY')!.id;
    for (const target of ['interactive', tvId])
      expect(
        (
          await t.gm.put(`/api/v1/table/screens/${target}/handout`, {
            body: { handoutId: letter.id },
          })
        ).status,
      ).toBe(204);
    const titlesOf = (s: Device) =>
      (
        (t.latest(s, 'handouts') as { handouts?: Array<{ title: string }> } | undefined)
          ?.handouts ?? []
      ).map((h) => h.title);
    const shownOn = (s: Device) =>
      (t.latest(s, 'handouts') as { shown?: { title: string } | null } | undefined)?.shown?.title ??
      null;
    await until(
      () =>
        titlesOf(t.ada).includes(letter.title) &&
        shownOn(t.tablet) === letter.title &&
        shownOn(t.tv) === letter.title,
      "the letter in Ada's hands and on both screens",
    );
    expect(titlesOf(t.bram)).not.toContain(letter.title);
    expect(shownOn(t.ada)).toBeNull();

    // The evening ends: everything every non-GM device received is searched for what must never have reached it.
    for (const s of t.screens) expect(s.client.received.length, s.label).toBeGreaterThan(10);
    const never = [
      marker.vault, // drawn only inside the hidden room
      marker.vaultLabel,
      marker.barricadeLabel, // the overlay's label, though the overlay itself was shown for a while
      gallery.name,
      reading.name,
      'fictional/rooms',
      'The Sunken Archive',
      'Demo campaign',
      'A torn plan', // a picture handout that was never published
      fictionalPackDir,
      join(t.test.campaignDir(), 'pack'),
      t.test.campaignDir(),
    ];
    for (const s of t.screens)
      for (const secret of never) expectNoSecret(secret, s.client.received);
    // The letter was Ada's, and the screens'; Bram never had it.
    for (const secret of ['A water-stained letter', 'The water remembers.'])
      expectNoSecret(secret, t.bram.client.received);
  }, 30000);
});
