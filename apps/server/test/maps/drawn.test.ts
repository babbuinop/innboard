import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  errorEnvelopeSchema,
  gmDevicesResponseSchema,
  gmMapsResponseSchema,
  gmTokensModuleSchema,
  tableMapsModuleSchema,
} from '@innboard/contracts';
import {
  expectNoSecret,
  fictionalPackDir,
  fictionalPackMarkers as marker,
  pngBytes,
  quadrants,
} from '@innboard/test-utils';
import {
  bootTestServer,
  gmClientFor,
  gmComputerClientFor,
  openSocket,
  TestClient,
  until,
  type Listening,
  type TestServer,
} from '../../src/harness/test-server.js';

const servers: TestServer[] = [];
const sockets: Listening[] = [];
afterEach(async () => {
  for (const { socket } of sockets.splice(0)) socket.close();
  while (servers.length > 0) await servers.pop()!.close();
});

const ROOMS = 'fictional/rooms';
const NAME = 'The tower the players must not name';
const CAPTION = 'Ground floor';
const errorOf = (reply: { json: unknown }) => errorEnvelopeSchema.parse(reply.json).error;

/** A running table with a campaign that carries the fictional pack, and a GM who can make drawn maps. */
async function drawnTable(options: Parameters<typeof bootTestServer>[0] = {}) {
  const test = await bootTestServer({ withPack: true, ...options });
  servers.push(test);
  const lan = await test.startSession();
  const gm = await gmClientFor(test.server.url);
  const dungeonId = (
    (await gm.post('/api/v1/dungeons', { body: { name: 'The Keep' }, view: 'gm' })).json as {
      data: { id: string };
    }
  ).data.id;

  const drawn = async (
    over: Record<string, unknown> = {},
  ): Promise<{ id: string; status: number; json: unknown }> => {
    const reply = await gm.post('/api/v1/maps/drawn', {
      body: { name: NAME, caption: CAPTION, dungeonId, drawingRef: ROOMS, ...over },
      view: 'gm',
    });
    return { id: (reply.json as { data?: { id: string } })?.data?.id as string, ...reply };
  };
  const svgFor = (client: TestClient, id: string) => client.get(`/api/v1/maps/${id}/drawing.svg`);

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
    await until(() => listening.snapshots.length > 0, `the ${view} snapshot`);
    return listening;
  };
  const tableOf = (l: Listening) => tableMapsModuleSchema.parse(l.snapshots.at(-1)?.modules.maps);
  return { test, lan, gm, dungeonId, drawn, svgFor, device, listen, tableOf };
}

const revealedHallAndAnnex = {
  settings: { revealed: { hall: true, annex: true }, overlays: { barricade: false } },
};

describe('a drawn map for each class of viewer', () => {
  it('gives the GM its own drawing, with the hidden room, and the table the same picture on every screen without it', async () => {
    const t = await drawnTable();
    const { id, status } = await t.drawn(revealedHallAndAnnex);
    expect(status).toBe(201);

    const forGm = await t.svgFor(t.gm, id);
    expect(forGm.status).toBe(200);
    expect(forGm.headers.get('content-type')).toMatch(/^image\/svg\+xml/);
    expect(forGm.headers.get('cache-control')).toBe('private, no-store');
    expect(forGm.text).toContain(marker.vault);

    const bodies: string[] = [];
    for (const [label, deviceClass, view] of [
      ['tablet', 'INTERACTIVE', 'interactive'],
      ['tv', 'DISPLAY', 'display'],
      ['phone', 'PLAYER', 'player'],
    ] as const) {
      const client = await t.device(label, deviceClass);
      const listening = await t.listen(view, client);
      const { imageUrl } = t.tableOf(listening).map!;
      const reply = await client.get(imageUrl, { exact: true });
      expect(reply.status, label).toBe(200);
      expect(reply.headers.get('cache-control'), label).toBe('private, no-store');
      expect(reply.text, label).not.toContain(marker.vault);
      expect(reply.text, label).toContain('<svg');
      bodies.push(reply.text);
    }
    expect(new Set(bodies).size, 'one drawing for the whole table').toBe(1);
    expect(bodies[0]).not.toBe(forGm.text);
  });

  it('answers a table device like an unknown map for anything but the active drawn map', async () => {
    const t = await drawnTable();
    const active = await t.drawn(revealedHallAndAnnex);
    const other = await t.drawn({
      name: 'Another floor',
      drawingRef: 'fictional/rooms-without-vault',
    });
    const tablet = await t.device('tablet', 'INTERACTIVE');
    const waiting = await t.device('waiting');
    const unknown = await t.svgFor(tablet, 'no-such-map');
    expect(unknown.status).toBe(404);

    const refusals = [
      await t.svgFor(tablet, other.id), // not the active map
      await t.svgFor(waiting, active.id), // not set up yet
      await t.svgFor(new TestClient(t.lan, 'stranger'), active.id), // not even joined
    ];
    for (const reply of refusals) {
      expect(reply.status).toBe(404);
      expect(errorOf(reply).code).toBe('NOT_FOUND');
      expect(Object.keys(errorOf(reply)).sort()).toEqual(Object.keys(errorOf(unknown)).sort());
    }
    // The GM may draw any drawn map; an unknown id is still unknown to the GM.
    expect((await t.svgFor(t.gm, other.id)).status).toBe(200);
    expect((await t.svgFor(t.gm, 'no-such-map')).status).toBe(404);
  });

  it('gives an image map no drawing, to anyone', async () => {
    const t = await drawnTable();
    const upload = await t.gm.post(`/api/v1/maps?name=Cellar&dungeonId=${t.dungeonId}`, {
      bytes: pngBytes(210, 140, quadrants(210, 140)),
      view: 'gm',
    });
    const imageId = (upload.json as { data: { id: string } }).data.id;
    expect((await t.svgFor(t.gm, imageId)).status).toBe(404);
  });

  it('shows the GM a drawn map by its drawing, with no player version, and the table no name, label or id of it', async () => {
    const t = await drawnTable();
    const { id } = await t.drawn(revealedHallAndAnnex);
    const gmView = gmMapsResponseSchema.parse((await t.gm.get('/api/v1/maps')).json).data;
    const map = gmView.dungeons[0]!.maps.find((m) => m.id === id)!;
    expect(map).toMatchObject({
      source: 'DRAWING',
      name: NAME,
      hasPlayerVersion: false,
      width: 1660,
      height: 880,
    });
    expect(map.originalUrl).toContain(`/maps/${id}/drawing.svg?k=`);
    expect(map.playerUrl).toMatch(/\/drawing\.svg\?k=[0-9a-f]{16}&variant=player$/);
  });

  it('refuses a drawing the pack does not have, and a campaign with no pack at all', async () => {
    const t = await drawnTable();
    const missing = await t.drawn({ drawingRef: 'fictional/not-there' });
    expect(missing.status).toBe(422);
    expect(errorOf(missing).code).toBe('DRAWING_UNAVAILABLE');

    const bare = await bootTestServer();
    servers.push(bare);
    const gm = await gmClientFor(bare.server.url);
    const dungeon = (await gm.post('/api/v1/dungeons', { body: { name: 'K' }, view: 'gm' }))
      .json as {
      data: { id: string };
    };
    const reply = await gm.post('/api/v1/maps/drawn', {
      body: { name: 'x', dungeonId: dungeon.data.id, drawingRef: ROOMS },
      view: 'gm',
    });
    expect(errorOf(reply).code).toBe('DRAWING_UNAVAILABLE');
  });
});

describe('the pack is loaded when the campaign opens, and not again during a session', () => {
  it('keeps drawing what it loaded when its file is edited, and draws the edit after the campaign is reopened', async () => {
    const t = await drawnTable();
    const { id } = await t.drawn(revealedHallAndAnnex);
    const before = await t.svgFor(t.gm, id);
    expect(before.text).toContain(marker.vault);

    const entry = join(t.test.campaignDir(), 'pack', 'index.js');
    writeFileSync(entry, readFileSync(entry, 'utf8').replaceAll(marker.vault, 'EDITED-MARKER'));
    const during = await t.svgFor(t.gm, id);
    expect(during.text).toContain(marker.vault);
    expect(during.text).not.toContain('EDITED-MARKER');

    // Reopening the campaign is what picks the edit up: the server starts again and opens what was open.
    const again = await t.test.restart();
    servers.push(again);
    const gm = await gmClientFor(again.server.url);
    const after = await t.svgFor(gm, id);
    expect(after.status).toBe(200);
    expect(after.text).toContain('EDITED-MARKER');
    expect(after.text).not.toContain(marker.vault);
  });
});

describe('the players’ drawing the GM can ask for', () => {
  it('is the table’s own, of any drawn map, from the address in the GM’s snapshot', async () => {
    const t = await drawnTable();
    await t.drawn(revealedHallAndAnnex);
    const { id } = await t.drawn({
      name: 'Another floor',
      drawingRef: 'fictional/rooms-without-vault',
      ...revealedHallAndAnnex,
    });
    const listed = gmMapsResponseSchema.parse((await t.gm.get('/api/v1/maps')).json).data;
    const [active, other] = listed.dungeons[0]!.maps;
    expect(other!.id).toBe(id);
    expect(listed.activeMapId).toBe(active!.id);

    for (const map of [active!, other!]) {
      const players = await t.gm.get(map.playerUrl!, { exact: true });
      expect(players.status, map.name).toBe(200);
      expect(players.text, map.name).not.toContain(marker.vault);
      expect(players.text, map.name).not.toContain(map.name);
    }
    const tablet = await t.device('tablet', 'INTERACTIVE');
    const listening = await t.listen('interactive', tablet);
    const onTable = await tablet.get(t.tableOf(listening).map!.imageUrl, { exact: true });
    expect((await t.gm.get(active!.playerUrl!, { exact: true })).text).toBe(onTable.text);
  });

  it('changes nothing for a table device, whatever it asks for', async () => {
    const t = await drawnTable();
    const active = await t.drawn(revealedHallAndAnnex);
    const other = await t.drawn({
      name: 'Another floor',
      drawingRef: 'fictional/rooms-without-vault',
    });
    const tablet = await t.device('tablet', 'INTERACTIVE');
    const plain = await t.svgFor(tablet, active.id);
    for (const variant of ['original', 'player']) {
      const asked = await tablet.get(`/api/v1/maps/${active.id}/drawing.svg?variant=${variant}`);
      expect(asked.text, variant).toBe(plain.text);
      expect(asked.text, variant).not.toContain(marker.vault);
      const hidden = await tablet.get(`/api/v1/maps/${other.id}/drawing.svg?variant=${variant}`);
      expect(hidden.status, variant).toBe(404);
    }
  });
});

describe('what a table device ever received', () => {
  it('holds nothing of a hidden room, a switched-off overlay, the map, the drawing or the pack', async () => {
    const t = await drawnTable();
    const { id } = await t.drawn(revealedHallAndAnnex);
    const clients: TestClient[] = [];
    for (const [label, deviceClass, view] of [
      ['tablet', 'INTERACTIVE', 'interactive'],
      ['tv', 'DISPLAY', 'display'],
      ['phone', 'PLAYER', 'player'],
    ] as const) {
      const client = await t.device(label, deviceClass);
      const listening = await t.listen(view, client);
      await client.get(t.tableOf(listening).map!.imageUrl, { exact: true });
      await t.svgFor(client, id);
      clients.push(client);
    }
    const secrets = [
      marker.vault,
      marker.vaultLabel,
      marker.barricade,
      marker.barricadeLabel,
      NAME,
      ROOMS,
      // Where the rooms are is for the GM alone: a hidden room's place is as secret as its contents (ADR-032).
      '"rects"',
      fictionalPackDir,
      join(t.test.campaignDir(), 'pack'),
      t.test.campaignDir(),
    ];
    for (const client of clients) {
      expect(client.received.length).toBeGreaterThan(3);
      for (const secret of secrets) expectNoSecret(secret, client.received);
    }
  });
});

describe('adding a drawn map from the pack, and a map that cannot be drawn', () => {
  it("lists the pack's drawings for the GM alone, with which a map uses, and refuses a used or unknown one", async () => {
    const t = await drawnTable();
    const ids = async () =>
      (
        (await t.gm.get('/api/v1/drawings')).json as {
          data: Array<{ drawingRef: string; used: boolean }>;
        }
      ).data;
    expect((await ids()).every((d) => !d.used)).toBe(true);
    expect((await ids()).map((d) => d.drawingRef)).toContain(ROOMS);

    expect((await t.drawn()).status).toBe(201);
    expect((await ids()).find((d) => d.drawingRef === ROOMS)?.used).toBe(true);

    const again = await t.drawn({ name: 'Twice' });
    expect(again.status).toBe(422);
    expect(errorOf(again).code).toBe('BUSINESS_RULE_VIOLATION');
    expect(JSON.stringify(errorOf(again))).toContain('DRAWING_IN_USE');
    const unknown = await t.drawn({ drawingRef: 'fictional/not-there' });
    expect(errorOf(unknown).code).toBe('DRAWING_UNAVAILABLE');
    const maps = gmMapsResponseSchema.parse((await t.gm.get('/api/v1/maps')).json).data;
    expect(maps.dungeons[0]!.maps).toHaveLength(1);

    const tablet = await t.device('tablet', 'INTERACTIVE');
    const refused = await tablet.get('/api/v1/drawings');
    expect(refused.status).toBeGreaterThanOrEqual(400);
    expect(refused.text).not.toContain(ROOMS);
  });

  it('a campaign with no pack offers no drawings, and still opens', async () => {
    const bare = await bootTestServer();
    servers.push(bare);
    const gm = await gmClientFor(bare.server.url);
    const reply = await gm.get('/api/v1/drawings');
    expect(reply.status).toBe(200);
    expect(reply.json).toEqual({ data: [] });
    expect((await gm.get('/api/v1/maps')).status).toBe(200);
  });

  it('marks a drawing that throws as broken for the GM, and tells the table only "not available" @check-17', async () => {
    const t = await drawnTable();
    const broken = await t.drawn({ name: 'The broken floor', drawingRef: 'fictional/throws' });
    expect(broken.status).toBe(201);
    const fine = await t.drawn({ name: 'A floor that works' });
    const tablet = await t.device('tablet', 'INTERACTIVE');
    const listening = await t.listen('interactive', tablet);

    const maps = gmMapsResponseSchema.parse((await t.gm.get('/api/v1/maps')).json).data;
    const byId = new Map(maps.dungeons[0]!.maps.map((m) => [m.id, m]));
    expect(byId.get(broken.id)?.error).toBe('DRAWING_UNAVAILABLE');
    expect(byId.get(fine.id)?.error).toBeNull();
    const asked = await t.svgFor(t.gm, broken.id);
    expect(asked.status).toBe(422);
    expect(errorOf(asked).code).toBe('DRAWING_UNAVAILABLE');
    expect((await t.svgFor(t.gm, fine.id)).status).toBe(200);

    // The first map is the one on the table: the table is told it cannot be shown, and nothing else.
    expect(t.tableOf(listening).map).toMatchObject({
      id: broken.id,
      unavailable: true,
      imageUrl: '',
    });
    expect((await t.svgFor(tablet, broken.id)).status).toBe(404);
    for (const secret of [
      'BOOM-DETAIL',
      '/fictional/private/path',
      'fictional/throws',
      'DRAWING_UNAVAILABLE',
      'The broken floor',
      fictionalPackDir,
      join(t.test.campaignDir(), 'pack'),
    ])
      expectNoSecret(secret, tablet.received);
  });

  it('opens the campaign with every drawn map broken when the pack does not load, and with one broken when a drawing is gone', async () => {
    const t = await drawnTable();
    const kept = await t.drawn({ name: 'Kept' });
    const gone = await t.drawn({ name: 'Gone', drawingRef: 'fictional/rooms-without-vault' });
    const entry = join(t.test.campaignDir(), 'pack', 'index.js');
    const original = readFileSync(entry, 'utf8');

    writeFileSync(entry, original.replace("'fictional/rooms-without-vault': build(false),", ''));
    const missing = await t.test.restart();
    servers.push(missing);
    const afterMissing = await gmClientFor(missing.server.url);
    const one = gmMapsResponseSchema.parse((await afterMissing.get('/api/v1/maps')).json).data;
    const errorsOf = (data: typeof one) =>
      Object.fromEntries(data.dungeons[0]!.maps.map((m) => [m.id, m.error]));
    expect(errorsOf(one)).toEqual({ [kept.id]: null, [gone.id]: 'DRAWING_UNAVAILABLE' });

    writeFileSync(entry, 'export default function drawings( {');
    const broken = await missing.restart();
    servers.push(broken);
    const afterBroken = await gmClientFor(broken.server.url);
    const all = gmMapsResponseSchema.parse((await afterBroken.get('/api/v1/maps')).json).data;
    expect(errorsOf(all)).toEqual({
      [kept.id]: 'DRAWING_UNAVAILABLE',
      [gone.id]: 'DRAWING_UNAVAILABLE',
    });
    expect((await afterBroken.get(`/api/v1/maps/${kept.id}/drawing.svg`)).status).toBe(422);
  });
});

/** Like `until`, for a check that has to ask the server (a picture, a view) each time. */
async function eventually(check: () => Promise<boolean>, what: string, timeoutMs = 4000) {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

describe('what the GM sets on a drawn map reaches every screen', () => {
  const PATCH = (id: string) => `/api/v1/maps/${id}/drawn`;

  /** The tablet, the TV and a phone, each listening, and the picture each was told to fetch. */
  async function screens(t: Awaited<ReturnType<typeof drawnTable>>) {
    const all = [] as Array<{ label: string; client: TestClient; listening: Listening }>;
    for (const [label, deviceClass, view] of [
      ['tablet', 'INTERACTIVE', 'interactive'],
      ['tv', 'DISPLAY', 'display'],
      ['phone', 'PLAYER', 'player'],
    ] as const) {
      const client = await t.device(label, deviceClass);
      all.push({ label, client, listening: await t.listen(view, client) });
    }
    const pictures = async () =>
      Promise.all(
        all.map(async ({ label, client, listening }) => {
          const url = t.tableOf(listening).map!.imageUrl;
          const reply = await client.get(url, { exact: true });
          expect(reply.status, label).toBe(200);
          return { label, url, svg: reply.text };
        }),
      );
    return { all, pictures };
  }

  it('shows the GM the rooms, overlays and options by label, and none of it to the table', async () => {
    const t = await drawnTable();
    const { id } = await t.drawn();
    const gmView = gmMapsResponseSchema.parse((await t.gm.get('/api/v1/maps')).json).data;
    expect(gmView.dungeons[0]!.maps.find((m) => m.id === id)!.drawn).toEqual({
      rooms: [
        {
          id: 'hall',
          label: 'Entrance hall',
          revealed: false,
          rects: [{ x: 120, y: 120, width: 400, height: 320 }],
        },
        {
          id: 'annex',
          label: 'Annex',
          revealed: false,
          rects: [{ x: 520, y: 120, width: 320, height: 320 }],
        },
        {
          id: 'vault',
          label: marker.vaultLabel,
          revealed: false,
          rects: [{ x: 120, y: 440, width: 400, height: 240 }],
        },
      ],
      overlays: [{ id: 'barricade', label: marker.barricadeLabel, on: false }],
      options: { grid: true, coords: true, lights: true },
    });
  });

  it('draws a revealed room and a switched-on overlay on every screen, and a hidden one on none', async () => {
    const t = await drawnTable();
    const { id } = await t.drawn(revealedHallAndAnnex);
    const { pictures } = await screens(t);
    const before = await pictures();
    for (const { label, svg } of before) {
      expect(svg, label).not.toContain(marker.vault);
      expect(svg, label).not.toContain(marker.barricade);
    }

    const room = await t.gm.patch(PATCH(id), { body: { revealed: { vault: true } }, view: 'gm' });
    expect(room.status).toBe(204);
    await eventually(
      async () =>
        (await pictures()).every(
          (p, i) => p.svg.includes(marker.vault) && p.url !== before[i]!.url,
        ),
      'the vault on every screen',
    );
    const afterRoom = await pictures();
    for (const { label, url } of afterRoom)
      expect(url, label).not.toBe(before.find((b) => b.label === label)!.url);

    const overlay = await t.gm.patch(PATCH(id), {
      body: { overlays: { barricade: true } },
      view: 'gm',
    });
    expect(overlay.status).toBe(204);
    await eventually(
      async () => (await pictures()).every((p) => p.svg.includes(marker.barricade)),
      'the barricade on every screen',
    );

    // Switched off again, and the room hidden again: gone from every screen.
    await t.gm.patch(PATCH(id), {
      body: { revealed: { vault: false }, overlays: { barricade: false } },
      view: 'gm',
    });
    await eventually(
      async () =>
        (await pictures()).every(
          (p) => !p.svg.includes(marker.vault) && !p.svg.includes(marker.barricade),
        ),
      'both gone from every screen',
    );
  });

  it('redraws every screen when a display option is switched, and the GM sees the new state @check-14', async () => {
    const t = await drawnTable();
    const { id } = await t.drawn(revealedHallAndAnnex);
    const { pictures } = await screens(t);
    const before = await pictures();
    for (const option of ['grid', 'coords', 'lights'] as const) {
      const last = await pictures();
      const reply = await t.gm.patch(PATCH(id), {
        body: { options: { [option]: false } },
        view: 'gm',
      });
      expect(reply.status, option).toBe(204);
      await eventually(
        async () => (await pictures()).every((p, i) => p.url !== last[i]!.url),
        `${option} redrawn`,
      );
    }
    const now = gmMapsResponseSchema.parse((await t.gm.get('/api/v1/maps')).json).data;
    expect(now.dungeons[0]!.maps.find((m) => m.id === id)!.drawn!.options).toEqual({
      grid: false,
      coords: false,
      lights: false,
    });
    expect((await pictures()).every((p, i) => p.svg !== before[i]!.svg)).toBe(true);
  });

  it('answers VALIDATION_ERROR for an unknown room, overlay or option, and changes nothing', async () => {
    const t = await drawnTable();
    const { id } = await t.drawn(revealedHallAndAnnex);
    const before = (await t.gm.get('/api/v1/maps')).text;
    for (const body of [
      { revealed: { cellar: true } },
      { overlays: { portcullis: true } },
      { options: { fog: true } },
      { revealed: { vault: true }, overlays: { portcullis: true } },
      { revealed: { vault: 'yes' } },
    ]) {
      const reply = await t.gm.patch(PATCH(id), { body, view: 'gm' });
      expect(reply.status, JSON.stringify(body)).toBe(400);
      expect(errorOf(reply).code, JSON.stringify(body)).toBe('VALIDATION_ERROR');
    }
    expect((await t.gm.get('/api/v1/maps')).text).toBe(before);
    expect((await t.svgFor(t.gm, id)).text).toContain(marker.vault);
  });

  it('refuses rooms, overlays and options on an image map, and changes nothing', async () => {
    const t = await drawnTable();
    const upload = await t.gm.post(`/api/v1/maps?name=Cellar&dungeonId=${t.dungeonId}`, {
      bytes: pngBytes(210, 140, quadrants(210, 140)),
      view: 'gm',
    });
    const imageId = (upload.json as { data: { id: string } }).data.id;
    const before = (await t.gm.get('/api/v1/maps')).text;
    for (const body of [
      { overlays: { barricade: true } },
      { options: { grid: false } },
      { revealed: { hall: true } },
    ]) {
      const reply = await t.gm.patch(PATCH(imageId), { body, view: 'gm' });
      expect(reply.status, JSON.stringify(body)).toBe(422);
      expect(errorOf(reply).code).toBe('BUSINESS_RULE_VIOLATION');
    }
    expect((await t.gm.get('/api/v1/maps')).text).toBe(before);
    const unknown = await t.gm.patch(PATCH('no-such-map'), {
      body: { options: { grid: false } },
      view: 'gm',
    });
    expect(unknown.status).toBe(404);
  });

  it("is the GM's alone: a tablet, a TV, a phone, a waiting device and a stranger are refused", async () => {
    const t = await drawnTable();
    const { id } = await t.drawn(revealedHallAndAnnex);
    const before = (await t.gm.get('/api/v1/maps')).text;
    const askers: Array<[string, TestClient]> = [
      ['tablet', await t.device('tablet', 'INTERACTIVE')],
      ['tv', await t.device('tv', 'DISPLAY')],
      ['phone', await t.device('phone', 'PLAYER')],
      ['waiting', await t.device('waiting')],
      ['stranger', new TestClient(t.lan, 'stranger')],
    ];
    for (const [label, client] of askers) {
      const reply = await client.patch(PATCH(id), {
        body: { revealed: { vault: true }, options: { grid: false } },
      });
      expect([401, 403], label).toContain(reply.status);
    }
    expect((await t.gm.get('/api/v1/maps')).text).toBe(before);
  });

  it('survives closing and reopening the campaign', async () => {
    const t = await drawnTable();
    const { id } = await t.drawn(revealedHallAndAnnex);
    await t.gm.patch(PATCH(id), {
      body: {
        revealed: { vault: true },
        overlays: { barricade: true },
        options: { coords: false },
      },
      view: 'gm',
    });
    const url = gmMapsResponseSchema.parse((await t.gm.get('/api/v1/maps')).json).data.dungeons[0]!
      .maps[0]!.originalUrl;
    const campaignId = /\/campaigns\/([^/]+)\//.exec(url)![1]!;
    const own = await gmComputerClientFor(t.test.server.url);
    // A campaign is closed between sessions: the table stops first.
    expect((await own.post('/api/v1/session/stop', { view: 'gm' })).status).toBeLessThan(300);
    expect((await own.post('/api/v1/campaigns/close', { view: 'gm' })).status).toBe(204);
    expect((await own.post(`/api/v1/campaigns/${campaignId}/open`, { view: 'gm' })).status).toBe(
      204,
    );
    const map = gmMapsResponseSchema
      .parse((await t.gm.get('/api/v1/maps')).json)
      .data.dungeons[0]!.maps.find((m) => m.id === id)!;
    expect(map.drawn?.options).toEqual({ grid: true, coords: false, lights: true });
    expect(map.drawn?.overlays).toEqual([
      { id: 'barricade', label: marker.barricadeLabel, on: true },
    ]);
    expect(map.drawn?.rooms.find((room) => room.id === 'vault')?.revealed).toBe(true);
  });

  it('survives a restart', async () => {
    const t = await drawnTable();
    const { id } = await t.drawn(revealedHallAndAnnex);
    await t.gm.patch(PATCH(id), {
      body: {
        revealed: { vault: true },
        overlays: { barricade: true },
        options: { lights: false },
      },
      view: 'gm',
    });
    const again = await t.test.restart();
    servers.push(again);
    const gm = await gmClientFor(again.server.url);
    const map = gmMapsResponseSchema
      .parse((await gm.get('/api/v1/maps')).json)
      .data.dungeons[0]!.maps.find((m) => m.id === id)!;
    expect(map.drawn).toMatchObject({
      rooms: expect.arrayContaining([
        expect.objectContaining({ id: 'vault', label: marker.vaultLabel, revealed: true }),
      ]),
      overlays: [{ id: 'barricade', label: marker.barricadeLabel, on: true }],
      options: { grid: true, coords: true, lights: false },
    });
    const svg = await t.svgFor(gm, id);
    expect(svg.text).toContain(marker.vault);
    expect(svg.text).toContain(marker.barricade);
  });
});

describe('placing tokens on a drawn map', () => {
  /** A definition, and a way to place it with or without a square, then read where it landed. */
  async function placing(t: Awaited<ReturnType<typeof drawnTable>>) {
    const definition = (
      (await t.gm.post('/api/v1/token-definitions', { body: { name: 'Goblin' }, view: 'gm' }))
        .json as { data: { id: string } }
    ).data.id;
    const place = (mapId: string, body: Record<string, unknown> = {}) =>
      t.gm.post(`/api/v1/maps/${mapId}/tokens`, {
        body: { definitionId: definition, ...body },
        view: 'gm',
      });
    const squares = async () =>
      gmTokensModuleSchema
        .parse(((await t.gm.get('/api/v1/token-definitions')).json as { data: unknown }).data)
        .instances.map((i) => [i.column, i.row]);
    const mapOf = async (id: string) =>
      gmMapsResponseSchema
        .parse((await t.gm.get('/api/v1/maps')).json)
        .data.dungeons[0]!.maps.find((m) => m.id === id)!;
    return { place, squares, mapOf };
  }

  it("puts tokens on the drawing's spawn square when no square is given, and keeps the usual way when one is", async () => {
    const t = await drawnTable();
    const { id } = await t.drawn(revealedHallAndAnnex);
    const { place, squares } = await placing(t);

    expect((await place(id)).status).toBe(201);
    expect(await squares()).toEqual([[4, 5]]);
    expect((await place(id, { column: 1, row: 1, hidden: true })).status).toBe(201);
    expect(await squares()).toEqual([
      [4, 5],
      [1, 1],
    ]);
  });

  it('refuses half a square on any map, and no square on an image map, changing nothing', async () => {
    const t = await drawnTable();
    const { id } = await t.drawn(revealedHallAndAnnex);
    const upload = await t.gm.post(`/api/v1/maps?name=Cellar&dungeonId=${t.dungeonId}`, {
      bytes: pngBytes(210, 140, quadrants(210, 140)),
      view: 'gm',
    });
    const imageId = (upload.json as { data: { id: string } }).data.id;
    const { place, squares } = await placing(t);

    for (const [map, body] of [
      [id, { column: 2 }],
      [id, { row: 2 }],
      [imageId, {}],
      [imageId, { column: 1 }],
    ] as const) {
      const reply = await place(map, body);
      expect(reply.status, JSON.stringify(body)).toBe(400);
      expect(errorOf(reply).code).toBe('VALIDATION_ERROR');
    }
    expect(await squares()).toEqual([]);
  });

  it('starts the grid from the drawing; a calibration moves the spawn square on the grid and never the drawing', async () => {
    const t = await drawnTable();
    const { id } = await t.drawn(revealedHallAndAnnex);
    const { place, squares, mapOf } = await placing(t);
    expect((await mapOf(id)).grid).toEqual({ enabled: true, cellSize: 40, offsetX: 0, offsetY: 0 });

    const tablet = await t.device('tablet', 'INTERACTIVE');
    const listening = await t.listen('interactive', tablet);
    const tableBefore = t.tableOf(listening).map!;
    const tableSvgBefore = (await tablet.get(tableBefore.imageUrl, { exact: true })).text;
    const gmSvgBefore = (await t.svgFor(t.gm, id)).text;

    const calibrated = await t.gm.patch(`/api/v1/maps/${id}`, {
      body: { grid: { cellSize: 80 } },
      view: 'gm',
    });
    expect(calibrated.status).toBeLessThan(300);
    expect((await mapOf(id)).grid.cellSize).toBe(80);

    // Every screen is told the new grid, and none of them is given a different drawing for it.
    await until(() => t.tableOf(listening).map!.grid.cellSize === 80, 'the calibrated grid');
    const tableAfter = t.tableOf(listening).map!;
    expect(tableAfter.columns).toBeLessThan(tableBefore.columns);
    expect(tableAfter.rows).toBeLessThan(tableBefore.rows);
    expect((await t.svgFor(t.gm, id)).text).toBe(gmSvgBefore);
    expect((await tablet.get(tableAfter.imageUrl, { exact: true })).text).toBe(tableSvgBefore);

    // The spawn square is the same spot of the picture: (4, 5) of 40-unit squares is (2, 2) of 80-unit ones.
    await place(id);
    expect(await squares()).toEqual([[2, 2]]);
  });
});

describe('a drawing opened as a page (threats P6, L5)', () => {
  it('may load and run nothing, and cannot be framed', async () => {
    const t = await drawnTable();
    const { id } = await t.drawn();
    const reply = await t.svgFor(t.gm, id);
    expect(reply.status).toBe(200);
    expect(reply.headers.get('content-security-policy')).toBe(
      "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
    );
  });
});
