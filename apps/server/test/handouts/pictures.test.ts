import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  errorEnvelopeSchema,
  gmDevicesResponseSchema,
  gmHandoutsModuleSchema,
  type GmHandout,
} from '@innboard/contracts';
import { expectNoSecret, pngBytes, pngHeaderOnly, quadrants } from '@innboard/test-utils';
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
import { rawUpload } from '../support/upload.js';

const servers: TestServer[] = [];
const sockets: Listening[] = [];

afterEach(async () => {
  for (const listening of sockets.splice(0)) listening.socket.close();
  for (const server of servers.splice(0).reverse()) await server.close();
});

const errorOf = (reply: { json: unknown }) => errorEnvelopeSchema.parse(reply.json).error;
const idOf = (reply: { json: unknown }) => (reply.json as { data: { id: string } }).data.id;

/** Two different pictures, so a replacement is visible in the bytes. */
const PORTRAIT = pngBytes(210, 140, quadrants(210, 140));
const LETTER = pngBytes(140, 210, () => [200, 180, 120]);

/** A running table with the GM, and helpers for devices and picture handouts. */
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
    if (deviceClass) {
      await gm.post(`/api/v1/devices/${await deviceIdOf(shortId)}/assign`, {
        body: { deviceClass },
        view: 'gm',
      });
    }
    return { client, shortId };
  };
  const listen = async (view: string, client: TestClient) => {
    const listening = await openSocket(lan, view, client);
    sockets.push(listening);
    return listening;
  };
  const createPicture = (title: string, bytes: Uint8Array = PORTRAIT, contentType = 'image/png') =>
    gm.post(`/api/v1/handouts/image?title=${encodeURIComponent(title)}`, {
      bytes,
      contentType,
      view: 'gm',
    });
  const library = async (): Promise<GmHandout[]> =>
    gmHandoutsModuleSchema.parse(
      ((await gm.get('/api/v1/handouts')).json as { data: unknown }).data,
    ).handouts;

  /** The picture files on disk: what a refused upload must not leave behind. */
  const files = (): string[] => {
    const folder = join(test.assetsDir(), 'images');
    return existsSync(folder) ? readdirSync(folder) : [];
  };

  return { test, lan, gm, device, listen, createPicture, library, files };
}

describe('creating a picture handout', () => {
  it('the GM uploads a PNG, and it waits in the library as a draft picture with its address and pixel size', async () => {
    const t = await table();
    const reply = await t.createPicture('The garrison');
    expect(reply.status).toBe(201);

    const [handout, ...others] = await t.library();
    expect(others).toEqual([]);
    expect(handout).toMatchObject({
      id: idOf(reply),
      title: 'The garrison',
      description: '',
      gmNotes: '',
      contentType: 'IMAGE',
      status: 'DRAFT',
      document: null,
      image: { width: 210, height: 140 },
    });
    expect(handout!.image!.url).toMatch(
      new RegExp(
        `^/api/v1/campaigns/[0-9a-f-]{36}/handouts/${idOf(reply)}/image\\?k=[0-9a-f]{12}$`,
      ),
    );
  });
});

describe('refusing an upload', () => {
  it('what is not a PNG or JPEG is ASSET_INVALID, whatever it is called or declared to be, and nothing is stored', async () => {
    const t = await table();
    const svg = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"/>',
    );
    for (const [bytes, contentType] of [
      [svg, 'image/png'],
      [new TextEncoder().encode('GIF89a\x01\x00\x01\x00'), 'image/jpeg'],
      [new Uint8Array(500), 'application/octet-stream'],
    ] as const) {
      const reply = await t.createPicture('Not a picture', bytes, contentType);
      expect(reply.status, contentType).toBe(422);
      expect(errorOf(reply)).toMatchObject({
        code: 'ASSET_INVALID',
        details: [{ code: 'NOT_AN_IMAGE' }],
      });
    }
    expect(await t.library()).toEqual([]);
    expect(t.files()).toEqual([]);
  });

  it('a bad title, an unsupported content type and an empty body change nothing and leave no file', async () => {
    const t = await table();
    const empty = await t.createPicture('   ');
    expect(empty.status).toBe(400);
    expect(errorOf(empty)).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(errorOf(empty).details).toContainEqual(
      expect.objectContaining({ field: 'title', code: 'REQUIRED' }),
    );
    const missing = await t.gm.post('/api/v1/handouts/image', {
      bytes: PORTRAIT,
      contentType: 'image/png',
      view: 'gm',
    });
    expect(errorOf(missing).details).toContainEqual(
      expect.objectContaining({ field: 'title', code: 'REQUIRED' }),
    );
    const long = await t.createPicture('x'.repeat(81));
    expect(errorOf(long).details).toContainEqual(
      expect.objectContaining({ field: 'title', code: 'TOO_LONG', params: { max: 80 } }),
    );

    const json = await t.gm.post('/api/v1/handouts/image?title=Json', {
      body: { not: 'a picture' },
      view: 'gm',
    });
    expect(json.status).toBe(415);
    expect((await t.createPicture('Empty', new Uint8Array(0))).status).toBe(422);

    expect(await t.library()).toEqual([]);
    expect(t.files()).toEqual([]);
  });

  it('a picture that is too small or has too many pixels is refused for the same reasons as a map', async () => {
    const t = await table();
    const tiny = await t.createPicture('Tiny', pngHeaderOnly(63, 300));
    expect(tiny.status).toBe(422);
    expect(errorOf(tiny)).toMatchObject({
      code: 'ASSET_INVALID',
      details: [{ code: 'IMAGE_TOO_SMALL' }],
    });
    // The same pixel limit as maps: 100 million.
    const huge = await t.createPicture('Huge', pngHeaderOnly(10001, 10001));
    expect(huge.status).toBe(422);
    expect(errorOf(huge)).toMatchObject({
      code: 'ASSET_INVALID',
      details: [{ code: 'IMAGE_TOO_LARGE' }],
    });
    expect(await t.library()).toEqual([]);
    expect(t.files()).toEqual([]);
  });

  it('a file over 30 MB is refused before it is read (413, or a reset), stores nothing, and the server carries on', async () => {
    const t = await table();
    const big = new Uint8Array(31 * 1024 * 1024);
    big.set(pngHeaderOnly(300, 300));
    // The server refuses before reading the body and closes the connection: depending on timing the client sees the
    // 413 or a reset, which is why the console checks the size first. Either is a refusal.
    const reply = await rawUpload(
      t.test.server.url,
      '/api/v1/handouts/image?title=Big',
      big,
      t.gm.cookieHeader(),
    );
    if (reply.reset) expect(reply.status).toBe(0);
    else {
      expect(reply.status).toBe(413);
      expect(JSON.parse(reply.text).error.code).toBe('PAYLOAD_TOO_LARGE');
    }
    expect(await t.library()).toEqual([]);
    expect(t.files()).toEqual([]);
    expect((await t.createPicture('Afterwards')).status).toBe(201);
  });
});

describe('replacing a picture', () => {
  const put = (
    t: Awaited<ReturnType<typeof table>>,
    id: string,
    bytes: Uint8Array,
    contentType = 'image/png',
  ) => t.gm.put(`/api/v1/handouts/${id}/image`, { bytes, contentType, view: 'gm' });

  it('keeps the handout, its title and its notes, and changes the picture, its address and its size', async () => {
    const t = await table();
    const id = idOf(await t.createPicture('The garrison'));
    await t.gm.patch(`/api/v1/handouts/${id}`, {
      body: { description: 'Seen from the hill.', gmNotes: 'Forty soldiers.' },
    });
    const before = (await t.library())[0]!;
    t.test.clock.advance(60_000);

    expect((await put(t, id, LETTER)).status).toBe(204);

    const [after, ...others] = await t.library();
    expect(others).toEqual([]);
    expect(after).toMatchObject({
      id,
      title: 'The garrison',
      description: 'Seen from the hill.',
      gmNotes: 'Forty soldiers.',
      status: 'DRAFT',
      contentType: 'IMAGE',
      createdAt: before.createdAt,
      image: { width: 140, height: 210 },
    });
    // A new fingerprint tells every client the picture changed; updatedAt moves with it.
    expect(after!.image!.url).not.toBe(before.image!.url);
    expect(Date.parse(after!.updatedAt) - Date.parse(before.updatedAt)).toBe(60_000);
    // The old file is gone: only the new picture is kept.
    expect(t.files()).toHaveLength(1);
  });

  it('refuses what is not an image, an unknown handout and a document handout, and changes nothing', async () => {
    const t = await table();
    const id = idOf(await t.createPicture('The garrison'));
    const card = idOf(
      await t.gm.post('/api/v1/handouts', {
        body: { title: 'Card', document: { heading: 'H' } },
        view: 'gm',
      }),
    );
    const before = await t.library();
    const filesBefore = t.files();

    const notAnImage = await put(t, id, new Uint8Array(500), 'application/octet-stream');
    expect(notAnImage.status).toBe(422);
    expect(errorOf(notAnImage)).toMatchObject({
      code: 'ASSET_INVALID',
      details: [{ code: 'NOT_AN_IMAGE' }],
    });

    const unknown = await put(t, 'nope', LETTER);
    expect(unknown.status).toBe(404);
    expect(errorOf(unknown).code).toBe('HANDOUT_NOT_FOUND');

    // A document has no picture to replace: refused before the file is stored.
    const onDocument = await put(t, card, LETTER);
    expect(onDocument.status).toBe(422);
    expect(errorOf(onDocument).code).toBe('BUSINESS_RULE_VIOLATION');

    expect(await t.library()).toEqual(before);
    expect(t.files()).toEqual(filesBefore);
  });

  it('a file over 30 MB is refused before it is read, and the picture stays', async () => {
    const t = await table();
    const id = idOf(await t.createPicture('The garrison'));
    const before = await t.library();
    const big = new Uint8Array(31 * 1024 * 1024);
    big.set(pngHeaderOnly(300, 300));
    const reply = await rawUpload(
      t.test.server.url,
      `/api/v1/handouts/${id}/image`,
      big,
      t.gm.cookieHeader(),
      'PUT',
    );
    if (reply.reset) expect(reply.status).toBe(0);
    else {
      expect(reply.status).toBe(413);
      expect(JSON.parse(reply.text).error.code).toBe('PAYLOAD_TOO_LARGE');
    }
    expect(await t.library()).toEqual(before);
    expect(t.files()).toHaveLength(1);
    expect((await put(t, id, LETTER)).status).toBe(204);
  });

  it('survives a restart', async () => {
    const t = await table();
    await t.createPicture('The garrison');
    const before = await t.library();
    const restarted = await t.test.restart();
    servers.splice(servers.indexOf(t.test), 1, restarted);
    const gm = await gmClientFor(restarted.server.url);
    expect(
      gmHandoutsModuleSchema.parse(
        ((await gm.get('/api/v1/handouts')).json as { data: unknown }).data,
      ).handouts,
    ).toEqual(before);
  });
});

describe('a picture file is kept while anything uses it', () => {
  const put = (t: Awaited<ReturnType<typeof table>>, id: string, bytes: Uint8Array) =>
    t.gm.put(`/api/v1/handouts/${id}/image`, { bytes, contentType: 'image/png', view: 'gm' });
  const aMap = async (t: Awaited<ReturnType<typeof table>>, bytes: Uint8Array) => {
    const dungeon = idOf(
      await t.gm.post('/api/v1/dungeons', { body: { name: 'Keep' }, view: 'gm' }),
    );
    return idOf(
      await t.gm.post(`/api/v1/maps?name=Hall&dungeonId=${dungeon}`, {
        bytes,
        contentType: 'image/png',
        view: 'gm',
      }),
    );
  };

  it('deleting a handout removes its file, unless another handout holds the same bytes', async () => {
    const t = await table();
    const a = idOf(await t.createPicture('One'));
    const b = idOf(await t.createPicture('Same bytes'));
    expect(t.files()).toHaveLength(1);

    expect((await t.gm.delete(`/api/v1/handouts/${a}`)).status).toBe(204);
    expect(t.files()).toHaveLength(1);
    expect((await t.library()).map((h) => h.id)).toEqual([b]);
    expect((await t.library())[0]!.image).not.toBeNull();

    expect((await t.gm.delete(`/api/v1/handouts/${b}`)).status).toBe(204);
    expect(t.files()).toEqual([]);
  });

  it('replacing a picture removes the old file, unless another handout holds the same bytes', async () => {
    const t = await table();
    const a = idOf(await t.createPicture('One'));
    const b = idOf(await t.createPicture('Same bytes'));
    expect((await put(t, a, LETTER)).status).toBe(204);
    expect(t.files()).toHaveLength(2);
    expect((await put(t, b, LETTER)).status).toBe(204);
    expect(t.files()).toHaveLength(1);
    // Putting back the very same picture changes nothing on disk.
    expect((await put(t, b, LETTER)).status).toBe(204);
    expect(t.files()).toHaveLength(1);
  });

  it('a map holding the same bytes keeps the file, whichever goes first', async () => {
    const t = await table();
    const handout = idOf(await t.createPicture('Portrait'));
    const map = await aMap(t, PORTRAIT);
    expect(t.files()).toHaveLength(1);

    // The handout goes: the map still has its picture.
    expect((await t.gm.delete(`/api/v1/handouts/${handout}`)).status).toBe(204);
    expect(t.files()).toHaveLength(1);
    expect((await t.gm.get(`/api/v1/maps/${map}/image`)).bytes).toEqual(PORTRAIT);

    // And the other way round: a handout takes a picture a map holds, then moves on.
    const again = idOf(await t.createPicture('Portrait again'));
    expect((await put(t, again, LETTER)).status).toBe(204);
    expect(t.files()).toHaveLength(2);
    expect((await t.gm.get(`/api/v1/maps/${map}/image`)).bytes).toEqual(PORTRAIT);
    expect((await t.gm.delete(`/api/v1/handouts/${again}`)).status).toBe(204);
    expect(t.files()).toHaveLength(1);
  });

  it('a map replacing its picture keeps the file a handout still uses', async () => {
    const t = await table();
    const map = await aMap(t, PORTRAIT);
    const handout = idOf(await t.createPicture('Portrait'));
    expect(
      (
        await t.gm.put(`/api/v1/maps/${map}/image`, {
          bytes: LETTER,
          contentType: 'image/png',
          view: 'gm',
        })
      ).status,
    ).toBe(204);
    expect(t.files()).toHaveLength(2);
    expect((await t.library())[0]).toMatchObject({
      id: handout,
      image: { width: 210, height: 140 },
    });
  });
});

describe('who may download a picture', () => {
  /** The error as a client sees it, without the one thing that differs per request. */
  const shape = (reply: { json: unknown }) => {
    const { requestId: _requestId, ...rest } = errorOf(reply);
    return JSON.stringify(rest);
  };
  const same = (a: Uint8Array, b: Uint8Array) => Buffer.from(a).equals(Buffer.from(b));

  it('the GM reads any picture, as the right type, never cached, never sniffed', async () => {
    const t = await table();
    const id = idOf(await t.createPicture('The garrison'));
    const other = idOf(await t.createPicture('Letter', LETTER));
    const { url } = (await t.library())[0]!.image!;

    const reply = await t.gm.get(url);
    expect(reply.status).toBe(200);
    expect(same(reply.bytes, PORTRAIT)).toBe(true);
    expect(reply.headers.get('content-type')).toBe('image/png');
    expect(reply.headers.get('cache-control')).toBe('private, no-store');
    expect(reply.headers.get('x-content-type-options')).toBe('nosniff');
    expect(Number(reply.headers.get('content-length'))).toBe(PORTRAIT.length);
    expect((await t.gm.request('HEAD', url)).status).toBe(200);

    expect(same((await t.gm.get(`/api/v1/handouts/${other}/image`)).bytes, LETTER)).toBe(true);
    expect(id).not.toBe(other);
  });

  it('every other device gets the very same 404 as for an id that does not exist, and nothing is cached', async () => {
    const t = await table();
    const id = idOf(await t.createPicture('The garrison'));
    const card = idOf(
      await t.gm.post('/api/v1/handouts', {
        body: { title: 'Card', document: { heading: 'H' } },
        view: 'gm',
      }),
    );
    const { url } = (await t.library()).find((h) => h.id === id)!.image!;
    const devices = [
      await t.device('phone', 'PLAYER'),
      await t.device('tablet', 'INTERACTIVE'),
      await t.device('tv', 'DISPLAY'),
      await t.device('waiting'),
    ];
    const stranger = new TestClient(t.lan, 'stranger');

    const refusals = [];
    for (const client of [...devices.map((d) => d.client), stranger]) {
      refusals.push(
        await client.get(url), // the real address, fingerprint and all
        await client.get(`/api/v1/handouts/${id}/image`), // no fingerprint
        await client.get(`/api/v1/handouts/${id}/image?k=whatever`),
        await client.get(`/api/v1/handouts/${card}/image`), // a document has no picture
        await client.get('/api/v1/handouts/does-not-exist/image'),
        await client.get('/api/v1/handouts/..%2f..%2fetc%2fpasswd/image'),
      );
    }
    for (const refusal of refusals) {
      expect(refusal.status).toBe(404);
      expect(errorOf(refusal).code).toBe('NOT_FOUND');
      // A refusal must not be cacheable either: a phone must keep nothing.
      expect(refusal.headers.get('cache-control')).toBe('private, no-store');
      expect(refusal.headers.get('content-type')).not.toMatch(/^image\//);
    }
    // Not even the wording or the details tell a hidden picture from one that does not exist.
    expect(new Set(refusals.map(shape)).size).toBe(1);
  });

  it('the GM asking for a picture that is not there, or for a document, is told so', async () => {
    const t = await table();
    const card = idOf(
      await t.gm.post('/api/v1/handouts', {
        body: { title: 'Card', document: { heading: 'H' } },
        view: 'gm',
      }),
    );
    expect((await t.gm.get('/api/v1/handouts/does-not-exist/image')).status).toBe(404);
    expect((await t.gm.get(`/api/v1/handouts/${card}/image`)).status).toBe(404);
  });
});

describe('only the GM changes pictures', () => {
  it('a phone, a tablet, a TV and a waiting device are each refused on both routes, and nothing changes', async () => {
    const t = await table();
    const id = idOf(await t.createPicture('The garrison'));
    const before = await t.library();
    const filesBefore = t.files();
    for (const [label, deviceClass, view] of [
      ['phone', 'PLAYER', 'player'],
      ['tablet', 'INTERACTIVE', 'interactive'],
      ['tv', 'DISPLAY', 'display'],
      ['waiting', undefined, 'join'],
    ] as const) {
      const { client } = await t.device(label, deviceClass);
      const attempts = [
        client.post('/api/v1/handouts/image?title=Hacked', {
          bytes: LETTER,
          contentType: 'image/png',
          view,
        }),
        client.put(`/api/v1/handouts/${id}/image`, {
          bytes: LETTER,
          contentType: 'image/png',
          view,
        }),
      ];
      for (const reply of await Promise.all(attempts)) expect(reply.status, label).toBe(403);
    }
    const stranger = new TestClient(t.lan, 'stranger');
    expect(
      (
        await stranger.post('/api/v1/handouts/image?title=Hacked', {
          bytes: LETTER,
          contentType: 'image/png',
          view: 'player',
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await stranger.put(`/api/v1/handouts/${id}/image`, {
          bytes: LETTER,
          contentType: 'image/png',
          view: 'player',
        })
      ).status,
    ).toBe(403);

    expect(await t.library()).toEqual(before);
    expect(t.files()).toEqual(filesBefore);
  });
});

describe('what a client receives about a picture', () => {
  it('the GM snapshot carries the address and the pixel size at once, and never a file name or a storage key', async () => {
    const t = await table();
    const gmSocket = await t.listen('gm', t.gm);
    await until(() => gmSocket.snapshots.length > 0, 'the GM snapshot');
    const handouts = () =>
      gmHandoutsModuleSchema.parse(gmSocket.snapshots.at(-1)!.modules.handouts).handouts;

    const id = idOf(await t.createPicture('The garrison'));
    await until(() => handouts().length === 1, 'the picture in the GM snapshot');
    expect(handouts()[0]).toMatchObject({
      id,
      contentType: 'IMAGE',
      image: { width: 210, height: 140 },
    });
    const first = handouts()[0]!.image!.url;

    await t.gm.put(`/api/v1/handouts/${id}/image`, {
      bytes: LETTER,
      contentType: 'image/png',
      view: 'gm',
    });
    await until(() => handouts()[0]?.image?.width === 140, 'the new picture in the GM snapshot');
    expect(handouts()[0]!.image!.url).not.toBe(first);

    // Nothing the GM's console receives names a file: not the asset's id, its storage key or its extension.
    const [file] = t.files();
    const assetId = file!.replace(/\.png$/, '');
    for (const secret of [file!, assetId, 'images/', '.png', 'storageKey', 'storage_key'])
      expectNoSecret(secret, t.gm.received);
    expect(JSON.stringify(await t.library())).not.toContain(assetId);
  });

  it("secret search: a draft picture's address, fingerprint, id, title and notes never reach a phone, a tablet, a TV or a waiting device", async () => {
    const t = await table();
    const TITLE = 'Marker-picture-5d1e';
    const NOTE = 'Marker-picture-note-b77a';

    const everyone = [
      await t.device('phone', 'PLAYER'),
      await t.device('tablet', 'INTERACTIVE'),
      await t.device('tv', 'DISPLAY'),
      await t.device('waiting'),
    ];
    const sockets: Listening[] = [];
    for (const [view, who] of [
      ['player', everyone[0]!],
      ['interactive', everyone[1]!],
      ['display', everyone[2]!],
      ['join', everyone[3]!],
    ] as const)
      sockets.push(await t.listen(view, who.client));
    await until(() => sockets.every((s) => s.snapshots.length > 0), 'every first snapshot');

    // Made, edited and replaced while every device is connected. The GM's socket tells when every change has gone out.
    const gmSocket = await t.listen('gm', t.gm);
    const id = idOf(await t.createPicture(TITLE));
    await t.gm.patch(`/api/v1/handouts/${id}`, { body: { gmNotes: NOTE } });
    const firstUrl = (await t.library())[0]!.image!.url;
    await t.gm.put(`/api/v1/handouts/${id}/image`, {
      bytes: LETTER,
      contentType: 'image/png',
      view: 'gm',
    });
    const secondUrl = (await t.library())[0]!.image!.url;
    await until(
      () =>
        gmHandoutsModuleSchema
          .parse(gmSocket.snapshots.at(-1)?.modules.handouts ?? { handouts: [] })
          .handouts.some((h) => h.image?.url === secondUrl),
      'the GM to see every change',
    );
    await sleep(200);

    // Everything they can ask for, including the picture itself, by every address they could have learned.
    const [file] = t.files();
    const assetId = file!.replace(/\.png$/, '');
    for (const who of everyone) {
      await who.client.get('/api/v1/handouts');
      for (const url of [firstUrl, secondUrl, `/api/v1/handouts/${id}/image`])
        await who.client.get(url);
    }

    const fingerprints = [firstUrl, secondUrl].map((url) =>
      new URL(url, 'http://x').searchParams.get('k')!,
    );
    for (const secret of [TITLE, NOTE, id, firstUrl, secondUrl, ...fingerprints, assetId, file!])
      for (const who of everyone) expectNoSecret(secret, who.client.received);
    // A waiting device has no handouts slice at all; a phone has one, and it is empty; a tablet and a TV show the map.
    const [phone, tablet, tv, waiting] = sockets;
    expect(phone!.snapshots.at(-1)!.modules.handouts).toEqual({ handouts: [] });
    for (const socket of [tablet, tv])
      expect(socket!.snapshots.at(-1)!.modules.handouts).toEqual({ shown: null });
    expect(Object.keys(waiting!.snapshots.at(-1)!.modules)).not.toContain('handouts');
  });
});
