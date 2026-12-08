import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  errorEnvelopeSchema,
  gmDevicesResponseSchema,
  gmHandoutsModuleSchema,
} from '@innboard/contracts';
import { expectNoSecret, pngBytes, quadrants } from '@innboard/test-utils';
import {
  bootTestServer,
  gmClientFor,
  openSocket,
  TestClient,
  until,
  type Listening,
  type TestServer,
} from '../../src/harness/test-server.js';

/*
 * Pictures on the phone and on the screens (ticket 07, ADR-028), driven from outside as a device would: HTTP for
 * the GM, the snapshot and the gated image route for the table. The rule under test: a picture is downloadable by
 * the GM always, by a phone only while it holds a granted character and the handout is published, by a tablet or
 * a TV only while its target shows it, and by nobody else, who gets the very 404 of an unknown id.
 */

const servers: TestServer[] = [];
const sockets: Listening[] = [];

afterEach(async () => {
  for (const listening of sockets.splice(0)) listening.socket.close();
  for (const server of servers.splice(0).reverse()) await server.close();
});

const errorOf = (reply: { json: unknown }) => errorEnvelopeSchema.parse(reply.json).error;
const idOf = (reply: { json: unknown }) => (reply.json as { data: { id: string } }).data.id;
const same = (a: Uint8Array, b: Uint8Array) => Buffer.from(a).equals(Buffer.from(b));

const PORTRAIT = pngBytes(210, 140, quadrants(210, 140));
const LETTER = pngBytes(140, 210, () => [200, 180, 120]);

interface ShownPicture {
  id: string;
  contentType: string;
  image?: { url: string; width: number; height: number };
  updatedAt: string;
}

async function table() {
  const test = await bootTestServer();
  servers.push(test);
  const lan = await test.startSession();
  const gm = await gmClientFor(test.server.url);

  const deviceIdOf = async (shortId: string) =>
    gmDevicesResponseSchema
      .parse((await gm.get('/api/v1/devices')).json)
      .data.find((d) => d.shortId === shortId)!.id;
  const device = async (label: string, deviceClass?: string) => {
    const client = new TestClient(lan, label);
    const shortId = await client.join();
    const id = await deviceIdOf(shortId);
    if (deviceClass)
      await gm.post(`/api/v1/devices/${id}/assign`, { body: { deviceClass }, view: 'gm' });
    return { client, shortId, id };
  };
  const listen = async (view: string, client: TestClient) => {
    const listening = await openSocket(lan, view, client);
    sockets.push(listening);
    await until(() => listening.snapshots.length > 0, `${view}'s first snapshot`);
    return listening;
  };
  const character = async (name: string) =>
    idOf(await gm.post('/api/v1/characters', { body: { name }, view: 'gm' }));
  const claim = (client: TestClient, characterId: string) =>
    client.post('/api/v1/devices/me/character', { body: { characterId }, view: 'player' });

  const picture = async (title: string, bytes: Uint8Array = PORTRAIT) =>
    idOf(
      await gm.post(`/api/v1/handouts/image?title=${encodeURIComponent(title)}`, {
        bytes,
        contentType: 'image/png',
        view: 'gm',
      }),
    );
  const replace = (id: string, bytes: Uint8Array) =>
    gm.put(`/api/v1/handouts/${id}/image`, { bytes, contentType: 'image/png', view: 'gm' });
  const library = async () =>
    gmHandoutsModuleSchema.parse(
      ((await gm.get('/api/v1/handouts')).json as { data: unknown }).data,
    ).handouts;
  const urlOf = async (id: string) => (await library()).find((h) => h.id === id)!.image!.url;
  const act = (id: string, action: 'publish' | 'archive' | 'unarchive') =>
    gm.post(`/api/v1/handouts/${id}/${action}`, { view: 'gm' });
  const grant = (id: string, characterId: string) =>
    gm.put(`/api/v1/handouts/${id}/grants/${characterId}`);
  const show = (target: string, handoutId: string | null) =>
    gm.put(`/api/v1/table/screens/${target}/handout`, { body: { handoutId } });

  /** A phone, with what it receives. */
  const phone = async (label: string, characterId?: string) => {
    const made = await device(label, 'PLAYER');
    if (characterId) expect((await claim(made.client, characterId)).status).toBe(200);
    const listening = await listen('player', made.client);
    const handouts = (): ShownPicture[] =>
      (listening.snapshots.at(-1)!.modules.handouts as { handouts: ShownPicture[] }).handouts;
    return { ...made, listening, handouts };
  };
  const screen = async (label: string, deviceClass: 'INTERACTIVE' | 'DISPLAY') => {
    const made = await device(label, deviceClass);
    const listening = await listen(
      deviceClass === 'INTERACTIVE' ? 'interactive' : 'display',
      made.client,
    );
    const shown = (): ShownPicture | null =>
      (listening.snapshots.at(-1)!.modules.handouts as { shown: ShownPicture | null }).shown;
    return { ...made, listening, shown };
  };
  const files = () => readdirSync(join(test.assetsDir(), 'images'));

  return {
    test,
    lan,
    gm,
    device,
    listen,
    character,
    claim,
    picture,
    replace,
    library,
    urlOf,
    act,
    grant,
    show,
    phone,
    screen,
    files,
  };
}

/** The answer of an unknown id, which a hidden picture must match byte for byte (but for the request id). */
async function expectHidden(client: TestClient, url: string) {
  const reply = await client.get(url);
  expect(reply.status).toBe(404);
  expect(errorOf(reply).code).toBe('NOT_FOUND');
  expect(reply.headers.get('cache-control')).toBe('private, no-store');
  const unknown = await client.get('/api/v1/handouts/does-not-exist/image');
  const shape = (r: { json: unknown }) => {
    const { requestId: _requestId, ...rest } = errorOf(r);
    return JSON.stringify(rest);
  };
  expect(shape(reply)).toBe(shape(unknown));
}

async function expectPicture(client: TestClient, url: string, bytes: Uint8Array) {
  const reply = await client.get(url);
  expect(reply.status).toBe(200);
  expect(same(reply.bytes, bytes)).toBe(true);
  expect(reply.headers.get('cache-control')).toBe('private, no-store');
  expect(reply.headers.get('x-content-type-options')).toBe('nosniff');
}

describe('a picture on the phone', () => {
  it('a published, granted picture reaches the phone with its address and pixel size, and the phone can download it', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    const id = await t.picture('The garrison');
    await t.grant(id, mira);
    const p = await t.phone('mira', mira);
    expect(p.handouts()).toEqual([]);

    await t.act(id, 'publish');
    await until(() => p.handouts().length === 1, 'the picture on the phone');
    const [handout] = p.handouts();
    expect(handout).toMatchObject({ id, contentType: 'IMAGE', image: { width: 210, height: 140 } });
    expect(Object.keys(handout!).sort()).toEqual([
      'contentType',
      'description',
      'id',
      'image',
      'title',
      'updatedAt',
    ]);
    expect(handout!.image!.url).toBe(await t.urlOf(id));
    await expectPicture(p.client, handout!.image!.url, PORTRAIT);
  });

  it('is closed to a draft, a phone without the grant and a phone without a character', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    const jon = await t.character('Jon');
    const id = await t.picture('The garrison');
    const url = await t.urlOf(id);
    const miraPhone = await t.phone('mira', mira);
    const jonPhone = await t.phone('jon', jon);
    const bare = await t.phone('bare');

    await t.grant(id, mira);
    await expectHidden(miraPhone.client, url); // granted, but a draft
    await t.act(id, 'publish');
    await until(() => miraPhone.handouts().length === 1, 'the picture on Mira');
    await expectPicture(miraPhone.client, url, PORTRAIT);
    await expectHidden(jonPhone.client, url); // published, granted to another character
    await expectHidden(bare.client, url); // no character
    expect(jonPhone.handouts()).toEqual([]);
  });

  it('each of revoke, archive, freeing the character and delete closes the picture on the very next request', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    const id = await t.picture('The garrison');
    const url = await t.urlOf(id);
    await t.grant(id, mira);
    await t.act(id, 'publish');
    const p = await t.phone('mira', mira);
    await expectPicture(p.client, url, PORTRAIT);

    expect((await t.gm.delete(`/api/v1/handouts/${id}/grants/${mira}`)).status).toBe(204);
    await expectHidden(p.client, url);
    await t.grant(id, mira);
    await expectPicture(p.client, url, PORTRAIT);

    await t.act(id, 'archive');
    await expectHidden(p.client, url);
    await t.act(id, 'unarchive');
    await t.act(id, 'publish');
    await expectPicture(p.client, url, PORTRAIT);

    await t.gm.delete(`/api/v1/devices/${p.id}/character`);
    await expectHidden(p.client, url);
    expect((await t.claim(p.client, mira)).status).toBe(200);
    await expectPicture(p.client, url, PORTRAIT);

    expect((await t.gm.delete(`/api/v1/handouts/${id}`)).status).toBe(204);
    await expectHidden(p.client, url);
  });

  it('replacing a picture updates the phone in place: same id, a new address, the new pixels', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    const id = await t.picture('The garrison');
    await t.grant(id, mira);
    await t.act(id, 'publish');
    const p = await t.phone('mira', mira);
    await until(() => p.handouts().length === 1, 'the picture on the phone');
    const before = p.handouts()[0]!;

    await t.replace(id, LETTER);
    await until(() => p.handouts()[0]?.image?.width === 140, 'the new picture on the phone');
    const after = p.handouts()[0]!;
    expect(after.id).toBe(before.id);
    expect(after.image!.url).not.toBe(before.image!.url);
    await expectPicture(p.client, after.image!.url, LETTER);
  });
});

describe('a picture on the screens', () => {
  it('opens only to the screen showing it, and closes on "Back to the map"', async () => {
    const t = await table();
    const id = await t.picture('The garrison');
    const url = await t.urlOf(id);
    await t.act(id, 'publish');
    const tablet = await t.screen('tablet', 'INTERACTIVE');
    const tv = await t.screen('tv', 'DISPLAY');
    const otherTv = await t.screen('other tv', 'DISPLAY');
    await expectHidden(tablet.client, url);
    await expectHidden(tv.client, url);

    expect((await t.show(tv.id, id)).status).toBe(204);
    await until(() => tv.shown() !== null, 'the picture on the TV');
    expect(tv.shown()).toMatchObject({
      id,
      contentType: 'IMAGE',
      image: { width: 210, height: 140 },
    });
    await expectPicture(tv.client, tv.shown()!.image!.url, PORTRAIT);
    await expectHidden(tablet.client, url); // another target
    await expectHidden(otherTv.client, url);
    expect(tablet.shown()).toBeNull();

    expect((await t.show('interactive', id)).status).toBe(204);
    await until(() => tablet.shown() !== null, 'the picture on the tablet');
    await expectPicture(tablet.client, url, PORTRAIT);

    expect((await t.show(tv.id, null)).status).toBe(204);
    await expectHidden(tv.client, url);
    await expectPicture(tablet.client, url, PORTRAIT);
    expect((await t.show('interactive', null)).status).toBe(204);
    await expectHidden(tablet.client, url);
  });

  it('archiving the handout, or giving the TV another class, closes the picture at once', async () => {
    const t = await table();
    const id = await t.picture('The garrison');
    const url = await t.urlOf(id);
    await t.act(id, 'publish');
    const tv = await t.screen('tv', 'DISPLAY');

    await t.show(tv.id, id);
    await expectPicture(tv.client, url, PORTRAIT);
    await t.act(id, 'archive');
    await expectHidden(tv.client, url);

    await t.act(id, 'unarchive');
    await t.act(id, 'publish');
    await t.show(tv.id, id);
    await expectPicture(tv.client, url, PORTRAIT);
    await t.gm.post(`/api/v1/devices/${tv.id}/assign`, {
      body: { deviceClass: 'PLAYER' },
      view: 'gm',
    });
    await expectHidden(tv.client, url);
  });

  it('replacing a shown picture updates the screen in place', async () => {
    const t = await table();
    const id = await t.picture('The garrison');
    await t.act(id, 'publish');
    const tv = await t.screen('tv', 'DISPLAY');
    await t.show(tv.id, id);
    await until(() => tv.shown() !== null, 'the picture on the TV');
    const before = tv.shown()!;

    await t.replace(id, LETTER);
    await until(() => tv.shown()?.image?.width === 140, 'the new picture on the TV');
    expect(tv.shown()!.id).toBe(id);
    expect(tv.shown()!.image!.url).not.toBe(before.image!.url);
    await expectPicture(tv.client, tv.shown()!.image!.url, LETTER);
  });
});

describe('the secret-search gate for pictures', () => {
  it('a picture granted only to another character, or not shown on a screen, never reaches a device, nor can it be downloaded', async () => {
    const t = await table();
    const TITLE = 'Marker-picture-9e41';
    const mira = await t.character('Mira');
    const jon = await t.character('Jon');
    const hidden = await t.picture(TITLE);
    await t.grant(hidden, jon);
    await t.act(hidden, 'publish');
    const url = await t.urlOf(hidden);

    const miraPhone = await t.phone('mira', mira);
    const bare = await t.phone('bare');
    const tablet = await t.screen('tablet', 'INTERACTIVE');
    const tv = await t.screen('tv', 'DISPLAY');
    const waiting = await t.device('waiting');
    const clients = [miraPhone.client, bare.client, tablet.client, tv.client, waiting.client];

    for (const client of clients) {
      await client.get('/api/v1/handouts');
      await expectHidden(client, url);
    }
    const [file] = t.files();
    const k = new URL(url, 'http://x').searchParams.get('k')!;
    for (const secret of [TITLE, hidden, url, k, file!])
      for (const client of clients) expectNoSecret(secret, client.received);
    expect(miraPhone.handouts()).toEqual([]);
    expect(tablet.shown()).toBeNull();
    expect(tv.shown()).toBeNull();
  });
});
