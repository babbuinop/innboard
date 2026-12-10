import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, readdirSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createConnection } from 'node:net';
import { join } from 'node:path';
import {
  errorEnvelopeSchema,
  gmDevicesResponseSchema,
  gmMapsModuleSchema,
  gmMapsResponseSchema,
  tableMapsModuleSchema,
  type GmMap,
} from '@innboard/contracts';
import { openDatabase } from '@innboard/database';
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
  for (const { socket } of sockets.splice(0)) socket.close();
  while (servers.length > 0) await servers.pop()!.close();
});

/** Two pictures of the same size that differ: the GM's original, and the player version with the secret painted over. */
const ORIGINAL = pngBytes(210, 140, quadrants(210, 140)); // a red quadrant: the secret
const PLAYER = pngBytes(210, 140, (x, y) =>
  x < 105 && y < 70 ? [20, 20, 20] : quadrants(210, 140)(x, y),
);
const SECOND = pngBytes(140, 140, () => [10, 90, 200]);

const same = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((byte, i) => byte === b[i]);

async function table(options: Parameters<typeof bootTestServer>[0] = {}) {
  const test = await bootTestServer(options);
  servers.push(test);
  const lan = await test.startSession();
  const gm = await gmClientFor(test.server.url);

  const dungeonId = (
    (await gm.post('/api/v1/dungeons', { body: { name: 'The Keep' }, view: 'gm' })).json as {
      data: { id: string };
    }
  ).data.id;
  const upload = async (name: string, bytes: Uint8Array, extra = '') => {
    const reply = await gm.post(
      `/api/v1/maps?name=${encodeURIComponent(name)}&dungeonId=${dungeonId}${extra}`,
      { bytes, view: 'gm' },
    );
    return { reply, id: (reply.json as { data?: { id: string } })?.data?.id as string };
  };
  const list = async () => gmMapsResponseSchema.parse((await gm.get('/api/v1/maps')).json).data;
  const mapOf = async (id: string): Promise<GmMap> =>
    (await list()).dungeons.flatMap((d) => d.maps).find((m) => m.id === id)!;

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
  const listen = async (view: string, client: TestClient) => {
    const listening = await openSocket(lan, view, client);
    sockets.push(listening);
    return listening;
  };
  return { test, lan, gm, dungeonId, upload, list, mapOf, device, listen };
}

const lastMaps = (l: Listening): unknown => l.snapshots.at(-1)?.modules.maps;
/** The latest `maps` slice a table device received, checked against the strict contract every time. */
const lastTable = (l: Listening) => tableMapsModuleSchema.parse(lastMaps(l));
const errorOf = (reply: { json: unknown }) => errorEnvelopeSchema.parse(reply.json).error;

describe('building a map', () => {
  it('uploads a PNG, keeps it on disk, calibrates a starting grid, and makes the first map the active one', async () => {
    const t = await table();
    const { reply, id } = await t.upload('Vault of the lich', ORIGINAL, '&caption=The%20cellar');
    expect(reply.status).toBe(201);
    const map = await t.mapOf(id);
    expect(map).toMatchObject({
      name: 'Vault of the lich',
      caption: 'The cellar',
      width: 210,
      height: 140,
      columns: 3,
      rows: 2,
      hasPlayerVersion: false,
      large: false,
    });
    expect(map.grid).toEqual({ enabled: true, cellSize: 70, offsetX: 0, offsetY: 0 });
    expect((await t.list()).activeMapId).toBe(id);

    const files = readdirSync(join(t.test.assetsDir(), 'images'));
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^[0-9a-f-]{36}\.png$/);
  });

  it('the second map does not take the table away, and is placed after the first', async () => {
    const t = await table();
    const first = await t.upload('One', ORIGINAL);
    const second = await t.upload('Two', SECOND);
    expect((await t.list()).activeMapId).toBe(first.id);
    expect((await t.mapOf(second.id)).position).toBe(1);
  });

  it('calibrates the grid and tells the GM how many squares that gives', async () => {
    const t = await table();
    const { id } = await t.upload('One', pngBytes(700, 420, quadrants(700, 420)));
    expect(
      (
        await t.gm.patch(`/api/v1/maps/${id}`, {
          body: { grid: { cellSize: 100, offsetX: 50, offsetY: 20 } },
        })
      ).status,
    ).toBe(204);
    expect(await t.mapOf(id)).toMatchObject({
      columns: 6,
      rows: 4,
      grid: { enabled: true, cellSize: 100, offsetX: 50, offsetY: 20 },
    });
  });

  it('refuses a calibration that makes no sense with a reason, and changes nothing', async () => {
    const t = await table();
    const { id } = await t.upload('One', pngBytes(700, 420, quadrants(700, 420)));
    for (const [grid, code] of [
      [{ cellSize: 3 }, 'CELL_SIZE_RANGE'],
      [{ offsetX: -1 }, 'ORIGIN_OUTSIDE'],
      [{ offsetY: 420 }, 'ORIGIN_OUTSIDE'],
    ] as const) {
      const reply = await t.gm.patch(`/api/v1/maps/${id}`, { body: { grid } });
      expect(reply.status, JSON.stringify(grid)).toBe(422);
      expect(errorOf(reply).details?.[0]?.code).toBe(code);
    }
    expect((await t.mapOf(id)).grid.cellSize).toBe(70);
  });

  it('refuses squares so small that the map would have more than 200 columns', async () => {
    const t = await table();
    const { id } = await t.upload('Wide', pngHeaderOnly(2000, 300));
    const reply = await t.gm.patch(`/api/v1/maps/${id}`, { body: { grid: { cellSize: 8 } } }); // 250 columns
    expect(reply.status).toBe(422);
    expect(errorOf(reply).details?.[0]?.code).toBe('GRID_RANGE');
    expect(
      (await t.gm.patch(`/api/v1/maps/${id}`, { body: { grid: { cellSize: 10 } } })).status,
    ).toBe(204); // 200 columns
  });

  it('adds, reveals and removes areas, keeps them inside the grid, and clips them when the grid shrinks', async () => {
    const t = await table();
    const { id } = await t.upload('One', pngBytes(700, 420, quadrants(700, 420))); // 10 x 6
    const created = await t.gm.post(`/api/v1/maps/${id}/areas`, {
      body: { name: 'Vault', column: 6, row: 2, width: 4, height: 3 },
      view: 'gm',
    });
    expect(created.status).toBe(201);
    const areaId = (created.json as { data: { id: string } }).data.id;
    expect((await t.mapOf(id)).areas[0]).toMatchObject({ name: 'Vault', hidden: true, width: 4 });

    expect(
      errorOf(
        await t.gm.post(`/api/v1/maps/${id}/areas`, {
          body: { name: 'x', column: 9, row: 0, width: 5, height: 1 },
          view: 'gm',
        }),
      ).details?.[0]?.code,
    ).toBe('OUTSIDE_GRID');
    expect(
      (
        await t.gm.post(`/api/v1/maps/${id}/areas`, {
          body: { name: 'x', column: 0, row: 0, width: 0, height: 1 },
          view: 'gm',
        })
      ).status,
    ).toBe(400);

    expect(
      (await t.gm.patch(`/api/v1/map-areas/${areaId}`, { body: { hidden: false } })).status,
    ).toBe(204);
    expect((await t.mapOf(id)).areas[0]?.hidden).toBe(false);

    await t.gm.patch(`/api/v1/maps/${id}`, { body: { grid: { cellSize: 140 } } }); // 5 x 3: the area no longer fits at all
    expect((await t.mapOf(id)).areas).toEqual([]);
    expect((await t.gm.delete(`/api/v1/map-areas/${areaId}`)).status).toBe(404);
  });

  it('renames, re-captions and moves a map between dungeons, and refuses an unknown dungeon', async () => {
    const t = await table();
    const { id } = await t.upload('One', ORIGINAL);
    const other = (
      (await t.gm.post('/api/v1/dungeons', { body: { name: 'Catacombs' }, view: 'gm' })).json as {
        data: { id: string };
      }
    ).data.id;
    expect(
      (
        await t.gm.patch(`/api/v1/maps/${id}`, {
          body: { name: 'Renamed', caption: 'New title', dungeonId: other },
        })
      ).status,
    ).toBe(204);
    const moved = (await t.list()).dungeons.find((d) => d.id === other)!.maps[0]!;
    expect(moved).toMatchObject({ name: 'Renamed', caption: 'New title' });
    expect((await t.gm.patch(`/api/v1/maps/${id}`, { body: { dungeonId: 'nope' } })).status).toBe(
      404,
    );
    expect((await t.gm.patch(`/api/v1/maps/${id}`, { body: { nmae: 'typo' } })).status).toBe(400);
  });
});

describe('uploading: the bytes decide', () => {
  it('refuses what is not a PNG or JPEG, whatever the file is called or declared to be', async () => {
    const t = await table();
    const svg = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"/>',
    );
    for (const [bytes, contentType] of [
      [svg, 'image/png'],
      [new TextEncoder().encode('GIF89a\x01\x00\x01\x00'), 'image/jpeg'],
      [new Uint8Array(500), 'application/octet-stream'],
    ] as const) {
      const reply = await t.gm.post(`/api/v1/maps?name=x&dungeonId=${t.dungeonId}`, {
        bytes,
        contentType,
        view: 'gm',
      });
      expect(reply.status, contentType).toBe(422);
      expect(errorOf(reply)).toMatchObject({
        code: 'ASSET_INVALID',
        details: [{ code: 'NOT_AN_IMAGE' }],
      });
    }
    expect(
      existsSync(join(t.test.assetsDir(), 'images'))
        ? readdirSync(join(t.test.assetsDir(), 'images')).length
        : 0,
    ).toBe(0);
  });

  it('accepts a real PNG even when it is declared as something else', async () => {
    const t = await table();
    for (const contentType of ['application/octet-stream', 'image/jpeg']) {
      const reply = await t.gm.post(
        `/api/v1/maps?name=${contentType.length}&dungeonId=${t.dungeonId}`,
        {
          bytes: pngBytes(100 + contentType.length, 100, () => [1, 2, 3]),
          contentType,
          view: 'gm',
        },
      );
      expect(reply.status, contentType).toBe(201);
    }
  });

  it('refuses an unsupported content type, an image that is too small, and a missing name or dungeon', async () => {
    const t = await table();
    expect(
      (
        await t.gm.post(`/api/v1/maps?name=x&dungeonId=${t.dungeonId}`, {
          bytes: ORIGINAL,
          contentType: 'text/plain',
          view: 'gm',
        })
      ).status,
    ).toBe(415);
    expect(
      errorOf(
        await t.gm.post(`/api/v1/maps?name=x&dungeonId=${t.dungeonId}`, {
          bytes: pngHeaderOnly(63, 300),
          view: 'gm',
        }),
      ).details?.[0]?.code,
    ).toBe('IMAGE_TOO_SMALL');
    expect(
      (await t.gm.post(`/api/v1/maps?dungeonId=${t.dungeonId}`, { bytes: ORIGINAL, view: 'gm' }))
        .status,
    ).toBe(400);
    expect((await t.gm.post('/api/v1/maps?name=x', { bytes: ORIGINAL, view: 'gm' })).status).toBe(
      400,
    );
    expect(
      (await t.gm.post('/api/v1/maps?name=x&dungeonId=nope', { bytes: ORIGINAL, view: 'gm' }))
        .status,
    ).toBe(404);
    expect(
      (
        await t.gm.post(`/api/v1/maps?name=&dungeonId=${t.dungeonId}`, {
          bytes: ORIGINAL,
          view: 'gm',
        })
      ).status,
    ).toBe(400);
    expect((await t.list()).dungeons[0]!.maps).toEqual([]);
    expect(
      existsSync(join(t.test.assetsDir(), 'images'))
        ? readdirSync(join(t.test.assetsDir(), 'images'))
        : [],
    ).toEqual([]);
  });

  it('refuses a file over 30 MB (413, or a reset), stores nothing, and carries on', async () => {
    const t = await table();
    const big = new Uint8Array(31 * 1024 * 1024);
    big.set(pngHeaderOnly(300, 300));
    // The server refuses before reading a 31 MB body and closes the connection. Depending on timing the
    // client gets the 413 or a reset (which is why the console checks the size before sending). Both are a
    // refusal; what matters is that nothing is stored and the server carries on.
    const reply = await rawUpload(
      t.test.server.url,
      `/api/v1/maps?name=big&dungeonId=${t.dungeonId}`,
      big,
      t.gm.cookieHeader(),
    );
    if (reply.reset) expect(reply.status).toBe(0);
    else {
      expect(reply.status).toBe(413);
      expect(JSON.parse(reply.text).error.code).toBe('PAYLOAD_TOO_LARGE');
    }
    expect((await t.list()).dungeons[0]!.maps).toEqual([]);
    expect(existsSync(join(t.test.assetsDir(), 'images'))).toBe(false);
    expect((await t.upload('Afterwards', ORIGINAL)).reply.status).toBe(201);
  });

  it('is a state-changing request like any other: it needs X-View and the same origin', async () => {
    const t = await table();
    const noView = await t.gm.request('POST', `/api/v1/maps?name=x&dungeonId=${t.dungeonId}`, {
      bytes: ORIGINAL,
    });
    expect(noView.status).toBe(400);
    const crossSite = await t.gm.post(`/api/v1/maps?name=x&dungeonId=${t.dungeonId}`, {
      bytes: ORIGINAL,
      view: 'gm',
      headers: { origin: 'http://evil.example' },
    });
    expect(crossSite.status).toBe(403);
  });
});

describe('the player version', () => {
  it('must be exactly the size of the original, and is what the table downloads', async () => {
    const t = await table();
    const { id } = await t.upload('One', ORIGINAL);
    const wrong = await t.gm.put(`/api/v1/maps/${id}/player-asset`, {
      bytes: pngBytes(210, 139, () => [1, 1, 1]),
    });
    expect(wrong.status).toBe(422);
    expect(errorOf(wrong).details?.[0]).toMatchObject({
      code: 'PLAYER_SIZE_MISMATCH',
      params: { width: 210, height: 140, playerWidth: 210, playerHeight: 139 },
    });

    expect((await t.gm.put(`/api/v1/maps/${id}/player-asset`, { bytes: PLAYER })).status).toBe(204);
    expect((await t.mapOf(id)).hasPlayerVersion).toBe(true);

    const tv = await t.device('tv', 'DISPLAY');
    const served = await tv.get(`/api/v1/maps/${id}/image`);
    expect(served.status).toBe(200);
    expect(same(served.bytes, PLAYER)).toBe(true);
    expect(same(served.bytes, ORIGINAL)).toBe(false);
  });

  it('the GM can fetch either version, and removing it puts the original back on the table', async () => {
    const t = await table();
    const { id } = await t.upload('One', ORIGINAL);
    await t.gm.put(`/api/v1/maps/${id}/player-asset`, { bytes: PLAYER });
    expect(
      same((await t.gm.get(`/api/v1/maps/${id}/image?variant=original`)).bytes, ORIGINAL),
    ).toBe(true);
    expect(same((await t.gm.get(`/api/v1/maps/${id}/image?variant=player`)).bytes, PLAYER)).toBe(
      true,
    );
    expect(same((await t.gm.get(`/api/v1/maps/${id}/image`)).bytes, ORIGINAL)).toBe(true);

    expect((await t.gm.delete(`/api/v1/maps/${id}/player-asset`)).status).toBe(204);
    const tv = await t.device('tv', 'DISPLAY');
    expect(same((await tv.get(`/api/v1/maps/${id}/image`)).bytes, ORIGINAL)).toBe(true);
    expect((await t.gm.delete(`/api/v1/maps/${id}/player-asset`)).status).toBe(404);
  });

  it('while a player version exists the original cannot be swapped for another size', async () => {
    const t = await table();
    const { id } = await t.upload('One', ORIGINAL);
    await t.gm.put(`/api/v1/maps/${id}/player-asset`, { bytes: PLAYER });
    const reply = await t.gm.put(`/api/v1/maps/${id}/image`, { bytes: SECOND });
    expect(reply.status).toBe(422);
    expect(errorOf(reply).details?.[0]?.code).toBe('REMOVE_PLAYER_VERSION_FIRST');
  });

  it('replacing the original takes the new size and drops the old file', async () => {
    const t = await table();
    const { id } = await t.upload('One', ORIGINAL);
    expect((await t.gm.put(`/api/v1/maps/${id}/image`, { bytes: SECOND })).status).toBe(204);
    expect(await t.mapOf(id)).toMatchObject({ width: 140, height: 140 });
    expect(readdirSync(join(t.test.assetsDir(), 'images'))).toHaveLength(1);
  });
});

describe('who may download an image', () => {
  it('the table gets the active map only; any other map, a map that does not exist and a waiting device all get the same plain 404', async () => {
    const t = await table();
    const active = await t.upload('Active', ORIGINAL);
    const hidden = await t.upload('Not active', SECOND);
    const tv = await t.device('tv', 'DISPLAY');
    const waiting = await t.device('waiting');
    const stranger = new TestClient(t.lan, 'stranger');

    expect((await tv.get(`/api/v1/maps/${active.id}/image`)).status).toBe(200);
    expect((await tv.get(`/api/v1/maps/${active.id}/image?k=whatever`)).status).toBe(200);

    const refusals = [
      await tv.get(`/api/v1/maps/${hidden.id}/image`),
      await tv.get('/api/v1/maps/does-not-exist/image'),
      await waiting.get(`/api/v1/maps/${active.id}/image`),
      await stranger.get(`/api/v1/maps/${active.id}/image`),
      await tv.get('/api/v1/maps/..%2f..%2fetc%2fpasswd/image'),
    ];
    // Not even the wording or the details distinguish them (only the request id differs).
    const shape = (reply: { json: unknown }) => {
      const { requestId: _requestId, ...rest } = errorOf(reply);
      return JSON.stringify(rest);
    };
    for (const refusal of refusals) {
      expect(refusal.status).toBe(404);
      expect(errorOf(refusal).code).toBe('NOT_FOUND');
    }
    expect(new Set(refusals.map(shape)).size).toBe(1);
  });

  it('a phone cannot ask for the GM variant, the GM list, or anything of another map', async () => {
    const t = await table();
    const a = await t.upload('Active', ORIGINAL);
    const b = await t.upload('Other', SECOND);
    await t.gm.put(`/api/v1/maps/${a.id}/player-asset`, { bytes: PLAYER });
    const phone = await t.device('phone', 'PLAYER');
    expect(
      same((await phone.get(`/api/v1/maps/${a.id}/image?variant=original`)).bytes, PLAYER),
    ).toBe(true); // `variant` is ignored for non-GM
    expect((await phone.get(`/api/v1/maps/${b.id}/image?variant=original`)).status).toBe(404);
    expect((await phone.get('/api/v1/maps')).status).toBe(403);
  });

  it('serves the image with a long cache lifetime, the right type, and no sniffing', async () => {
    const t = await table();
    const { id } = await t.upload('One', ORIGINAL);
    const tv = await t.device('tv', 'DISPLAY');
    const reply = await tv.get(`/api/v1/maps/${id}/image`);
    expect(reply.headers.get('content-type')).toBe('image/png');
    expect(reply.headers.get('cache-control')).toBe('private, max-age=31536000, immutable');
    expect(reply.headers.get('x-content-type-options')).toBe('nosniff');
    expect(Number(reply.headers.get('content-length'))).toBe(ORIGINAL.length);
    expect((await tv.request('HEAD', `/api/v1/maps/${id}/image`)).status).toBe(200);
  });
});

describe('only the GM changes anything', () => {
  it('refuses a phone, a TV and a waiting device on every map endpoint, changing nothing', async () => {
    const t = await table();
    const { id } = await t.upload('One', ORIGINAL);
    const areaId = (
      (
        await t.gm.post(`/api/v1/maps/${id}/areas`, {
          body: { name: 'a', column: 0, row: 0, width: 1, height: 1 },
          view: 'gm',
        })
      ).json as { data: { id: string } }
    ).data.id;
    const clients = [
      await t.device('phone', 'PLAYER'),
      await t.device('tv', 'DISPLAY'),
      await t.device('waiting'),
    ];
    const attempts: Array<[string, string, object]> = [
      ['POST', '/api/v1/dungeons', { body: { name: 'x' } }],
      ['PATCH', `/api/v1/dungeons/${t.dungeonId}`, { body: { name: 'x' } }],
      ['DELETE', `/api/v1/dungeons/${t.dungeonId}`, {}],
      ['POST', `/api/v1/maps?name=x&dungeonId=${t.dungeonId}`, { bytes: SECOND }],
      ['PATCH', `/api/v1/maps/${id}`, { body: { name: 'hacked' } }],
      ['PUT', `/api/v1/maps/${id}/image`, { bytes: SECOND }],
      ['PUT', `/api/v1/maps/${id}/player-asset`, { bytes: PLAYER }],
      ['DELETE', `/api/v1/maps/${id}/player-asset`, {}],
      ['DELETE', `/api/v1/maps/${id}`, {}],
      [
        'POST',
        `/api/v1/maps/${id}/areas`,
        { body: { name: 'x', column: 0, row: 0, width: 1, height: 1 } },
      ],
      ['PATCH', `/api/v1/map-areas/${areaId}`, { body: { hidden: false } }],
      ['DELETE', `/api/v1/map-areas/${areaId}`, {}],
      ['PUT', '/api/v1/table/map', { body: { mapId: null } }],
    ];
    for (const client of clients) {
      for (const [method, path, options] of attempts) {
        const reply = await client.request(method, path, { view: 'gm', ...options });
        expect(reply.status, `${method} ${path}`).toBe(403);
      }
    }
    const view = await t.mapOf(id);
    expect(view.name).toBe('One');
    expect(view.areas).toHaveLength(1);
    expect((await t.list()).activeMapId).toBe(id);
  });
});

describe('deleting', () => {
  it('refuses the active map and a dungeon with maps; a map that is not active goes, with its file', async () => {
    const t = await table();
    const a = await t.upload('Active', ORIGINAL);
    const b = await t.upload('Other', SECOND);
    expect(errorOf(await t.gm.delete(`/api/v1/maps/${a.id}`)).details?.[0]?.code).toBe('IS_ACTIVE');
    expect((await t.gm.delete(`/api/v1/dungeons/${t.dungeonId}`)).status).toBe(409);
    expect(readdirSync(join(t.test.assetsDir(), 'images'))).toHaveLength(2);

    expect((await t.gm.delete(`/api/v1/maps/${b.id}`)).status).toBe(204);
    expect(readdirSync(join(t.test.assetsDir(), 'images'))).toHaveLength(1);

    await t.gm.put('/api/v1/table/map', { body: { mapId: null } });
    expect((await t.gm.delete(`/api/v1/maps/${a.id}`)).status).toBe(204);
    expect((await t.gm.delete(`/api/v1/dungeons/${t.dungeonId}`)).status).toBe(204);
    expect(readdirSync(join(t.test.assetsDir(), 'images'))).toEqual([]);
  });
});

describe('what each device receives, live', () => {
  it('the TV gets the active map with anonymous covers; the GM gets everything; a waiting device gets no maps at all', async () => {
    const t = await table();
    const { id } = await t.upload(
      'Vault of the lich',
      pngBytes(700, 420, quadrants(700, 420)),
      '&caption=The%20cellar',
    );
    await t.gm.post(`/api/v1/maps/${id}/areas`, {
      body: { name: 'Treasure behind the false wall', column: 6, row: 2, width: 4, height: 3 },
      view: 'gm',
    });
    const tv = await t.listen('display', await t.device('tv', 'DISPLAY'));
    const gm = await t.listen('gm', t.gm);
    const waiting = await t.listen('join', await t.device('waiting'));
    await until(
      () => tv.snapshots.length > 0 && gm.snapshots.length > 0 && waiting.snapshots.length > 0,
      'snapshots',
    );

    const table_ = lastTable(tv).map!;
    expect(table_).toMatchObject({
      id,
      caption: 'The cellar',
      columns: 10,
      rows: 6,
      covers: [{ column: 6, row: 2, width: 4, height: 3 }],
    });
    expect(() => gmMapsModuleSchema.parse(lastMaps(gm))).not.toThrow();
    expect(Object.keys(waiting.snapshots[0]!.modules)).toEqual(['devices']);
  });

  it('a change reaches the table at once: revealing an area removes its cover, activating another map swaps the picture', async () => {
    const t = await table();
    const a = await t.upload('One', pngBytes(700, 420, quadrants(700, 420)));
    const b = await t.upload('Two', SECOND);
    const areaId = (
      (
        await t.gm.post(`/api/v1/maps/${a.id}/areas`, {
          body: { name: 'a', column: 0, row: 0, width: 2, height: 2 },
          view: 'gm',
        })
      ).json as { data: { id: string } }
    ).data.id;
    const tv = await t.listen('display', await t.device('tv', 'DISPLAY'));
    await until(() => tv.snapshots.length > 0, 'the first snapshot');
    expect(lastTable(tv).map!.covers).toHaveLength(1);

    await t.gm.patch(`/api/v1/map-areas/${areaId}`, { body: { hidden: false } });
    await until(() => lastTable(tv).map!.covers.length === 0, 'the cover to go');

    await t.gm.put('/api/v1/table/map', { body: { mapId: b.id } });
    await until(() => lastTable(tv).map?.id === b.id, 'the table to follow the GM');
    await t.gm.put('/api/v1/table/map', { body: { mapId: null } });
    await until(() => lastTable(tv).map === null, 'the table to go empty');
  });

  it('editing a map that is not on the table, reveals included, reaches no device, and showing it delivers the state set off the table', async () => {
    const t = await table();
    const a = await t.upload('One', ORIGINAL);
    const b = await t.upload('Two', pngBytes(700, 420, quadrants(700, 420)));
    const areaId = (
      (
        await t.gm.post(`/api/v1/maps/${b.id}/areas`, {
          body: { name: 'Hidden annex', column: 0, row: 0, width: 2, height: 2 },
          view: 'gm',
        })
      ).json as { data: { id: string } }
    ).data.id;
    const listeners = [
      await t.listen('display', await t.device('tv', 'DISPLAY')),
      await t.listen('interactive', await t.device('tablet', 'INTERACTIVE')),
      await t.listen('player', await t.device('phone', 'PLAYER')),
    ];
    await until(() => listeners.every((l) => l.snapshots.length > 0), 'the first snapshots');
    const before = listeners.map((l) => l.snapshots.length);

    await t.gm.patch(`/api/v1/map-areas/${areaId}`, { body: { hidden: false } });
    await t.gm.patch(`/api/v1/maps/${b.id}`, { body: { grid: { cellSize: 35 } } });
    await sleep(300);
    expect(listeners.map((l) => l.snapshots.length)).toEqual(before);
    for (const l of listeners) expect(lastTable(l).map?.id).toBe(a.id);

    await t.gm.put('/api/v1/table/map', { body: { mapId: b.id } });
    const tv = listeners[0]!;
    await until(() => lastTable(tv).map?.id === b.id, 'the table to show the map');
    expect(lastTable(tv).map).toMatchObject({ covers: [], grid: { cellSize: 35 } });
  });

  it('a GM-only change (a name, an unrelated map, an area revealed that was never hidden) sends the table nothing', async () => {
    const t = await table();
    const a = await t.upload('One', ORIGINAL);
    const b = await t.upload('Two', SECOND);
    const tv = await t.listen('display', await t.device('tv', 'DISPLAY'));
    await until(() => tv.snapshots.length > 0, 'the first snapshot');
    const before = tv.snapshots.length;

    await t.gm.patch(`/api/v1/maps/${a.id}`, { body: { name: 'A new private name' } });
    await t.gm.patch(`/api/v1/maps/${b.id}`, { body: { name: 'Renamed', grid: { cellSize: 35 } } });
    await t.gm.post(`/api/v1/maps/${b.id}/areas`, {
      body: { name: 'elsewhere', column: 0, row: 0, width: 1, height: 1 },
      view: 'gm',
    });
    await sleep(300);
    expect(tv.snapshots).toHaveLength(before);
  });

  it('a grid change on the active map does reach the table', async () => {
    const t = await table();
    const a = await t.upload('One', pngBytes(700, 420, quadrants(700, 420)));
    const tv = await t.listen('display', await t.device('tv', 'DISPLAY'));
    await until(() => tv.snapshots.length > 0, 'the first snapshot');
    await t.gm.patch(`/api/v1/maps/${a.id}`, { body: { grid: { cellSize: 100 } } });
    await until(() => lastTable(tv).map!.grid.cellSize === 100, 'the new grid');
    expect(lastTable(tv).map).toMatchObject({ columns: 7, rows: 4 });
  });
});

describe('secret search over everything a non-GM receives', () => {
  it('no map or area name, no identifier, no storage key and no original file leaks to a TV, a phone or a waiting device', async () => {
    const t = await table();
    const first = await t.upload('Vault of the lich', ORIGINAL, '&caption=The%20cellar');
    const other = await t.upload('Secret throne room', SECOND);
    await t.gm.put(`/api/v1/maps/${first.id}/player-asset`, { bytes: PLAYER });
    const areaId = (
      (
        await t.gm.post(`/api/v1/maps/${first.id}/areas`, {
          body: { name: 'Treasure behind the false wall', column: 0, row: 0, width: 1, height: 1 },
          view: 'gm',
        })
      ).json as { data: { id: string } }
    ).data.id;

    const tv = await t.device('tv', 'DISPLAY');
    const phone = await t.device('phone', 'PLAYER');
    const waiting = await t.device('waiting');
    for (const [view, client] of [
      ['display', tv],
      ['player', phone],
      ['join', waiting],
    ] as const)
      await t.listen(view, client);
    await sleep(200);
    for (const client of [tv, phone, waiting]) {
      await client.get(`/api/v1/maps/${first.id}/image`);
      await client.get(`/api/v1/maps/${other.id}/image`);
      await client.get('/api/v1/maps');
    }

    const map = await t.mapOf(first.id);
    const secrets = [
      'Vault of the lich',
      'Secret throne room',
      'The Keep',
      'Treasure behind the false wall',
      areaId,
      other.id,
      t.dungeonId,
      map.originalUrl,
      map.areas[0]!.id,
    ];
    for (const client of [tv, phone, waiting]) {
      for (const secret of secrets) expectNoSecret(secret, client.received);
    }
    // Neither the original picture nor its bytes' fingerprint reached them: only the player version.
    const downloaded = (await tv.get(`/api/v1/maps/${first.id}/image`)).bytes;
    expect(same(downloaded, ORIGINAL)).toBe(false);
  });
});

describe('persistence', () => {
  it('keeps maps, calibration, areas, files and the active map across a restart', async () => {
    const t = await table();
    const { id } = await t.upload('Vault of the lich', ORIGINAL, '&caption=The%20cellar');
    await t.gm.patch(`/api/v1/maps/${id}`, { body: { grid: { cellSize: 35, offsetX: 7 } } });
    await t.gm.post(`/api/v1/maps/${id}/areas`, {
      body: { name: 'Vault', column: 1, row: 1, width: 2, height: 2 },
      view: 'gm',
    });
    await t.gm.put(`/api/v1/maps/${id}/player-asset`, { bytes: PLAYER });

    const again = await t.test.restart();
    servers.push(again);
    const gm = await gmClientFor(again.server.url);
    const view = gmMapsResponseSchema.parse((await gm.get('/api/v1/maps')).json).data;
    expect(view.activeMapId).toBe(id);
    expect(view.dungeons[0]!.maps[0]).toMatchObject({
      name: 'Vault of the lich',
      caption: 'The cellar',
      hasPlayerVersion: true,
      grid: { enabled: true, cellSize: 35, offsetX: 7, offsetY: 0 },
    });
    expect(view.dungeons[0]!.maps[0]!.areas).toHaveLength(1);
    expect(same((await gm.get(`/api/v1/maps/${id}/image?variant=player`)).bytes, PLAYER)).toBe(
      true,
    );
    expect(same((await gm.get(`/api/v1/maps/${id}/image`)).bytes, ORIGINAL)).toBe(true);
  });

  it('removes a file nothing uses at start (left by a crash), and keeps the ones in use', async () => {
    const t = await table();
    await t.upload('One', ORIGINAL);
    const dir = join(t.test.assetsDir(), 'images');
    expect(readdirSync(dir)).toHaveLength(1);
    // An asset row with no map: what a crash between "write the file" and "link it to a map" leaves.
    await t.test.server.close();
    const { sqlite: db, close } = openDatabase(join(t.test.campaignDir(), 'campaign.sqlite'));
    db.prepare(
      "insert into assets (id, file_name, mime_type, type, size_bytes, storage_key, checksum, width, height, created_at, updated_at) values ('orphan', 'x', 'image/png', 'IMAGE', 3, 'images/orphan.png', 'ff', 64, 64, 0, 0)",
    ).run();
    close();
    const { writeFileSync } = await import('node:fs');
    writeFileSync(join(dir, 'orphan.png'), new Uint8Array(3));
    expect(readdirSync(dir)).toHaveLength(2);

    // The server reopens the campaign itself, and sweeps it as it opens.
    const again = await bootTestServer({ dir: t.test.dir, clock: t.test.clock, campaign: 'none' });
    servers.push(again);
    expect(readdirSync(dir)).toHaveLength(1);
    expect(readdirSync(dir)[0]).not.toBe('orphan.png');
  });
});

describe('shutting down', () => {
  it('finishes promptly right after a picture was served, every time', async () => {
    // A keep-alive connection that has only just finished a response was missed by the default close and then
    // held the shutdown for its 72 s keep-alive timeout. The race is narrow (about 1 close in 30), so this runs
    // the sequence many times: before `forceCloseConnections` it failed in about 9 runs out of 10.
    const slowCloses: number[] = [];
    for (let round = 0; round < 60; round++) {
      const test = await bootTestServer();
      const gm = await gmClientFor(test.server.url);
      const dungeon = await gm.post('/api/v1/dungeons', { body: { name: 'K' }, view: 'gm' });
      const dungeonId = (dungeon.json as { data: { id: string } }).data.id;
      const made = await gm.post(`/api/v1/maps?name=x&dungeonId=${dungeonId}`, {
        bytes: ORIGINAL,
        view: 'gm',
      });
      await gm.get(`/api/v1/maps/${(made.json as { data: { id: string } }).data.id}/image`);
      const started = Date.now();
      // The bug held a close for 72 s; a slow CI runner (Windows) takes a few seconds, so 30 s tells them apart.
      await Promise.race([test.close(), sleep(30_000)]);
      const took = Date.now() - started;
      if (took > 30_000) {
        slowCloses.push(took);
        break;
      }
    }
    expect(slowCloses, 'closes that took over 30 s (ms)').toEqual([]);
  }, 180_000);

  it('finishes promptly even while a picture is still being sent to a client that is not reading it', async () => {
    const t = await table();
    // A picture that really does not compress (random bytes): about 27 MB, more than any socket buffer holds,
    // so the response is still being sent when the server is closed.
    const random = randomBytes(3000 * 3000 * 3);
    const noise = pngBytes(3000, 3000, (x, y) => {
      const at = (y * 3000 + x) * 3;
      return [random[at]!, random[at + 1]!, random[at + 2]!];
    });
    expect(noise.length, 'the picture must be too big to fit in any buffer').toBeGreaterThan(
      20 * 1024 * 1024,
    );
    const { reply, id } = await t.upload('Big', noise);
    expect(reply.status, 'the big picture must have been accepted').toBe(201);

    const { hostname, port } = new URL(t.test.server.url);
    const slow = createConnection({ host: hostname, port: Number(port) });
    await new Promise<void>((resolve) => slow.once('connect', () => resolve()));
    // The GM asks for the picture and then never reads: the server is stuck in the middle of sending it.
    slow.write(
      `GET /api/v1/maps/${id}/image HTTP/1.1\r\nHost: ${hostname}:${port}\r\nConnection: keep-alive\r\n\r\n`,
    );
    await sleep(300);

    try {
      const started = Date.now();
      await t.test.server.close();
      // A close that waits for this client never ends; the margin is for the slow Windows CI runner.
      expect(Date.now() - started, 'closing waited for a client that is not reading').toBeLessThan(
        30_000,
      );
    } finally {
      slow.destroy();
    }
  }, 60_000);
});
