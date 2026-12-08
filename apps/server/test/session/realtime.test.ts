import { afterEach, describe, expect, it, vi } from 'vitest';
import { SnapshotService } from '@innboard/application';
import {
  deviceDevicesModuleSchema,
  gmDevicesModuleSchema,
  gmDevicesResponseSchema,
  qrResponseSchema,
  waitingDevicesModuleSchema,
} from '@innboard/contracts';
import { expectNoSecret } from '@innboard/test-utils';
import {
  bootTestServer,
  openSocket,
  sleep,
  TEST_GM_KEY,
  TestClient,
  until,
  type Listening,
  type TestServer,
} from '../../src/harness/test-server.js';

const servers: TestServer[] = [];
const sockets: Listening[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const { socket } of sockets.splice(0)) socket.close();
  while (servers.length > 0) await servers.pop()!.close();
});

async function boot(options: Parameters<typeof bootTestServer>[0] = {}) {
  const test = await bootTestServer(options);
  servers.push(test);
  return test;
}
async function listen(
  base: string,
  view: string,
  client: TestClient,
  headers?: Record<string, string>,
) {
  const listening = await openSocket(base, view, client, headers);
  sockets.push(listening);
  return listening;
}

/** A running session, a GM, and a way to add phones that arrive over the LAN listener. */
async function table(options: Parameters<typeof bootTestServer>[0] = {}) {
  const test = await boot(options);
  const lan = await test.startSession();
  const gm = new TestClient(test.server.url, 'gm');
  await gm.gmSession();
  const devices = async () =>
    gmDevicesResponseSchema.parse((await gm.get('/api/v1/devices')).json).data;
  return {
    test,
    lan,
    gm,
    devices,
    async phone(label: string, userAgent?: string) {
      const client = new TestClient(lan, label);
      const shortId = await client.join(userAgent);
      return { client, shortId };
    },
    async assign(shortId: string, deviceClass: string) {
      const id = (await devices()).find((d) => d.shortId === shortId)!.id;
      return gm.post(`/api/v1/devices/${id}/assign`, { body: { deviceClass }, view: 'gm' });
    },
    async revoke(shortId: string) {
      const id = (await devices()).find((d) => d.shortId === shortId)!.id;
      return gm.post(`/api/v1/devices/${id}/revoke`, { view: 'gm' });
    },
  };
}

const lastModules = (l: Listening) =>
  l.snapshots.at(-1)?.modules.devices as Record<string, unknown> | undefined;

describe('who may connect, and as what', () => {
  it('refuses an unassigned device the table views, and a phone the GM view, saying where to go', async () => {
    const t = await table();
    const { client } = await t.phone('phone');
    for (const view of ['interactive', 'display', 'player']) {
      await expect(openSocket(t.lan, view, client), view).rejects.toMatchObject({
        data: { code: 'DEVICE_NOT_ASSIGNED', reason: 'join' },
      });
    }
    await expect(openSocket(t.lan, 'gm', client)).rejects.toMatchObject({
      data: { code: 'FORBIDDEN', reason: 'gm-key' },
    });
  });

  it('refuses a device that never joined, and an invented view', async () => {
    const t = await table();
    const stranger = new TestClient(t.lan, 'stranger');
    await expect(openSocket(t.lan, 'join', stranger)).rejects.toMatchObject({
      data: { code: 'UNAUTHORIZED', reason: 'join' },
    });
    const { client } = await t.phone('phone');
    await expect(openSocket(t.lan, 'admin', client)).rejects.toMatchObject({
      data: { code: 'BAD_REQUEST' },
    });
  });

  it('refuses a handshake from another origin or under another name', async () => {
    const t = await table();
    const { client } = await t.phone('phone');
    await expect(
      openSocket(t.lan, 'join', client, { origin: 'http://evil.example' }),
    ).rejects.toBeDefined();
    await expect(openSocket(t.lan, 'join', client, { host: 'evil.example' })).rejects.toBeDefined();
    const ok = await listen(t.lan, 'join', client);
    expect(ok.socket.connected).toBe(true);
  });

  it('lets a GM-capable session open a table view unassigned (the TV on the GM computer)', async () => {
    const t = await table();
    const tv = await listen(t.test.server.url, 'display', t.gm);
    await until(() => tv.snapshots.length > 0, 'the TV snapshot');
    expect(lastModules(tv)).toEqual({ deviceClass: 'DISPLAY' });
  });

  it('knows the GM by the loopback address alone, with no cookie', async () => {
    const t = await table({ isGmAddress: undefined });
    const local = new TestClient(t.test.server.url, 'local');
    const gm = await listen(t.test.server.url, 'gm', local);
    await until(() => gm.snapshots.length > 0, 'the GM snapshot');
    expect(lastModules(gm)).toMatchObject({ mode: 'SESSION' });
  });
});

describe('what each viewer receives', () => {
  it('a waiting device gets its short id and nothing of the game', async () => {
    const t = await table();
    const { client, shortId } = await t.phone('waiting');
    const waiting = await listen(t.lan, 'join', client);
    await until(() => waiting.snapshots.length > 0, 'the join snapshot');
    expect(waiting.snapshots[0]).toMatchObject({ view: 'join', modules: { devices: { shortId } } });
    expect(Object.keys(waiting.snapshots[0]!.modules)).toEqual(['devices']);
    expect(waiting.events.map((e) => e.event)).toEqual(['connection.ready', 'state.snapshot']);
  });

  it('the GM sees every device, the session and who is online', async () => {
    const t = await table();
    const a = await t.phone('a');
    await t.phone('b');
    const gm = await listen(t.test.server.url, 'gm', t.gm);
    await until(() => gm.snapshots.length > 0, 'the GM snapshot');
    const first = lastModules(gm) as {
      mode: string;
      lan: Array<{ url: string }>;
      devices: Array<{ shortId: string; online: boolean }>;
    };
    expect(first.mode).toBe('SESSION');
    expect(first.lan[0]!.url).toBe(t.lan);
    expect(first.devices).toHaveLength(2);
    expect(first.devices.every((d) => d.online === false)).toBe(true);

    const online = await listen(t.lan, 'join', a.client);
    await until(
      () => (lastModules(gm) as typeof first).devices.find((d) => d.shortId === a.shortId)!.online,
      'a to be online',
    );
    online.socket.close();
    await until(
      () => !(lastModules(gm) as typeof first).devices.find((d) => d.shortId === a.shortId)!.online,
      'a to be offline',
    );
  });

  it('an assigned device sees only its own class', async () => {
    const t = await table();
    const tv = await t.phone('tv');
    await t.assign(tv.shortId, 'DISPLAY');
    const socket = await listen(t.lan, 'display', tv.client);
    await until(() => socket.snapshots.length > 0, 'the TV snapshot');
    expect(socket.snapshots[0]).toMatchObject({
      view: 'display',
      modules: { devices: { deviceClass: 'DISPLAY' } },
    });
    expect(JSON.stringify(socket.snapshots[0])).not.toContain('shortId');
  });

  it('revisions never go backwards on a connection', async () => {
    const t = await table();
    const gm = await listen(t.test.server.url, 'gm', t.gm);
    for (let i = 0; i < 4; i++) await t.phone(`p${i}`);
    await until(
      () => (lastModules(gm) as { devices: unknown[] }).devices.length === 4,
      'four devices',
    );
    const revisions = gm.snapshots.map((s) => s.revision);
    expect(revisions).toEqual([...revisions].sort((x, y) => x - y));
  });
});

describe('the snapshots match the shared contract', () => {
  it('each viewer receives exactly the slice its contract allows, and no more', async () => {
    const t = await table();
    const tv = await t.phone('tv');
    const waiting = await t.phone('waiting');
    await t.assign(tv.shortId, 'DISPLAY');

    const gm = await listen(t.test.server.url, 'gm', t.gm);
    const tvSocket = await listen(t.lan, 'display', tv.client);
    const waitingSocket = await listen(t.lan, 'join', waiting.client);
    await until(
      () =>
        gm.snapshots.length > 0 &&
        tvSocket.snapshots.length > 0 &&
        waitingSocket.snapshots.length > 0,
      'snapshots',
    );

    expect(() => gmDevicesModuleSchema.parse(lastModules(gm))).not.toThrow();
    expect(() => deviceDevicesModuleSchema.parse(lastModules(tvSocket))).not.toThrow();
    expect(() => waitingDevicesModuleSchema.parse(lastModules(waitingSocket))).not.toThrow();
  });
});

describe('pushing changes', () => {
  it('tells a waiting device it was assigned, with the view to open, then shows it its class', async () => {
    const t = await table();
    const { client, shortId } = await t.phone('phone');
    const waiting = await listen(t.lan, 'join', client);
    await until(() => waiting.snapshots.length > 0, 'the first snapshot');

    expect((await t.assign(shortId, 'PLAYER')).status).toBe(200);
    await until(() => waiting.events.some((e) => e.event === 'device.assigned'), 'device.assigned');
    expect(waiting.events.find((e) => e.event === 'device.assigned')!.data).toEqual({
      view: 'player',
    });
    await until(() => lastModules(waiting)?.deviceClass === 'PLAYER', 'the PLAYER snapshot');
  });

  it('tells a device that was assigned BEFORE its join page connected where to go (a race the real browser found)', async () => {
    const t = await table();
    const { client, shortId } = await t.phone('phone');
    await t.assign(shortId, 'DISPLAY'); // the GM is quicker than the page's socket
    const late = await listen(t.lan, 'join', client);
    await until(() => late.events.some((e) => e.event === 'device.assigned'), 'device.assigned');
    expect(late.events.find((e) => e.event === 'device.assigned')!.data).toEqual({
      view: 'display',
    });
    // It is told once, not again on every later change.
    await t.phone('another');
    await sleep(200);
    expect(late.events.filter((e) => e.event === 'device.assigned')).toHaveLength(1);
  });

  it('a waiting device is not told it was assigned just for connecting', async () => {
    const t = await table();
    const { client } = await t.phone('phone');
    const waiting = await listen(t.lan, 'join', client);
    await until(() => waiting.snapshots.length > 0, 'the snapshot');
    expect(waiting.events.map((e) => e.event)).not.toContain('device.assigned');
  });

  it('sends no snapshot to a viewer whose view did not change (a waiting-list change does not ping the TV)', async () => {
    const t = await table();
    const tv = await t.phone('tv');
    await t.assign(tv.shortId, 'DISPLAY');
    const tvSocket = await listen(t.lan, 'display', tv.client);
    const gm = await listen(t.test.server.url, 'gm', t.gm);
    await until(
      () => tvSocket.snapshots.length === 1 && gm.snapshots.length >= 1,
      'first snapshots',
    );

    const tvBefore = tvSocket.snapshots.length;
    const gmBefore = gm.snapshots.length;
    await t.phone('newcomer');
    await until(() => gm.snapshots.length > gmBefore, 'the GM to hear about the newcomer');
    await sleep(250);
    expect(tvSocket.snapshots).toHaveLength(tvBefore);
  });

  it('disconnecting a device tells its open socket, closes it, and refuses it afterwards', async () => {
    const t = await table();
    const tv = await t.phone('tv');
    await t.assign(tv.shortId, 'DISPLAY');
    const socket = await listen(t.lan, 'display', tv.client);
    await until(() => socket.snapshots.length > 0, 'the TV snapshot');

    expect((await t.revoke(tv.shortId)).status).toBe(200);
    await until(() => !socket.socket.connected, 'the socket to close');
    expect(socket.events.map((e) => e.event)).toContain('device.disconnected');
    await expect(openSocket(t.lan, 'display', tv.client)).rejects.toMatchObject({
      data: { reason: 'join' },
    });
  });

  it('changing the class of a connected device tells it the new view and closes the old one', async () => {
    const t = await table();
    const phone = await t.phone('phone');
    await t.assign(phone.shortId, 'PLAYER');
    const socket = await listen(t.lan, 'player', phone.client);
    await until(() => socket.snapshots.length > 0, 'the player snapshot');

    await t.assign(phone.shortId, 'DISPLAY');
    await until(() => !socket.socket.connected, 'the socket to close');
    expect(socket.events.find((e) => e.event === 'device.assigned')!.data).toEqual({
      view: 'display',
    });
  });

  it('a device that reconnects gets the complete current snapshot at once', async () => {
    const t = await table();
    const tv = await t.phone('tv');
    await t.assign(tv.shortId, 'DISPLAY');
    const first = await listen(t.lan, 'display', tv.client);
    await until(() => first.snapshots.length > 0, 'the first snapshot');
    first.socket.close();

    await t.phone('another');
    const second = await listen(t.lan, 'display', tv.client);
    await until(() => second.snapshots.length > 0, 'the snapshot after reconnecting');
    expect(second.snapshots[0]).toMatchObject({ modules: { devices: { deviceClass: 'DISPLAY' } } });
    expect(second.snapshots[0]!.revision).toBeGreaterThanOrEqual(first.snapshots[0]!.revision);
  });
});

describe('End session', () => {
  it('disconnects the sockets that came over the LAN, keeps the GM on loopback, and closes the port', async () => {
    const t = await table();
    const tv = await t.phone('tv');
    await t.assign(tv.shortId, 'DISPLAY');
    const lanSocket = await listen(t.lan, 'display', tv.client);
    const gmSocket = await listen(t.test.server.url, 'gm', t.gm);
    await until(
      () => lanSocket.snapshots.length > 0 && gmSocket.snapshots.length > 0,
      'both connected',
    );

    await t.gm.post('/api/v1/session/stop', { view: 'gm' });
    await until(() => !lanSocket.socket.connected, 'the LAN socket to close');
    expect(gmSocket.socket.connected).toBe(true);
    await expect(new TestClient(t.lan).get('/api/v1/health')).rejects.toThrow();
    await until(
      () => (lastModules(gmSocket) as { mode: string }).mode === 'PLANNING',
      'the GM to see planning mode',
    );
  });
});

describe('what the screens are told about the session', () => {
  const names = (l: Listening) => l.events.map((e) => e.event);

  it('tells a TV and a tablet that the GM ended the session, in a message that carries nothing, and no phone', async () => {
    const t = await table();
    const devices = await Promise.all(
      (['DISPLAY', 'INTERACTIVE', 'PLAYER'] as const).map(async (deviceClass) => {
        const device = await t.phone(deviceClass);
        await t.assign(device.shortId, deviceClass);
        return device;
      }),
    );
    const [tv, tablet, phone] = [
      await listen(t.lan, 'display', devices[0]!.client),
      await listen(t.lan, 'interactive', devices[1]!.client),
      await listen(t.lan, 'player', devices[2]!.client),
    ];
    const all = [tv, tablet, phone];
    await until(() => all.every((l) => l.snapshots.length > 0), 'every first snapshot');

    await t.gm.post('/api/v1/session/stop', { view: 'gm' });
    await until(() => all.every((l) => !l.socket.connected), 'the sockets to close');
    for (const screen of [tv, tablet])
      expect(screen.events.at(-1)).toEqual({ event: 'session.completed', data: undefined });
    expect(names(phone)).not.toContain('session.completed');

    // The next session finds the same TV still assigned: nothing to pair again.
    const again = await listen(await t.test.startSession(), 'display', devices[0]!.client);
    await until(() => again.snapshots.length > 0, 'the TV back in the next session');
  });

  it('tells a TV on the GM computer, which stays connected, when the session ends and when the next begins', async () => {
    const t = await table();
    const tv = await listen(t.test.server.url, 'display', t.gm);
    const console_ = await listen(t.test.server.url, 'gm', t.gm);
    await until(() => tv.snapshots.length > 0 && console_.snapshots.length > 0, 'both connected');

    await t.gm.post('/api/v1/session/stop', { view: 'gm' });
    await until(() => names(tv).includes('session.completed'), 'the end of the session');
    await t.test.startSession();
    await until(
      () => names(tv).lastIndexOf('session.started') > names(tv).indexOf('session.completed'),
      'the next session',
    );
    expect(tv.socket.connected).toBe(true);
    expect(names(console_).filter((name) => name.startsWith('session.'))).toEqual([]);
  });

  it.each(['display', 'interactive'] as const)(
    'tells a %s screen that connects during a session that the table is open, after its snapshot, and none in planning',
    async (view) => {
      const t = await table();
      const during = await listen(t.test.server.url, view, t.gm);
      await until(() => names(during).includes('session.started'), 'the open table');
      expect(names(during)).toEqual(['connection.ready', 'state.snapshot', 'session.started']);

      // One that reconnects while no session runs must keep its closing card: it is told nothing.
      await t.gm.post('/api/v1/session/stop', { view: 'gm' });
      const after = await listen(t.test.server.url, view, t.gm);
      await until(() => after.snapshots.length > 0, 'the planning snapshot');
      await sleep(150);
      expect(names(after)).toEqual(['connection.ready', 'state.snapshot']);
    },
  );
});

describe('secret search over everything received in real time', () => {
  it('the GM key, the tablet token and other devices cookies never reach phones, TVs or waiting devices', async () => {
    const t = await table();
    const tablet = qrResponseSchema.parse(
      (await t.gm.post('/api/v1/join-qr/tablet', { view: 'gm' })).json,
    ).data;
    const token = new URL(tablet.url).searchParams.get('t')!;

    const tv = await t.phone('tv');
    const phone = await t.phone('phone');
    const waiting = await t.phone('waiting');
    await t.assign(tv.shortId, 'DISPLAY');
    await t.assign(phone.shortId, 'PLAYER');

    await listen(t.lan, 'display', tv.client);
    await listen(t.lan, 'player', phone.client);
    const waitingSocket = await listen(t.lan, 'join', waiting.client);
    await listen(t.test.server.url, 'gm', t.gm);
    await until(() => waitingSocket.snapshots.length > 0, 'snapshots');
    await t.phone('late'); // a change after everyone connected
    await sleep(200);

    const everyone = [tv, phone, waiting];
    for (const { client } of everyone) {
      expectNoSecret(TEST_GM_KEY, client.received);
      expectNoSecret(token, client.received);
      for (const other of everyone) {
        if (other.client === client) continue; // a device does see its own cookie
        expectNoSecret(other.client.cookies.get('pr_device')!, client.received);
      }
    }
  });
});

describe('a device that cannot be served', () => {
  it('does not stop the others from receiving a change, and is logged by id', async () => {
    const t = await table();
    const bad = await t.phone('bad');
    await t.assign(bad.shortId, 'PLAYER');
    const badId = (await t.devices()).find((d) => d.shortId === bad.shortId)!.id;
    // The broken device connects first, so it comes before the GM in the publishing order.
    await listen(t.lan, 'player', bad.client);
    const gm = await listen(t.test.server.url, 'gm', t.gm);
    await until(() => gm.snapshots.length > 0, 'the GM snapshot');

    const project = SnapshotService.prototype.project;
    vi.spyOn(SnapshotService.prototype, 'project').mockImplementation(function (
      this: SnapshotService,
      ...args
    ) {
      if ((args[1] as { deviceId?: string }).deviceId === badId) throw new Error('boom');
      return project.apply(this, args);
    });

    const before = gm.snapshots.length;
    await t.phone('newcomer');
    await until(() => gm.snapshots.length > before, 'the GM to hear of the newcomer');
    // The devices get their snapshot up to 150 ms after the GM (ticket 0.8/03).
    await until(
      () => t.test.logs.text().includes('publishing to a device failed'),
      'the failure to be logged',
    );
    expect(t.test.logs.text().split('publishing to a device failed').length - 1).toBe(1);
    expect(t.test.logs.text()).toContain(badId);
    expect(t.test.logs.text()).not.toContain(bad.client.cookies.get('pr_device')!);
  });
});
