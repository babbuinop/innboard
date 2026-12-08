import { afterEach, describe, expect, it } from 'vitest';
import {
  displayCharactersModuleSchema,
  gmCharactersModuleSchema,
  pickerCharactersModuleSchema,
} from '@innboard/contracts';
import { readImage } from '@innboard/domain';
import { decodePng, expectNoSecret, pngBytes } from '@innboard/test-utils';
import {
  bootTestServer,
  gmClientFor,
  openSocket,
  TestClient,
  until,
  type Listening,
  type TestServer,
} from '../../src/harness/test-server.js';

const servers: TestServer[] = [];
const sockets: Listening[] = [];

afterEach(async () => {
  for (const listening of sockets.splice(0)) listening.socket.close();
  for (const server of servers.splice(0).reverse()) await server.close();
});

const idOf = (reply: { json: unknown }) => (reply.json as { data: { id: string } }).data.id;
const wide = (shade: number) =>
  pngBytes(400, 300, (x, y) => (x < 200 ? [shade, 0, 0] : [0, y < 150 ? 255 : 0, shade]));

async function table() {
  const test = await bootTestServer();
  servers.push(test);
  const lan = await test.startSession();
  const gm = await gmClientFor(test.server.url);
  const character = async (name: string) =>
    idOf(await gm.post('/api/v1/characters', { body: { name }, view: 'gm' }));
  const upload = (id: string, bytes: Uint8Array) =>
    gm.put(`/api/v1/characters/${id}/portrait`, { bytes });
  const device = async (label: string, deviceClass: string) => {
    const client = new TestClient(lan, label);
    const shortId = await client.join();
    const devices = (await gm.get('/api/v1/devices')).json as {
      data: Array<{ id: string; shortId: string }>;
    };
    const id = devices.data.find((d) => d.shortId === shortId)!.id;
    await gm.post(`/api/v1/devices/${id}/assign`, { body: { deviceClass }, view: 'gm' });
    const listening = await openSocket(
      lan,
      deviceClass === 'PLAYER' ? 'player' : deviceClass === 'DISPLAY' ? 'display' : 'interactive',
      client,
    );
    sockets.push(listening);
    await until(() => listening.snapshots.length > 0, 'the first snapshot');
    return { client, listening };
  };
  const gmPortraits = async () =>
    gmCharactersModuleSchema.parse(
      ((await gm.get('/api/v1/characters')).json as { data: unknown }).data,
    ).characters;
  return { test, lan, gm, character, upload, device, gmPortraits };
}

const picker = (l: Listening) =>
  pickerCharactersModuleSchema.parse(l.snapshots.at(-1)!.modules.characters);
const display = (l: Listening) =>
  displayCharactersModuleSchema.parse(l.snapshots.at(-1)!.modules.characters).characters;
const fetchPortrait = (client: TestClient, url: string) => client.get(url, { exact: true });

describe('character portraits', () => {
  it('stores a square of at most 256 px cropped from the middle, and shows it to the GM', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    expect((await t.upload(mira, wide(200))).status).toBe(204);

    const [view] = await t.gmPortraits();
    expect(view!.portrait).toEqual(expect.stringContaining('/portraits/'));
    const reply = await fetchPortrait(t.gm, view!.portrait!);
    expect(reply.status).toBe(200);
    const info = readImage(reply.bytes)!;
    expect([info.width, info.height]).toEqual([256, 256]);
    // The left half of the source is red: the crop's left edge still is.
    expect(decodePng(reply.bytes).rgb(0, 0)).toEqual([200, 0, 0]);
  });

  it('refuses what is not a picture, and leaves the character as it was', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    const reply = await t.upload(mira, new TextEncoder().encode('not a picture'));
    expect(reply.status).toBe(422);
    expect((await t.gmPortraits())[0]!.portrait).toBeNull();
  });

  it('replaces and removes it', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    await t.upload(mira, wide(100));
    const first = (await t.gmPortraits())[0]!.portrait!;
    await t.upload(mira, wide(150));
    const second = (await t.gmPortraits())[0]!.portrait!;
    expect(second).not.toBe(first);
    expect((await fetchPortrait(t.gm, first)).status).toBe(404);

    expect((await t.gm.delete(`/api/v1/characters/${mira}/portrait`)).status).toBe(204);
    expect((await t.gmPortraits())[0]!.portrait).toBeNull();
    expect((await fetchPortrait(t.gm, second)).status).toBe(404);
  });

  it('deleting the character deletes the picture', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    await t.upload(mira, wide(100));
    const url = (await t.gmPortraits())[0]!.portrait!;
    await t.gm.delete(`/api/v1/characters/${mira}`);
    expect((await fetchPortrait(t.gm, url)).status).toBe(404);
  });

  it('a phone gets its own portrait and those of free characters; a screen only the free ones', async () => {
    const t = await table();
    const [mira, bran, cass] = [
      await t.character('Mira'),
      await t.character('Bran'),
      await t.character('Cass'),
    ];
    for (const [id, shade] of [
      [mira, 10],
      [bran, 20],
      [cass, 30],
    ] as const)
      await t.upload(id, wide(shade));
    const urls = Object.fromEntries((await t.gmPortraits()).map((c) => [c.name, c.portrait!]));

    const phone = await t.device('phone', 'PLAYER');
    const other = await t.device('other', 'PLAYER');
    const tv = await t.device('tv', 'DISPLAY');
    const tablet = await t.device('tablet', 'INTERACTIVE');
    await phone.client.post('/api/v1/devices/me/character', {
      body: { characterId: mira },
      view: 'player',
    });
    await other.client.post('/api/v1/devices/me/character', {
      body: { characterId: bran },
      view: 'player',
    });
    await until(() => picker(phone.listening).ownCharacterId === mira, 'the claim');
    // Every device that is checked below must have heard of both claims, or an old snapshot reads as a leak.
    const heard = (all: { held: boolean }[]) => all.filter((c) => c.held).length === 2;
    await until(() => heard(display(tv.listening)), 'both claims on the TV');
    await until(() => heard(display(tablet.listening)), 'both claims on the tablet');
    await until(
      () => picker(phone.listening).characters.filter((c) => c.portrait === null).length === 1,
      'the other claim on the phone',
    );

    const seen = (l: Listening) =>
      Object.fromEntries(picker(l).characters.map((c) => [c.name, c.portrait]));
    expect(seen(phone.listening)).toEqual({
      Mira: urls.Mira,
      Bran: null, // held by another phone
      Cass: urls.Cass,
    });
    for (const screen of [tv, tablet])
      expect(display(screen.listening).map((c) => [c.name, c.portrait])).toEqual([
        ['Mira', null],
        ['Bran', null],
        ['Cass', urls.Cass],
      ]);

    // The picture route follows the snapshot: whatever the device was not told, it cannot fetch.
    expect((await fetchPortrait(phone.client, urls.Mira!)).status).toBe(200);
    expect((await fetchPortrait(phone.client, urls.Cass!)).status).toBe(200);
    expect((await fetchPortrait(phone.client, urls.Bran!)).status).toBe(404);
    expect((await fetchPortrait(tv.client, urls.Cass!)).status).toBe(200);
    expect((await fetchPortrait(tv.client, urls.Mira!)).status).toBe(404);
    expect((await fetchPortrait(tablet.client, urls.Bran!)).status).toBe(404);
    const stranger = new TestClient(t.lan, 'stranger');
    await stranger.join();
    expect((await fetchPortrait(stranger, urls.Cass!)).status).toBe(404);
    expect((await fetchPortrait(new TestClient(t.lan, 'nobody'), urls.Cass!)).status).toBe(404);

    // Once Bran's phone holds him, nothing but that phone is told his picture's address (the snapshots before the
    // claim, when he was still free, are not searched).
    expectNoSecret(
      urls.Bran!,
      [
        ['phone', phone],
        ['tv', tv],
        ['tablet', tablet],
      ].map(([label, d]) => ({
        label: `${label as string} snapshot`,
        payload: (d as typeof phone).listening.snapshots.at(-1),
      })),
    );
  });
});
