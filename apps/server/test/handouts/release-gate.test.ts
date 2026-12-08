import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { gmDevicesResponseSchema, gmHandoutsModuleSchema } from '@innboard/contracts';
import { expectNoSecret, pngBytes, quadrants } from '@innboard/test-utils';
import {
  bootTestServer,
  gmClientFor,
  openSocket,
  sleep,
  TestClient,
  until,
  type Listening,
  type TestServer,
} from '../../src/harness/test-server.js';

/*
 * The final secret-search pass of release 0.5 (ticket 08, ADR-028). One table with everything the handouts
 * feature can hide: a GM note on every handout, a draft, an archived handout, a handout granted only to another
 * character, a picture and its address, and a label on every device. Then every non-GM device (two phones holding
 * different characters, a phone without one, the tablet, two TVs, a waiting device) asks for everything it can and
 * the search runs over all it received, snapshots and responses. A device may find exactly what is its own to see.
 */

const servers: TestServer[] = [];
const sockets: Listening[] = [];

afterEach(async () => {
  for (const listening of sockets.splice(0)) listening.socket.close();
  for (const server of servers.splice(0).reverse()) await server.close();
});

const idOf = (reply: { json: unknown }) => (reply.json as { data: { id: string } }).data.id;

/** A marker unique to one handout and one field, so a hit names the field that leaked. */
const mark = (handout: string, field: string) => `Marker-${handout}-${field}-7d3a`;

const documentOf = (handout: string) => ({
  title: mark(handout, 'title'),
  description: mark(handout, 'description'),
  gmNotes: mark(handout, 'gmNotes'),
  document: {
    heading: mark(handout, 'heading'),
    subtitle: mark(handout, 'subtitle'),
    sections: [{ label: mark(handout, 'label'), text: mark(handout, 'text') }],
    quote: mark(handout, 'quote'),
  },
});

/** Every field of a handout the table may be shown (never its GM notes). */
const PUBLIC_FIELDS = ['title', 'description', 'heading', 'subtitle', 'label', 'text', 'quote'];
const publicMarkers = (handout: string) => PUBLIC_FIELDS.map((field) => mark(handout, field));

describe('the secret-search gate of release 0.5', () => {
  it('every device finds only what is its own to see, and no GM note, label, draft or foreign picture', async () => {
    const test = await bootTestServer();
    servers.push(test);
    const lan = await test.startSession();
    const gm = await gmClientFor(test.server.url);

    const deviceIdOf = async (shortId: string) =>
      gmDevicesResponseSchema
        .parse((await gm.get('/api/v1/devices')).json)
        .data.find((d) => d.shortId === shortId)!.id;
    const device = async (name: string, deviceClass?: string) => {
      const client = new TestClient(lan, name);
      const shortId = await client.join();
      const id = await deviceIdOf(shortId);
      if (deviceClass)
        await gm.post(`/api/v1/devices/${id}/assign`, { body: { deviceClass }, view: 'gm' });
      const label = mark(`label-of-${name}`, 'device');
      expect((await gm.patch(`/api/v1/devices/${id}`, { body: { label } })).status).toBe(200);
      return { name, client, id, shortId, label };
    };
    const listen = async (view: string, client: TestClient) => {
      const listening = await openSocket(lan, view, client);
      sockets.push(listening);
      await until(() => listening.snapshots.length > 0, `${view}'s first snapshot`);
      return listening;
    };
    const character = async (name: string) =>
      idOf(await gm.post('/api/v1/characters', { body: { name }, view: 'gm' }));
    const document = async (handout: string) =>
      idOf(await gm.post('/api/v1/handouts', { body: documentOf(handout), view: 'gm' }));
    const act = (id: string, action: 'publish' | 'archive') =>
      gm.post(`/api/v1/handouts/${id}/${action}`, { view: 'gm' });
    const grant = (id: string, characterId: string) =>
      gm.put(`/api/v1/handouts/${id}/grants/${characterId}`);

    const mira = await character('Mira');
    const jon = await character('Jon');

    // One handout of every kind the table must not mix up.
    const forMira = await document('for-mira');
    await grant(forMira, mira);
    await act(forMira, 'publish');
    const forJon = await document('for-jon');
    await grant(forJon, jon);
    await act(forJon, 'publish');
    const draft = await document('draft');
    await grant(draft, mira);
    await grant(draft, jon);
    const archived = await document('archived');
    await grant(archived, mira);
    await act(archived, 'publish');
    await act(archived, 'archive');
    const onTvA = await document('on-tv-a');
    await act(onTvA, 'publish');
    const onTablet = await document('on-tablet');
    await act(onTablet, 'publish');
    const notShown = await document('unshown');
    await act(notShown, 'publish');

    const PICTURE = mark('picture', 'title');
    const picture = idOf(
      await gm.post(`/api/v1/handouts/image?title=${encodeURIComponent(PICTURE)}`, {
        bytes: pngBytes(210, 140, quadrants(210, 140)),
        contentType: 'image/png',
        view: 'gm',
      }),
    );
    await grant(picture, jon);
    await act(picture, 'publish');
    const library = gmHandoutsModuleSchema.parse(
      ((await gm.get('/api/v1/handouts')).json as { data: unknown }).data,
    ).handouts;
    const pictureUrl = library.find((h) => h.id === picture)!.image!.url;
    const pictureKey = new URL(pictureUrl, 'http://x').searchParams.get('k')!;
    const [pictureFile] = readdirSync(join(test.assetsDir(), 'images'));

    // Every kind of device, with a label.
    const miraPhone = await device('mira-phone', 'PLAYER');
    const jonPhone = await device('jon-phone', 'PLAYER');
    const barePhone = await device('bare-phone', 'PLAYER');
    const tablet = await device('tablet', 'INTERACTIVE');
    const tvA = await device('tv-a', 'DISPLAY');
    const tvB = await device('tv-b', 'DISPLAY');
    const waiting = await device('waiting');
    for (const [who, characterId] of [
      [miraPhone, mira],
      [jonPhone, jon],
    ] as const) {
      expect(
        (
          await who.client.post('/api/v1/devices/me/character', {
            body: { characterId },
            view: 'player',
          })
        ).status,
      ).toBe(200);
    }
    const everyone = [miraPhone, jonPhone, barePhone, tablet, tvA, tvB, waiting];
    const views = new Map<string, string>([
      [miraPhone.name, 'player'],
      [jonPhone.name, 'player'],
      [barePhone.name, 'player'],
      [tablet.name, 'interactive'],
      [tvA.name, 'display'],
      [tvB.name, 'display'],
    ]);
    for (const who of everyone) {
      const view = views.get(who.name);
      if (view) await listen(view, who.client);
    }
    await gm.put(`/api/v1/table/screens/${tvA.id}/handout`, { body: { handoutId: onTvA } });
    await gm.put('/api/v1/table/screens/interactive/handout', { body: { handoutId: onTablet } });
    await sleep(300);

    // Each device asks for everything it could ask for, so responses are searched as well as snapshots.
    for (const who of everyone) {
      await who.client.get('/api/v1/handouts');
      await who.client.get('/api/v1/devices');
      for (const id of [picture, forMira, forJon, draft, archived, onTvA, onTablet, notShown])
        await who.client.get(`/api/v1/handouts/${id}/image`);
      await who.client.get(pictureUrl);
    }

    // What each device may legitimately find: its own handouts and what its screen shows, never a note or a label.
    const mayFind = new Map<string, string[]>([
      [miraPhone.name, publicMarkers('for-mira')],
      // Jon holds the picture, so its address and key are his; the file's name on disk never reaches anyone.
      [jonPhone.name, [...publicMarkers('for-jon'), PICTURE, pictureUrl, pictureKey]],
      [barePhone.name, []],
      [tablet.name, publicMarkers('on-tablet')],
      [tvA.name, publicMarkers('on-tv-a')],
      [tvB.name, []],
      [waiting.name, []],
    ]);
    const handouts = [
      'for-mira',
      'for-jon',
      'draft',
      'archived',
      'on-tv-a',
      'on-tablet',
      'unshown',
    ];
    const everySecret = [
      ...handouts.flatMap((h) => [mark(h, 'gmNotes'), ...publicMarkers(h)]),
      PICTURE,
      pictureUrl,
      pictureKey,
      pictureFile!,
      ...everyone.map((who) => who.label),
    ];
    for (const who of everyone) {
      const own = mayFind.get(who.name)!;
      for (const secret of everySecret) {
        if (own.includes(secret)) continue;
        expectNoSecret(secret, who.client.received);
      }
    }

    // Guard against a vacuous pass: the devices that may find something do find it.
    const found = (who: (typeof everyone)[number], text: string) =>
      expect(
        JSON.stringify(who.client.received.map((r) => r.payload)),
        `${who.name} should have received ${text}`,
      ).toContain(text);
    found(miraPhone, mark('for-mira', 'title'));
    found(jonPhone, mark('for-jon', 'title'));
    found(jonPhone, PICTURE);
    found(tablet, mark('on-tablet', 'title'));
    found(tvA, mark('on-tv-a', 'title'));
  });
});
