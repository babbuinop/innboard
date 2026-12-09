import { afterEach, describe, expect, it } from 'vitest';
import {
  errorEnvelopeSchema,
  gmCharactersModuleSchema,
  gmDevicesResponseSchema,
  gmTokensModuleSchema,
  moveTokenAckSchema,
  pickerCharactersModuleSchema,
  displayCharactersModuleSchema,
  qrResponseSchema,
  tableTokensModuleSchema,
  TOKEN_MOVE_EVENT,
  type MoveTokenAck,
} from '@innboard/contracts';
import { expectNoSecret, pngBytes, quadrants } from '@innboard/test-utils';
import {
  bootTestServer,
  gmClientFor,
  openSocket,
  sleep,
  TEST_GM_KEY,
  TestClient,
  until,
  type Listening,
  type TestServer,
} from '../../src/harness/test-server.js';

const SECRET_NAME = 'Skeleton king of the Ashen Court';

const servers: TestServer[] = [];
const sockets: Listening[] = [];

afterEach(async () => {
  for (const listening of sockets.splice(0)) listening.socket.close();
  for (const server of servers.splice(0).reverse()) await server.close();
});

const errorOf = (reply: { json: unknown }) => errorEnvelopeSchema.parse(reply.json).error;
const idOf = (reply: { json: unknown }) => (reply.json as { data: { id: string } }).data.id;

/** A running table with a 700 x 420 map (10 columns by 6 rows), the GM, and helpers for devices. */
async function table(options: Parameters<typeof bootTestServer>[0] = {}) {
  const test = await bootTestServer(options);
  servers.push(test);
  const lan = await test.startSession();
  const gm = await gmClientFor(test.server.url);

  const dungeonId = idOf(
    await gm.post('/api/v1/dungeons', { body: { name: 'Crypt' }, view: 'gm' }),
  );
  const mapId = idOf(
    await gm.post(`/api/v1/maps?name=Map%201&dungeonId=${dungeonId}`, {
      bytes: pngBytes(700, 420, quadrants(700, 420)),
      view: 'gm',
    }),
  );

  const deviceIdOf = async (shortId: string) =>
    gmDevicesResponseSchema
      .parse((await gm.get('/api/v1/devices')).json)
      .data.find((d) => d.shortId === shortId)!.id;
  const assign = async (shortId: string, deviceClass: string) => {
    await gm.post(`/api/v1/devices/${await deviceIdOf(shortId)}/assign`, {
      body: { deviceClass },
      view: 'gm',
    });
  };
  const device = async (label: string, deviceClass?: string) => {
    const client = new TestClient(lan, label);
    const shortId = await client.join();
    if (deviceClass) await assign(shortId, deviceClass);
    return { client, shortId };
  };
  const listen = async (view: string, client: TestClient) => {
    const listening = await openSocket(lan, view, client);
    sockets.push(listening);
    await until(() => listening.snapshots.length > 0, `the ${view} snapshot`);
    return listening;
  };
  const character = async (name: string) =>
    idOf(await gm.post('/api/v1/characters', { body: { name }, view: 'gm' }));
  const definition = async (name: string, extra: object = {}) =>
    idOf(await gm.post('/api/v1/token-definitions', { body: { name, ...extra }, view: 'gm' }));
  const place = async (
    definitionId: string,
    column: number,
    row: number,
    extra: { hidden?: boolean; count?: number } = {},
  ) => {
    const reply = await gm.post(`/api/v1/maps/${mapId}/tokens`, {
      body: { definitionId, column, row, ...extra },
      view: 'gm',
    });
    return (reply.json as { data: { ids: string[] } }).data.ids;
  };
  const gmTokens = async () =>
    gmTokensModuleSchema.parse(
      ((await gm.get('/api/v1/token-definitions')).json as { data: unknown }).data,
    );
  /** The PC token definition of a character, as the GM sees it. */
  const pcDefinition = async (characterId: string) =>
    (await gmTokens()).definitions.find((d) => d.characterId === characterId)!;
  const claim = (client: TestClient, characterId: string) =>
    client.post('/api/v1/devices/me/character', { body: { characterId }, view: 'player' });
  const move = (listening: Listening, payload: unknown): Promise<MoveTokenAck> =>
    listening.socket
      .timeout(3000)
      .emitWithAck(TOKEN_MOVE_EVENT, payload)
      .then((ack: unknown) => moveTokenAckSchema.parse(ack));

  return {
    test,
    lan,
    gm,
    mapId,
    device,
    deviceIdOf,
    assign,
    listen,
    character,
    definition,
    place,
    gmTokens,
    pcDefinition,
    claim,
    move,
  };
}

const tableTokens = (l: Listening) =>
  tableTokensModuleSchema.parse(l.snapshots.at(-1)?.modules.tokens).tokens;
const at = (l: Listening, label: string) => tableTokens(l).find((token) => token.label === label);

describe('characters and the phone picker', () => {
  it('the GM makes characters; the phone sees them with a taken flag and takes one', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    await t.character('Bran');
    const { client: phone } = await t.device('phone', 'PLAYER');
    const listening = await t.listen('player', phone);

    const picker = pickerCharactersModuleSchema.parse(listening.snapshots[0]!.modules.characters);
    expect(picker.characters.map((c) => [c.name, c.taken])).toEqual([
      ['Mira', false],
      ['Bran', false],
    ]);

    const reply = await t.claim(phone, mira);
    expect(reply.status).toBe(200);
    await until(
      () =>
        pickerCharactersModuleSchema.parse(listening.snapshots.at(-1)!.modules.characters)
          .ownCharacterId === mira,
      'the phone to learn its own character',
    );
  });

  it('a second phone gets CHARACTER_TAKEN, and is never told who holds it', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    const first = (await t.device('first', 'PLAYER')).client;
    const second = (await t.device('second', 'PLAYER')).client;
    expect((await t.claim(first, mira)).status).toBe(200);

    const refused = await t.claim(second, mira);
    expect(refused.status).toBe(409);
    expect(errorOf(refused).code).toBe('CHARACTER_TAKEN');
    const list = await second.get('/api/v1/devices/me/characters');
    expect(
      pickerCharactersModuleSchema.parse((list.json as { data: unknown }).data).characters,
    ).toEqual([{ id: mira, name: 'Mira', taken: true, portrait: null }]);
  });

  it('two phones claiming at the very same moment: exactly one wins', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    const clients = await Promise.all(
      ['a', 'b', 'c', 'd'].map(async (label) => (await t.device(label, 'PLAYER')).client),
    );
    const replies = await Promise.all(clients.map((client) => t.claim(client, mira)));
    expect(replies.filter((r) => r.status === 200)).toHaveLength(1);
    expect(replies.filter((r) => r.status === 409)).toHaveLength(3);
  });

  it('only a phone may use the picker; a tablet, a TV and a waiting device are refused', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    const others: Array<[string, string | undefined]> = [
      ['tablet', 'INTERACTIVE'],
      ['tv', 'DISPLAY'],
      ['waiting', undefined],
    ];
    for (const [label, deviceClass] of others) {
      const { client } = await t.device(label, deviceClass);
      expect((await client.get('/api/v1/devices/me/characters')).status).toBe(403);
      expect((await t.claim(client, mira)).status).toBe(403);
    }
    expect(
      (await new TestClient(t.lan, 'stranger').get('/api/v1/devices/me/characters')).status,
    ).toBe(401);
  });

  it('the phone can let go, and the GM can free a stale one', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    const bran = await t.character('Bran');
    const a = await t.device('a', 'PLAYER');
    const b = await t.device('b', 'PLAYER');
    await t.claim(a.client, mira);
    await t.claim(b.client, bran);

    expect((await a.client.delete('/api/v1/devices/me/character', { view: 'player' })).status).toBe(
      204,
    );
    expect((await t.claim(b.client, mira)).status).toBe(200); // b switches to the freed Mira

    const bId = await t.deviceIdOf(b.shortId);
    expect((await t.gm.delete(`/api/v1/devices/${bId}/character`)).status).toBe(204);
    expect((await t.claim(a.client, mira)).status).toBe(200);
  });

  it('a disconnected phone gives its character back', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    const old = await t.device('old', 'PLAYER');
    await t.claim(old.client, mira);
    await t.gm.post(`/api/v1/devices/${await t.deviceIdOf(old.shortId)}/revoke`, { view: 'gm' });

    const fresh = (await t.device('fresh', 'PLAYER')).client;
    expect((await t.claim(fresh, mira)).status).toBe(200);
  });

  it('only the GM manages characters', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    for (const [label, deviceClass, view] of [
      ['phone', 'PLAYER', 'player'],
      ['tablet', 'INTERACTIVE', 'interactive'],
      ['tv', 'DISPLAY', 'display'],
    ] as const) {
      const { client } = await t.device(label, deviceClass);
      const attempts = [
        client.post('/api/v1/characters', { body: { name: 'X' }, view }),
        client.patch(`/api/v1/characters/${mira}`, { body: { name: 'X' }, view }),
        client.delete(`/api/v1/characters/${mira}`, { view }),
        client.post(`/api/v1/join-qr/character/${mira}`, { view }),
        client.get('/api/v1/characters'),
      ];
      for (const reply of await Promise.all(attempts)) expect(reply.status).toBe(403);
    }
    expect(
      gmCharactersModuleSchema.parse(
        ((await t.gm.get('/api/v1/characters')).json as { data: unknown }).data,
      ).characters,
    ).toHaveLength(1);
  });
});

describe('a character QR code', () => {
  it('scanned by a waiting phone, it makes it that character’s player in one step, once', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    const qr = qrResponseSchema.parse(
      (await t.gm.post(`/api/v1/join-qr/character/${mira}`, { view: 'gm' })).json,
    );
    const token = new URL(qr.data.url).searchParams.get('t')!;
    expect(new URL(qr.data.url).pathname).toBe('/join');

    const newcomer = new TestClient(t.lan, 'newcomer');
    await newcomer.join();
    const redeemed = await newcomer.post('/api/v1/join/redeem', { body: { token } });
    expect(redeemed.status).toBe(200);
    expect(redeemed.json).toMatchObject({ data: { status: 'ASSIGNED', deviceClass: 'PLAYER' } });
    expect(
      pickerCharactersModuleSchema.parse(
        ((await newcomer.get('/api/v1/devices/me/characters')).json as { data: unknown }).data,
      ).ownCharacterId,
    ).toBe(mira);

    const second = new TestClient(t.lan, 'second');
    await second.join();
    const again = await second.post('/api/v1/join/redeem', { body: { token } });
    expect(errorOf(again).code).toBe('JOIN_TOKEN_INVALID');
  });

  it('never reaches a non-GM: the code, its token and its URL stay on the GM console', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    const tv = await t.device('tv', 'DISPLAY');
    const phone = await t.device('phone', 'PLAYER');
    const tvSocket = await t.listen('display', tv.client);
    const phoneSocket = await t.listen('player', phone.client);
    const qr = qrResponseSchema.parse(
      (await t.gm.post(`/api/v1/join-qr/character/${mira}`, { view: 'gm' })).json,
    );
    const token = new URL(qr.data.url).searchParams.get('t')!;
    await sleep(200);
    expect(tvSocket.snapshots.length + phoneSocket.snapshots.length).toBeGreaterThan(0);
    for (const client of [tv.client, phone.client]) expectNoSecret(token, client.received);
  });

  it('asking for one needs a character that exists', async () => {
    const t = await table();
    expect((await t.gm.post('/api/v1/join-qr/character/nope', { view: 'gm' })).status).toBe(404);
  });
});

describe('what a TV is told to name the characters (DESIGN_SYSTEM §9.7.1)', () => {
  const onTv = (listening: Listening) =>
    displayCharactersModuleSchema
      .parse(listening.snapshots.at(-1)?.modules.characters)
      .characters.map((c) => [c.name, c.held]);

  it('learns live that a phone took a character, and that it is free again', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    await t.character('Bran');
    const tv = await t.device('tv', 'DISPLAY');
    const listening = await t.listen('display', tv.client);
    expect(onTv(listening)).toEqual([
      ['Mira', false],
      ['Bran', false],
    ]);

    const phone = (await t.device('phone', 'PLAYER')).client;
    expect((await t.claim(phone, mira)).status).toBe(200);
    await until(() => onTv(listening)[0]![1] === true, 'the TV to learn Mira is held');
    expect(onTv(listening)[1]).toEqual(['Bran', false]);

    await phone.delete('/api/v1/devices/me/character', { view: 'player' });
    await until(() => onTv(listening)[0]![1] === false, 'the TV to learn Mira is free');
  });

  it('SECRET SEARCH: no join token, character code, hidden token, holder or unpublished handout', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    await t.place((await t.pcDefinition(mira)).id, 1, 1);
    const king = await t.definition(SECRET_NAME, { glyph: '☠' });
    const [hidden] = await t.place(king, 8, 4, { hidden: true });
    // A hidden PC too: its character's name waits on the idle screen, its token stays secret.
    const bran = await t.character('Bran');
    const [hiddenPc] = await t.place((await t.pcDefinition(bran)).id, 2, 2, { hidden: true });
    const draft = idOf(
      await t.gm.post('/api/v1/handouts', {
        view: 'gm',
        body: {
          title: 'The poisoner confesses',
          description: 'under the third flagstone',
          gmNotes: 'burn it on sight',
          document: { heading: 'I did it', sections: [] },
        },
      }),
    );
    const codeFrom = async (path: string) => {
      const reply = await t.gm.post(path, { view: 'gm' });
      const url = qrResponseSchema.parse(reply.json).data.url;
      return new URL(url).searchParams.get('t')!;
    };
    const characterCode = await codeFrom(`/api/v1/join-qr/character/${bran}`);
    const tabletCode = await codeFrom('/api/v1/join-qr/tablet');

    const phone = await t.device('phone', 'PLAYER');
    const tv = await t.device('tv', 'DISPLAY');
    const listening = await t.listen('display', tv.client);
    await t.claim(phone.client, mira);
    await until(() => onTv(listening)[0]![1] === true, 'the TV to learn Mira is held');
    for (const path of ['/api/v1/join-qr/generic', '/api/v1/handouts', '/api/v1/characters'])
      await tv.client.get(path);

    // The search looks where the names arrive: what the TV may have is there.
    expect(JSON.stringify(listening.snapshots.at(-1))).toContain('"name":"Mira"');
    const secrets = [
      characterCode,
      tabletCode,
      TEST_GM_KEY,
      SECRET_NAME,
      '☠',
      hidden!,
      king,
      hiddenPc!,
      draft,
      'The poisoner confesses',
      'under the third flagstone',
      'burn it on sight',
      'I did it',
      phone.shortId,
      await t.deviceIdOf(phone.shortId),
      mira,
      bran,
    ];
    for (const secret of secrets) expectNoSecret(secret, tv.client.received);
  });
});

describe('NPC tokens placed while planning, on a map the table is not showing', () => {
  it('four hidden skeletons are S1 to S4 there, and no table device ever receives one', async () => {
    const t = await table();
    const dungeonId = idOf(
      await t.gm.post('/api/v1/dungeons', { body: { name: 'Deeper' }, view: 'gm' }),
    );
    const prepared = idOf(
      await t.gm.post(`/api/v1/maps?name=Prepared&dungeonId=${dungeonId}`, {
        bytes: pngBytes(700, 420, quadrants(700, 420)),
        view: 'gm',
      }),
    );
    const show = async (mapId: string) => {
      const shown = await t.gm.put('/api/v1/table/map', { body: { mapId }, view: 'gm' });
      expect(shown.status).toBeLessThan(300);
    };
    await show(t.mapId);

    const tablet = await t.device('tablet', 'INTERACTIVE');
    const tv = await t.device('tv', 'DISPLAY');
    const tabletSocket = await t.listen('interactive', tablet.client);
    const tvSocket = await t.listen('display', tv.client);

    const skeleton = await t.definition(SECRET_NAME, { glyph: 'S' });
    const reply = await t.gm.post(`/api/v1/maps/${prepared}/tokens`, {
      body: { definitionId: skeleton, column: 8, row: 0, hidden: true, count: 4 },
      view: 'gm',
    });
    expect(reply.status).toBe(201);
    const { ids } = (reply.json as { data: { ids: string[] } }).data;

    const placed = (await t.gmTokens()).instances.filter((i) => i.mapId === prepared);
    expect(placed.map((i) => [i.number, i.column, i.row, i.hidden])).toEqual([
      [1, 8, 0, true],
      [2, 9, 0, true],
      [3, 0, 1, true],
      [4, 1, 1, true],
    ]);

    // The prepared map goes on the table: still nothing of the hidden copies.
    await show(prepared);
    await sleep(300);
    for (const who of [tablet, tv])
      for (const secret of [SECRET_NAME, 'Skeleton', skeleton, ...ids])
        expectNoSecret(secret, who.client.received);

    // The GM shows one: it alone reaches the table.
    await t.gm.patch(`/api/v1/map-tokens/${ids[1]}`, { body: { hidden: false }, view: 'gm' });
    for (const listening of [tabletSocket, tvSocket]) {
      await until(() => tableTokens(listening).length === 1, 'the copy the GM showed');
      expect(tableTokens(listening).map((token) => token.id)).toEqual([ids[1]]);
    }
  });
});

describe('token definitions and numbered instances', () => {
  it('four goblins are one definition and four numbered instances, in the GM view', async () => {
    const t = await table();
    const goblin = await t.definition('Goblin');
    const ids = await t.place(goblin, 2, 1, { count: 4 });
    expect(ids).toHaveLength(4);
    const tokens = await t.gmTokens();
    expect(tokens.definitions.filter((d) => d.name === 'Goblin')).toHaveLength(1);
    expect(tokens.instances.map((i) => i.label)).toEqual([
      'Goblin 1',
      'Goblin 2',
      'Goblin 3',
      'Goblin 4',
    ]);
  });

  it('refuses bad requests with a stable code and changes nothing', async () => {
    const t = await table();
    const goblin = await t.definition('Goblin');
    const outside = await t.gm.post(`/api/v1/maps/${t.mapId}/tokens`, {
      body: { definitionId: goblin, column: 9, row: 5, count: 3 },
      view: 'gm',
    });
    expect(errorOf(outside).details?.[0]?.code).toBe('OUTSIDE_GRID');
    expect((await t.gmTokens()).instances).toEqual([]);
    const unknown = await t.gm.post(`/api/v1/maps/${t.mapId}/tokens`, {
      body: { definitionId: 'nope', column: 0, row: 0 },
      view: 'gm',
    });
    expect(unknown.status).toBe(404);
    const forged = await t.gm.post(`/api/v1/maps/${t.mapId}/tokens`, {
      body: { definitionId: goblin, column: 0, row: 0, characterId: 'x' },
      view: 'gm',
    });
    expect(forged.status).toBe(400);
  });

  it('only the GM defines, places, changes or deletes tokens', async () => {
    const t = await table();
    const goblin = await t.definition('Goblin');
    const [instance] = await t.place(goblin, 0, 0);
    for (const [label, deviceClass, view] of [
      ['phone', 'PLAYER', 'player'],
      ['tablet', 'INTERACTIVE', 'interactive'],
      ['tv', 'DISPLAY', 'display'],
    ] as const) {
      const { client } = await t.device(label, deviceClass);
      const attempts = [
        client.post('/api/v1/token-definitions', { body: { name: 'X' }, view }),
        client.patch(`/api/v1/token-definitions/${goblin}`, { body: { name: 'X' }, view }),
        client.delete(`/api/v1/token-definitions/${goblin}`, { view }),
        client.post(`/api/v1/maps/${t.mapId}/tokens`, {
          body: { definitionId: goblin, column: 0, row: 0 },
          view,
        }),
        client.patch(`/api/v1/map-tokens/${instance}`, { body: { hidden: true }, view }),
        client.delete(`/api/v1/map-tokens/${instance}`, { view }),
        client.get('/api/v1/token-definitions'),
      ];
      for (const reply of await Promise.all(attempts)) expect(reply.status).toBe(403);
    }
    expect((await t.gmTokens()).instances).toHaveLength(1);
  });
});

describe('moving a token over the realtime connection', () => {
  async function scene(options: Parameters<typeof bootTestServer>[0] = {}) {
    const t = await table(options);
    const mira = await t.character('Mira');
    const bran = await t.character('Bran');
    const [miraToken] = await t.place((await t.pcDefinition(mira)).id, 1, 1);
    const [branToken] = await t.place((await t.pcDefinition(bran)).id, 2, 1);
    const goblin = await t.definition('Goblin');
    const [goblinToken] = await t.place(goblin, 5, 3);
    const king = await t.definition(SECRET_NAME, { glyph: '☠' });
    const [hiddenToken] = await t.place(king, 8, 4, { hidden: true });

    const phone = await t.device('phone', 'PLAYER');
    await t.claim(phone.client, mira);
    const tablet = await t.device('tablet', 'INTERACTIVE');
    const tv = await t.device('tv', 'DISPLAY');
    const waiting = await t.device('waiting');
    const phoneSocket = await t.listen('player', phone.client);
    const tabletSocket = await t.listen('interactive', tablet.client);
    const tvSocket = await t.listen('display', tv.client);
    const waitingSocket = await t.listen('join', waiting.client);
    const gmSocket = await t.listen('gm', t.gm);
    await until(
      () => [phoneSocket, tabletSocket, tvSocket, gmSocket].every((l) => l.snapshots.length > 0),
      'every snapshot',
    );
    return {
      t,
      mira,
      bran,
      miraToken: miraToken!,
      branToken: branToken!,
      goblinToken: goblinToken!,
      hiddenToken: hiddenToken!,
      phone,
      tablet,
      tv,
      waiting,
      phoneSocket,
      tabletSocket,
      tvSocket,
      waitingSocket,
      gmSocket,
    };
  }

  it('the phone that holds Mira moves Mira, and the tablet, the TV and the GM all see it', async () => {
    const s = await scene();
    expect(await s.t.move(s.phoneSocket, { instanceId: s.miraToken, column: 6, row: 2 })).toEqual({
      ok: true,
    });
    await until(
      () =>
        [s.tabletSocket, s.tvSocket, s.phoneSocket].every(
          (l) => at(l, 'Mira')?.column === 6 && at(l, 'Mira')?.row === 2,
        ),
      'every table device to see Mira move',
    );
    expect(at(s.phoneSocket, 'Mira')?.own).toBe(true);
    expect(at(s.tabletSocket, 'Mira')?.own).toBe(false);
    await until(
      () =>
        gmTokensModuleSchema
          .parse(s.gmSocket.snapshots.at(-1)!.modules.tokens)
          .instances.some((i) => i.label === 'Mira' && i.column === 6),
      'the GM to see it too',
    );
  });

  it('a burst of moves reaches the tablet as a few snapshots, the last position always among them (ticket 0.8/03)', async () => {
    const s = await scene();
    const before = s.tabletSocket.snapshots.length;
    // A hand dragging: ten moves 40 ms apart. Every move used to be published on its own.
    for (let column = 0; column < 10; column++) {
      await s.t.move(s.phoneSocket, { instanceId: s.miraToken, column, row: 4 });
      await sleep(40);
    }
    await until(
      () => at(s.tabletSocket, 'Mira')?.column === 9,
      'the tablet to see the last position',
    );
    await sleep(300);
    expect(at(s.tabletSocket, 'Mira')?.column).toBe(9);
    expect(s.tabletSocket.snapshots.length - before).toBeLessThanOrEqual(5);
  });

  it('the same phone cannot move Bran, a goblin or anything but its own: FORBIDDEN, and nothing moves', async () => {
    const s = await scene();
    for (const instanceId of [s.branToken, s.goblinToken]) {
      expect(await s.t.move(s.phoneSocket, { instanceId, column: 0, row: 0 })).toEqual({
        ok: false,
        code: 'FORBIDDEN',
      });
    }
    expect(at(s.tabletSocket, 'Bran')).toMatchObject({ column: 2, row: 1 });
    expect(at(s.tabletSocket, 'Goblin 1')).toMatchObject({ column: 5, row: 3 });
  });

  it('a forged character, class or device in the message is refused before anything is looked at', async () => {
    const s = await scene();
    for (const forged of [{ characterId: s.bran }, { deviceClass: 'INTERACTIVE' }, { as: 'GM' }]) {
      expect(
        await s.t.move(s.phoneSocket, { instanceId: s.branToken, column: 0, row: 0, ...forged }),
      ).toEqual({ ok: false, code: 'VALIDATION_ERROR' });
    }
    expect(at(s.tabletSocket, 'Bran')).toMatchObject({ column: 2, row: 1 });
  });

  it('the tablet drags any PC, held or not, and its snapshot says so', async () => {
    const s = await scene();
    expect(tableTokens(s.tabletSocket).map((token) => [token.label, token.movable])).toEqual([
      ['Mira', true],
      ['Bran', true],
      ['Goblin 1', false],
    ]);
    for (const other of [s.phoneSocket, s.tvSocket]) {
      expect(tableTokens(other).some((token) => 'movable' in token)).toBe(false);
    }
    for (const instanceId of [s.miraToken, s.branToken]) {
      expect(await s.t.move(s.tabletSocket, { instanceId, column: 0, row: 5 })).toEqual({
        ok: true,
      });
    }
    await until(() => at(s.tvSocket, 'Bran')?.row === 5, 'the TV to see Bran move');
  });

  it('a forged move of a monster by the tablet is FORBIDDEN, and nothing moves', async () => {
    const s = await scene();
    expect(
      await s.t.move(s.tabletSocket, { instanceId: s.goblinToken, column: 0, row: 0 }),
    ).toEqual({ ok: false, code: 'FORBIDDEN' });
    // A move that is allowed comes after it, so the snapshot that shows it is newer than the refusal.
    await s.t.move(s.tabletSocket, { instanceId: s.miraToken, column: 6, row: 2 });
    await until(() => at(s.tvSocket, 'Mira')?.column === 6, 'the TV to see Mira move');
    // A TV's NPC label is the bare number: the name is the GM's to switch on.
    expect(at(s.tvSocket, '1')).toMatchObject({ column: 5, row: 3 });
  });

  it('a hidden token and one that does not exist give a tablet and a phone exactly the same answer', async () => {
    const s = await scene();
    for (const socket of [s.tabletSocket, s.phoneSocket]) {
      const hidden = await s.t.move(socket, { instanceId: s.hiddenToken, column: 0, row: 0 });
      const missing = await s.t.move(socket, { instanceId: 'no-such-token', column: 0, row: 0 });
      expect(hidden).toEqual({ ok: false, code: 'NOT_FOUND' });
      expect(hidden).toEqual(missing);
    }
    const gmView = gmTokensModuleSchema.parse(s.gmSocket.snapshots.at(-1)!.modules.tokens);
    expect(gmView.instances.find((i) => i.id === s.hiddenToken)).toMatchObject({
      column: 8,
      row: 4,
    });
  });

  it('the TV may move nothing, and answers every id the same way', async () => {
    const s = await scene();
    for (const instanceId of [s.goblinToken, s.hiddenToken, 'no-such-token']) {
      expect(await s.t.move(s.tvSocket, { instanceId, column: 0, row: 0 })).toEqual({
        ok: false,
        code: 'FORBIDDEN',
      });
    }
  });

  it('a waiting device that opens a socket on /join may move nothing', async () => {
    const s = await scene();
    expect(
      await s.t.move(s.waitingSocket, { instanceId: s.goblinToken, column: 0, row: 0 }),
    ).toEqual({ ok: false, code: 'FORBIDDEN' });
  });

  it('the GM moves anything, hidden included', async () => {
    const s = await scene();
    expect(await s.t.move(s.gmSocket, { instanceId: s.hiddenToken, column: 1, row: 5 })).toEqual({
      ok: true,
    });
    const patched = await s.t.gm.patch(`/api/v1/map-tokens/${s.goblinToken}`, {
      body: { column: 9, row: 0 },
    });
    expect(patched.status).toBe(204);
    await until(() => at(s.tvSocket, '1')?.column === 9, 'the REST move to arrive');
  });

  it('a square outside the grid is refused, and a hidden token appears when the GM shows it', async () => {
    const s = await scene();
    expect(await s.t.move(s.tabletSocket, { instanceId: s.miraToken, column: 10, row: 0 })).toEqual(
      { ok: false, code: 'BUSINESS_RULE_VIOLATION' },
    );
    expect(tableTokens(s.tvSocket)).toHaveLength(3);
    await s.t.gm.patch(`/api/v1/map-tokens/${s.hiddenToken}`, { body: { hidden: false } });
    await until(() => tableTokens(s.tvSocket).length === 4, 'the shown token to appear');
  });

  it('the phone loses the right to move the moment the GM frees its character', async () => {
    const s = await scene();
    expect((await s.t.move(s.phoneSocket, { instanceId: s.miraToken, column: 3, row: 3 })).ok).toBe(
      true,
    );
    await s.t.gm.delete(`/api/v1/devices/${await s.t.deviceIdOf(s.phone.shortId)}/character`);
    expect(await s.t.move(s.phoneSocket, { instanceId: s.miraToken, column: 4, row: 4 })).toEqual({
      ok: false,
      code: 'FORBIDDEN',
    });
  });

  it('a hand can drag a few times a second, but a flood is cut off', async () => {
    const s = await scene({
      limits: { joinPerMinute: 1000, secretsPerMinute: 1000, movesPerSecond: 3 },
    });
    const answers = [];
    for (let i = 0; i < 6; i++)
      answers.push(await s.t.move(s.tabletSocket, { instanceId: s.miraToken, column: i, row: 0 }));
    expect(answers.slice(0, 3).every((a) => a.ok)).toBe(true);
    expect(answers.slice(3)).toEqual(Array(3).fill({ ok: false, code: 'RATE_LIMITED' }));
  });

  it('survives a restart: the characters, the tokens and who holds what', async () => {
    const s = await scene();
    await s.t.move(s.phoneSocket, { instanceId: s.miraToken, column: 6, row: 2 });
    await sleep(100);
    const restarted = await s.t.test.restart();
    servers.splice(servers.indexOf(s.t.test), 1, restarted);
    const lan = await restarted.startSession();
    const gm = await gmClientFor(restarted.server.url);

    const tokens = gmTokensModuleSchema.parse(
      ((await gm.get('/api/v1/token-definitions')).json as { data: unknown }).data,
    );
    expect(tokens.instances.find((i) => i.label === 'Mira')).toMatchObject({ column: 6, row: 2 });
    // The same phone, with the same cookie, still holds Mira.
    const phone = new TestClient(lan, 'phone again');
    for (const [name, value] of s.phone.client.cookies) phone.cookies.set(name, value);
    const own = pickerCharactersModuleSchema.parse(
      ((await phone.get('/api/v1/devices/me/characters')).json as { data: unknown }).data,
    );
    expect(own.ownCharacterId).toBe(s.mira);
  });
});

describe('secret search over everything a non-GM receives', () => {
  it('a hidden token’s name, glyph and id never reach a tablet, a TV, a phone or a waiting device', async () => {
    const t = await table();
    const mira = await t.character('Mira');
    await t.place((await t.pcDefinition(mira)).id, 1, 1);
    const goblin = await t.definition('Goblin');
    await t.place(goblin, 3, 3, { count: 2 });
    const king = await t.definition(SECRET_NAME, { glyph: '☠' });
    const [hidden] = await t.place(king, 8, 4, { hidden: true });

    const phone = await t.device('phone', 'PLAYER');
    await t.claim(phone.client, mira);
    const other = await t.device('other phone', 'PLAYER');
    const tablet = await t.device('tablet', 'INTERACTIVE');
    const tv = await t.device('tv', 'DISPLAY');
    const waiting = await t.device('waiting');
    const listeners: Record<string, Listening> = {};
    for (const [view, who] of [
      ['player', phone],
      ['player', other],
      ['interactive', tablet],
      ['display', tv],
      ['join', waiting],
    ] as const)
      listeners[who.shortId] = await t.listen(view, who.client);
    await sleep(250);

    // A token is dragged and a hidden one is poked at while everyone is connected.
    await t.move(listeners[tablet.shortId]!, { instanceId: hidden!, column: 0, row: 0 });
    for (const who of [phone, other, tablet, tv, waiting]) {
      await who.client.get('/api/v1/token-definitions');
      await who.client.get('/api/v1/characters');
    }
    await sleep(150);

    const everyone = [phone, other, tablet, tv, waiting];
    for (const secret of [SECRET_NAME, 'Skeleton', '☠', hidden!, king])
      for (const who of everyone) expectNoSecret(secret, who.client.received);

    // The identifier of a definition never reaches the table, and nobody but the GM learns which phone is Mira's.
    for (const who of everyone) expectNoSecret(goblin, who.client.received);
    const miraPhoneId = await t.deviceIdOf(phone.shortId);
    for (const who of [other, tablet, tv, waiting]) {
      expectNoSecret(miraPhoneId, who.client.received);
      expectNoSecret(phone.shortId, who.client.received);
    }
  });
});

describe('Name on TV', () => {
  const nameOf = (l: Listening, label: string) => at(l, label)?.name;

  it('the TV writes the definition name under every visible instance, no number, only when switched on @check-24', async () => {
    const t = await table();
    await t.gm.put('/api/v1/table/map', { body: { mapId: t.mapId }, view: 'gm' });
    const named = await t.definition('Marsh goblin', { nameOnTv: true });
    const quiet = await t.definition(SECRET_NAME);
    await t.place(named, 0, 0, { count: 2 });
    await t.place(quiet, 0, 3);
    const tv = await t.device('tv', 'DISPLAY');
    const tablet = await t.device('tablet', 'INTERACTIVE');
    const phone = await t.device('phone', 'PLAYER');
    const onTv = await t.listen('display', tv.client);
    const onTablet = await t.listen('interactive', tablet.client);
    const onPhone = await t.listen('player', phone.client);
    for (const l of [onTv, onTablet, onPhone])
      await until(() => tableTokens(l).length === 3, 'the tokens');

    expect(tableTokens(onTv).map((token) => [token.label, token.name])).toEqual([
      ['Marsh goblin 1', 'Marsh goblin'],
      ['Marsh goblin 2', 'Marsh goblin'],
      ['1', undefined],
    ]);
    // Never on the tablet or a phone: the option is for the TV alone.
    for (const l of [onTablet, onPhone])
      expect(tableTokens(l).map((token) => token.name)).toEqual([undefined, undefined, undefined]);
    // The TV is told no name that is off, in its label or anywhere else.
    for (const secret of [SECRET_NAME, 'Skeleton']) expectNoSecret(secret, tv.client.received);
  });

  it('follows a rename and the switch, and is off by default', async () => {
    const t = await table();
    await t.gm.put('/api/v1/table/map', { body: { mapId: t.mapId }, view: 'gm' });
    const orc = await t.definition('Orc');
    expect((await t.gmTokens()).definitions.find((d) => d.id === orc)!.nameOnTv).toBe(false);
    await t.place(orc, 1, 1);
    const tv = await t.device('tv', 'DISPLAY');
    const onTv = await t.listen('display', tv.client);
    await until(() => tableTokens(onTv).length === 1, 'the TV to see the orc');
    expect(nameOf(onTv, 'Orc 1')).toBeUndefined();

    await t.gm.patch(`/api/v1/token-definitions/${orc}`, { body: { nameOnTv: true } });
    await until(() => nameOf(onTv, 'Orc 1') === 'Orc', 'the name to appear');
    await t.gm.patch(`/api/v1/token-definitions/${orc}`, { body: { name: 'Warchief' } });
    await until(() => nameOf(onTv, 'Warchief 1') === 'Warchief', 'the rename to reach the TV');
    await t.gm.patch(`/api/v1/token-definitions/${orc}`, { body: { nameOnTv: false } });
    await until(() => nameOf(onTv, 'Warchief 1') === undefined, 'the name to go');
    expect(
      (await t.gm.patch(`/api/v1/token-definitions/${orc}`, { body: { nameOnTv: 'yes' } })).status,
    ).toBe(400);
  });

  it('SECRET SEARCH: a hidden instance never gives its definition name away, even with the option on', async () => {
    const t = await table();
    await t.gm.put('/api/v1/table/map', { body: { mapId: t.mapId }, view: 'gm' });
    const lurker = await t.definition('The Lurker Below', { nameOnTv: true });
    await t.place(lurker, 4, 4, { hidden: true });
    const tv = await t.device('tv', 'DISPLAY');
    const onTv = await t.listen('display', tv.client);
    await tv.client.get('/api/v1/token-definitions');
    await sleep(150);
    expect(tableTokens(onTv)).toEqual([]);
    expectNoSecret('Lurker', tv.client.received);

    // Shown at last, it is named; hidden again, the name leaves with it.
    const [id] = (await t.gmTokens()).instances.map((i) => i.id);
    await t.gm.patch(`/api/v1/map-tokens/${id}`, { body: { hidden: false } });
    await until(
      () => nameOf(onTv, 'The Lurker Below 1') === 'The Lurker Below',
      'the name to show',
    );
  });
});
