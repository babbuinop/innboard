import { afterEach, describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  deviceSelfResponseSchema,
  errorEnvelopeSchema,
  gmDevicesResponseSchema,
  qrResponseSchema,
} from '@innboard/contracts';
import { expectNoSecret } from '@innboard/test-utils';
import {
  bootTestServer,
  openSocket,
  sleep,
  TEST_CAMPAIGN_NAME,
  TEST_GM_KEY,
  TestClient,
  until,
  type Listening,
  type TestServer,
} from '../../src/harness/test-server.js';

const open: TestServer[] = [];
afterEach(async () => {
  while (open.length > 0) await open.pop()!.close();
});
async function boot(options: Parameters<typeof bootTestServer>[0] = {}) {
  const test = await bootTestServer(options);
  open.push(test);
  return test;
}

const self = (reply: { json: unknown }) => deviceSelfResponseSchema.parse(reply.json).data;
const errorOf = (reply: { json: unknown }) => errorEnvelopeSchema.parse(reply.json).error;

async function gmClient(test: TestServer): Promise<TestClient> {
  const gm = new TestClient(test.server.url, 'gm');
  expect((await gm.gmSession()).status).toBe(204);
  return gm;
}

describe('joining', () => {
  it('registers a device, hands over its cookie once, and joining again is the same device', async () => {
    const test = await boot();
    const phone = new TestClient(test.server.url, 'phone');
    const first = await phone.post('/api/v1/join');
    expect(first.status).toBe(201);
    expect(self(first)).toMatchObject({ status: 'WAITING', deviceClass: null, view: 'join' });

    const cookie = first.headers.getSetCookie()[0]!;
    expect(cookie).toMatch(/^pr_device=/);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).not.toMatch(/Secure/i); // plain HTTP on the LAN (ADR-015)

    const again = await phone.post('/api/v1/join');
    expect(again.status).toBe(200);
    expect(again.headers.getSetCookie()).toHaveLength(0);
    expect(self(again).shortId).toBe(self(first).shortId);
  });

  it('a device that was never set up has no status', async () => {
    const test = await boot();
    const stranger = new TestClient(test.server.url, 'stranger');
    const reply = await stranger.get('/api/v1/devices/me');
    expect(reply.status).toBe(401);
    expect(errorOf(reply)).toMatchObject({ code: 'UNAUTHORIZED', details: [{ code: 'join' }] });
  });

  it('shows the GM every waiting device with its short id and a hint, and nobody else', async () => {
    const test = await boot();
    const phone = new TestClient(test.server.url, 'phone');
    const tv = new TestClient(test.server.url, 'tv');
    const phoneId = await phone.join(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) AppleWebKit Safari/605',
    );
    const tvId = await tv.join('Mozilla/5.0 (SMART-TV; Linux; Tizen 6.0) AppleWebKit');
    expect(phoneId).not.toBe(tvId);

    expect((await phone.get('/api/v1/devices')).status).toBe(403);

    const gm = await gmClient(test);
    const list = gmDevicesResponseSchema.parse((await gm.get('/api/v1/devices')).json).data;
    expect(list.map((d) => d.shortId).sort()).toEqual([phoneId, tvId].sort());
    expect(list.find((d) => d.shortId === phoneId)).toMatchObject({
      name: 'iPhone · Safari',
      status: 'WAITING',
      online: false,
      roundTripMs: null,
    });
    expect(list.find((d) => d.shortId === tvId)?.name).toBe('TV');
  });

  it('stores only a hash of the cookie: its value is nowhere in the database files', async () => {
    const test = await boot();
    const phone = new TestClient(test.server.url, 'phone');
    await phone.join();
    const cookieValue = phone.cookies.get('pr_device')!;
    expect(cookieValue.length).toBeGreaterThanOrEqual(32);

    const dataDir = join(test.dir, 'data');
    const files = readdirSync(dataDir).filter((name) => name.startsWith('innboard.sqlite'));
    expect(files).toContain('innboard.sqlite');
    for (const file of files) {
      expect(readFileSync(join(dataDir, file)).includes(Buffer.from(cookieValue)), file).toBe(
        false,
      );
    }
  });
});

describe('assignment', () => {
  it('lets the GM assign a class, and the device sees the view it should open', async () => {
    const test = await boot();
    const tv = new TestClient(test.server.url, 'tv');
    const shortId = await tv.join();
    const gm = await gmClient(test);
    const row = gmDevicesResponseSchema
      .parse((await gm.get('/api/v1/devices')).json)
      .data.find((d) => d.shortId === shortId)!;

    expect(
      (
        await gm.post(`/api/v1/devices/${row.id}/assign`, {
          body: { deviceClass: 'DISPLAY' },
          view: 'gm',
        })
      ).status,
    ).toBe(200);
    expect(self(await tv.get('/api/v1/devices/me'))).toMatchObject({
      status: 'ASSIGNED',
      deviceClass: 'DISPLAY',
      view: 'display',
    });
  });

  it('refuses a phone that tries to assign itself, and any class that is not a browser class', async () => {
    const test = await boot();
    const phone = new TestClient(test.server.url, 'phone');
    await phone.join();
    const gm = await gmClient(test);
    const id = gmDevicesResponseSchema.parse((await gm.get('/api/v1/devices')).json).data[0]!.id;

    const selfAssign = await phone.post(`/api/v1/devices/${id}/assign`, {
      body: { deviceClass: 'PLAYER' },
      view: 'gm',
    });
    expect(selfAssign.status).toBe(403);
    expect(errorOf(selfAssign).details).toEqual([{ code: 'gm-key' }]);

    for (const deviceClass of ['GM', 'ADMIN', 'display', '']) {
      const reply = await gm.post(`/api/v1/devices/${id}/assign`, {
        body: { deviceClass },
        view: 'gm',
      });
      expect(reply.status, deviceClass).toBe(400);
    }
    expect((await gm.post(`/api/v1/devices/${id}/assign`, { body: {}, view: 'gm' })).status).toBe(
      400,
    );
    expect(
      (
        await gm.post('/api/v1/devices/nope/assign', {
          body: { deviceClass: 'DISPLAY' },
          view: 'gm',
        })
      ).status,
    ).toBe(404);
    expect(self(await phone.get('/api/v1/devices/me')).status).toBe('WAITING');
  });

  it('disconnecting makes the device unknown again: it must join anew', async () => {
    const test = await boot();
    const phone = new TestClient(test.server.url, 'phone');
    const firstId = await phone.join();
    const gm = await gmClient(test);
    const id = gmDevicesResponseSchema.parse((await gm.get('/api/v1/devices')).json).data[0]!.id;
    await gm.post(`/api/v1/devices/${id}/assign`, { body: { deviceClass: 'PLAYER' }, view: 'gm' });
    expect((await gm.post(`/api/v1/devices/${id}/revoke`, { view: 'gm' })).status).toBe(200);

    expect((await phone.get('/api/v1/devices/me')).status).toBe(401);
    expect(gmDevicesResponseSchema.parse((await gm.get('/api/v1/devices')).json).data).toHaveLength(
      0,
    );

    const again = await phone.post('/api/v1/join');
    expect(again.status).toBe(201);
    expect(self(again).shortId).not.toBe(firstId);
    expect(self(again).status).toBe('WAITING');
  });
});

describe('the tablet QR code', () => {
  async function tabletToken(gm: TestClient): Promise<{ token: string; url: string }> {
    const reply = await gm.post('/api/v1/join-qr/tablet', { view: 'gm' });
    const data = qrResponseSchema.parse(reply.json).data;
    return { url: data.url, token: new URL(data.url).searchParams.get('t')! };
  }

  it('turns the device that redeems it into the tablet, once', async () => {
    const test = await boot();
    const lan = await test.startSession();
    const gm = await gmClient(test);
    const { url, token } = await tabletToken(gm);
    expect(url).toBe(`${lan}/join?t=${encodeURIComponent(token)}`);

    const tablet = new TestClient(lan, 'tablet');
    await tablet.join();
    const redeemed = await tablet.post('/api/v1/join/redeem', { body: { token } });
    expect(self(redeemed)).toMatchObject({
      status: 'ASSIGNED',
      deviceClass: 'INTERACTIVE',
      view: 'interactive',
    });

    const second = new TestClient(lan, 'second');
    await second.join();
    const reused = await second.post('/api/v1/join/redeem', { body: { token } });
    expect(reused.status).toBe(400);
    expect(errorOf(reused).code).toBe('JOIN_TOKEN_INVALID');
  });

  it('a wrong guess does nothing and does not burn the real token; a device must have joined first', async () => {
    const test = await boot();
    const lan = await test.startSession();
    const gm = await gmClient(test);
    const { token } = await tabletToken(gm);

    const tablet = new TestClient(lan, 'tablet');
    expect((await tablet.post('/api/v1/join/redeem', { body: { token } })).status).toBe(401);
    await tablet.join();
    expect(
      errorOf(await tablet.post('/api/v1/join/redeem', { body: { token: 'wrong' } })).code,
    ).toBe('JOIN_TOKEN_INVALID');
    expect((await tablet.post('/api/v1/join/redeem', { body: { token } })).status).toBe(200);
  });

  it('expires after five minutes, and a new one replaces the old', async () => {
    const test = await boot();
    const lan = await test.startSession();
    const gm = await gmClient(test);

    const old = await tabletToken(gm);
    const fresh = await tabletToken(gm);
    const a = new TestClient(lan, 'a');
    await a.join();
    expect((await a.post('/api/v1/join/redeem', { body: { token: old.token } })).status).toBe(400);

    test.clock.advance(5 * 60_000 + 1000);
    expect((await a.post('/api/v1/join/redeem', { body: { token: fresh.token } })).status).toBe(
      400,
    );
  });

  it('only the GM can ask for one, and the generic code needs no secret', async () => {
    const test = await boot();
    const lan = await test.startSession();
    const phone = new TestClient(lan, 'phone');
    await phone.join();
    expect((await phone.post('/api/v1/join-qr/tablet')).status).toBe(403);
    expect((await phone.get('/api/v1/join-qr/gm')).status).toBe(403);

    const generic = qrResponseSchema.parse((await phone.get('/api/v1/join-qr/generic')).json).data;
    expect(generic.url).toBe(`${lan}/join`);
    expect(generic.qr.size).toBeGreaterThan(20);
    expect(generic.qr.path).toMatch(/^M\d+ \d+h\d+v1h-\d+z/);
  });

  it('asks the GM to start the session first when only a loopback address would be available', async () => {
    const test = await boot();
    const gm = await gmClient(test);
    const reply = await gm.post('/api/v1/join-qr/tablet', { view: 'gm' });
    expect(reply.status).toBe(422);
    expect(errorOf(reply).details).toEqual([{ code: 'SESSION_NOT_STARTED' }]);
  });
});

describe('the TV window on the GM computer (ADR-033)', () => {
  const asGmComputer = (test: TestServer, label: string) =>
    new TestClient(test.server.url, label, true);
  const codeOf = (reply: { json: unknown }) =>
    (reply.json as { data: { code: string; expiresAt: string } }).data;

  async function openWindow(test: TestServer, label = 'TV on this computer') {
    const consolePage = asGmComputer(test, 'console');
    const { code } = codeOf(await consolePage.post('/api/v1/join/local-code', { view: 'gm' }));
    const tv = asGmComputer(test, 'tv window');
    await tv.join('Mozilla/5.0 (Macintosh) AppleWebKit Electron/33');
    const redeemed = await tv.post('/api/v1/join/local', { body: { code, label } });
    return { consolePage, tv, code, redeemed };
  }

  it("turns the window that redeems the console's code into an assigned TV, once, with its label", async () => {
    const test = await boot();
    const { consolePage, tv, code, redeemed } = await openWindow(test);
    expect(redeemed.status).toBe(200);
    expect(self(redeemed)).toMatchObject({
      status: 'ASSIGNED',
      deviceClass: 'DISPLAY',
      view: 'display',
    });

    const devices = gmDevicesResponseSchema.parse(
      (await consolePage.get('/api/v1/devices')).json,
    ).data;
    expect(devices).toHaveLength(1);
    expect(devices[0]).toMatchObject({
      deviceClass: 'DISPLAY',
      status: 'ASSIGNED',
      label: 'TV on this computer',
    });

    const other = asGmComputer(test, 'other window');
    await other.join();
    const reused = await other.post('/api/v1/join/local', { body: { code } });
    expect(reused.status).toBe(400);
    expect(errorOf(reused).code).toBe('JOIN_TOKEN_INVALID');
    expect(self(await tv.get('/api/v1/devices/me')).deviceClass).toBe('DISPLAY');
  });

  it('refuses a LAN request and a non-GM request for the code', async () => {
    const test = await boot();
    const lan = await test.startSession();
    const phone = new TestClient(lan, 'phone');
    await phone.join();
    expect((await phone.post('/api/v1/join/local-code', { view: 'gm' })).status).toBe(403);

    // A console opened over the LAN with the GM key is the GM, but not on the GM's own computer.
    const remoteGm = await gmClient(test);
    const refused = await remoteGm.post('/api/v1/join/local-code', { view: 'gm' });
    expect(refused.status).toBe(403);
    expect(errorOf(refused).code).toBe('FORBIDDEN');

    // The GM's own computer may ask.
    expect(
      (await asGmComputer(test, 'console').post('/api/v1/join/local-code', { view: 'gm' })).status,
    ).toBe(200);
  });

  it('refuses to redeem the code from the LAN, and does not burn it', async () => {
    const test = await boot();
    const lan = await test.startSession();
    const consolePage = asGmComputer(test, 'console');
    const { code } = codeOf(await consolePage.post('/api/v1/join/local-code', { view: 'gm' }));

    const phone = new TestClient(lan, 'phone');
    await phone.join();
    const stolen = await phone.post('/api/v1/join/local', { body: { code } });
    expect(stolen.status).toBe(403);
    expect(self(await phone.get('/api/v1/devices/me')).status).toBe('WAITING');

    const tv = asGmComputer(test, 'tv window');
    await tv.join();
    expect((await tv.post('/api/v1/join/local', { body: { code } })).status).toBe(200);
  });

  it('a wrong code does nothing, the code expires after a minute, and a new one replaces the old', async () => {
    const test = await boot();
    const consolePage = asGmComputer(test, 'console');
    const tv = asGmComputer(test, 'tv window');
    expect((await tv.post('/api/v1/join/local', { body: { code: 'x' } })).status).toBe(401);
    await tv.join();
    expect(errorOf(await tv.post('/api/v1/join/local', { body: { code: 'wrong' } })).code).toBe(
      'JOIN_TOKEN_INVALID',
    );

    const old = codeOf(await consolePage.post('/api/v1/join/local-code', { view: 'gm' }));
    const fresh = codeOf(await consolePage.post('/api/v1/join/local-code', { view: 'gm' }));
    expect((await tv.post('/api/v1/join/local', { body: { code: old.code } })).status).toBe(400);
    test.clock.advance(60_000 + 1000);
    expect((await tv.post('/api/v1/join/local', { body: { code: fresh.code } })).status).toBe(400);
    expect(self(await tv.get('/api/v1/devices/me')).status).toBe('WAITING');
  });

  it('the tablet code does not open a TV window, and the local code does not make a tablet', async () => {
    const test = await boot();
    await test.startSession();
    const gm = asGmComputer(test, 'console');
    const tablet = qrResponseSchema.parse(
      (await gm.post('/api/v1/join-qr/tablet', { view: 'gm' })).json,
    ).data;
    const tabletToken = new URL(tablet.url).searchParams.get('t')!;
    const { code } = codeOf(await gm.post('/api/v1/join/local-code', { view: 'gm' }));

    const tv = asGmComputer(test, 'tv window');
    await tv.join();
    expect((await tv.post('/api/v1/join/local', { body: { code: tabletToken } })).status).toBe(400);
    expect((await tv.post('/api/v1/join/redeem', { body: { token: code } })).status).toBe(400);
  });

  it('a plain /join from the GM computer still waits in the list', async () => {
    const test = await boot();
    const browserTab = asGmComputer(test, 'safari tab');
    const reply = await browserTab.post('/api/v1/join');
    expect(self(reply)).toMatchObject({ status: 'WAITING', deviceClass: null, view: 'join' });
  });

  it('is an ordinary display device: Disconnect works, and it is unknown again', async () => {
    const test = await boot();
    const { consolePage, tv } = await openWindow(test);
    const [device] = gmDevicesResponseSchema.parse(
      (await consolePage.get('/api/v1/devices')).json,
    ).data;
    expect(
      (await consolePage.post(`/api/v1/devices/${device!.id}/revoke`, { view: 'gm' })).status,
    ).toBe(200);
    expect((await tv.get('/api/v1/devices/me')).status).toBe(401);
  });

  it('SECRET SEARCH: the window receives no join token, no GM key, no code, no other device cookie', async () => {
    const test = await boot();
    await test.startSession();
    const gm = asGmComputer(test, 'console');
    const tablet = qrResponseSchema.parse(
      (await gm.post('/api/v1/join-qr/tablet', { view: 'gm' })).json,
    ).data;
    const tabletToken = new URL(tablet.url).searchParams.get('t')!;
    const phone = new TestClient(test.server.url, 'phone');
    await phone.join();
    const { tv, code } = await openWindow(test);

    const listening = await openSocket(test.server.url, 'display', tv, {
      'x-test-gm-computer': '1',
    });
    await until(() => listening.snapshots.length > 0, 'the TV window snapshot');
    listening.socket.close();
    expect(listening.snapshots[0]!.view).toBe('display');
    expectNoSecret(TEST_GM_KEY, tv.received);
    expectNoSecret(tabletToken, tv.received);
    expectNoSecret(code, [...tv.received.filter((entry) => !entry.label.includes('/join/local'))]);
    expectNoSecret(phone.cookies.get('pr_device')!, tv.received);
    expectNoSecret(TEST_CAMPAIGN_NAME, tv.received);
  });
});

describe('getting into the GM console with the key', () => {
  it('exchanges the right key for a session cookie, and refuses a wrong one', async () => {
    const test = await boot();
    const other = new TestClient(test.server.url, 'other');
    const wrong = await other.post('/api/v1/gm/session', { body: { key: 'nope' }, view: 'gm' });
    expect(wrong.status).toBe(401);
    expect(errorOf(wrong).details).toEqual([{ code: 'gm-key' }]);
    expect(other.cookies.has('pr_gm')).toBe(false);
    expect((await other.get('/api/v1/devices')).status).toBe(403);

    const right = await other.gmSession();
    expect(right.status).toBe(204);
    expect(right.headers.getSetCookie()[0]).toMatch(/^pr_gm=.*HttpOnly/);
    expect((await other.get('/api/v1/devices')).status).toBe(200);
  });

  it('the /gm?key= link signs in and redirects WITHOUT the key; the key never reaches a log', async () => {
    const test = await boot();
    const browser = new TestClient(test.server.url, 'browser');
    const reply = await browser.get(`/gm?key=${TEST_GM_KEY}`);
    expect(reply.status).toBe(302);
    expect(reply.headers.get('location')).toBe('/gm/');
    expect(reply.headers.get('location')).not.toContain(TEST_GM_KEY);
    expect(browser.cookies.has('pr_gm')).toBe(true);
    expect((await browser.get('/gm/')).status).toBe(200);

    const stranger = new TestClient(test.server.url, 'stranger');
    expect((await stranger.get('/gm?key=wrong')).status).toBe(401);
    expect((await stranger.get('/gm')).status).toBe(403);

    expectNoSecret(TEST_GM_KEY, [{ label: 'server log', payload: test.logs.text() }]);
  });

  it('the localhost rule: from the GM computer no key is needed, whatever the headers say', async () => {
    const test = await boot({ isGmAddress: undefined });
    const local = new TestClient(test.server.url, 'local');
    expect((await local.get('/api/v1/devices')).status).toBe(200);
    expect(
      (await local.get('/api/v1/devices', { headers: { 'x-forwarded-for': '8.8.8.8' } })).status,
    ).toBe(200);
  });
});

describe('abuse limits', () => {
  it('rate-limits joining, per address, and recovers with time', async () => {
    const test = await boot({ limits: { joinPerMinute: 3, secretsPerMinute: 1000 } });
    const client = new TestClient(test.server.url, 'c');
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) statuses.push((await client.post('/api/v1/join')).status);
    expect(statuses).toEqual([201, 200, 200, 429]);
    test.clock.advance(61_000);
    expect((await client.post('/api/v1/join')).status).toBe(200);
  });

  it('rate-limits guessing the GM key and the tablet token', async () => {
    // No campaign: opening one would spend a GM key exchange of this budget.
    const test = await boot({
      limits: { joinPerMinute: 1000, secretsPerMinute: 3 },
      campaign: 'none',
    });
    const guesser = new TestClient(test.server.url, 'guesser');
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++)
      statuses.push(
        (await guesser.post('/api/v1/gm/session', { body: { key: `guess-${i}` }, view: 'gm' }))
          .status,
      );
    expect(statuses).toEqual([401, 401, 401, 429]);
  });

  it('caps the waiting list, and frees a place when the GM assigns a device', async () => {
    const test = await boot();
    const gm = await gmClient(test);
    for (let i = 0; i < 20; i++) await new TestClient(test.server.url, `d${i}`).join();
    const overflow = new TestClient(test.server.url, 'overflow');
    const full = await overflow.post('/api/v1/join');
    expect(full.status).toBe(429);
    expect(errorOf(full).code).toBe('WAITING_LIST_FULL');

    const first = gmDevicesResponseSchema.parse((await gm.get('/api/v1/devices')).json).data[0]!;
    await gm.post(`/api/v1/devices/${first.id}/assign`, {
      body: { deviceClass: 'DISPLAY' },
      view: 'gm',
    });
    expect((await overflow.post('/api/v1/join')).status).toBe(201);
  });
});

describe('request guards', () => {
  it('refuses a state-changing request without the X-View header, or from another origin', async () => {
    const test = await boot();
    const client = new TestClient(test.server.url, 'c');
    const noView = await client.request('POST', '/api/v1/join');
    expect(noView.status).toBe(400);
    expect(errorOf(noView).details).toEqual([{ field: 'x-view', code: 'REQUIRED' }]);
    expect((await client.request('POST', '/api/v1/join', { view: 'admin' })).status).toBe(400);

    const crossSite = await client.post('/api/v1/join', {
      headers: { origin: 'http://evil.example' },
    });
    expect(crossSite.status).toBe(403);
    const sameOrigin = await client.post('/api/v1/join', { headers: { origin: test.server.url } });
    expect(sameOrigin.status).toBe(201);
  });
});

describe('secret search: nothing a non-GM receives holds a join secret', () => {
  it('the GM key, the tablet token and other devices cookies never reach phones, TVs or waiting devices', async () => {
    const test = await boot();
    const lan = await test.startSession();
    const gm = await gmClient(test);
    const { url } = qrResponseSchema.parse(
      (await gm.post('/api/v1/join-qr/tablet', { view: 'gm' })).json,
    ).data;
    const tabletToken = new URL(url).searchParams.get('t')!;

    const clients = ['phone', 'tv', 'waiting'].map((label) => new TestClient(lan, label));
    for (const client of clients) await client.join();
    const list = gmDevicesResponseSchema.parse((await gm.get('/api/v1/devices')).json).data;
    await gm.post(`/api/v1/devices/${list[0]!.id}/assign`, {
      body: { deviceClass: 'DISPLAY' },
      view: 'gm',
    });

    for (const client of clients) {
      await client.get('/api/v1/devices/me');
      await client.get('/api/v1/devices');
      await client.get('/api/v1/join-qr/generic');
      await client.get('/api/v1/join-qr/gm');
      await client.get('/gm?key=wrong');
      await client.get('/gm/');
      await client.get('/api/v1/system/info');
      await client.get('/api/v1/system/network');
    }

    // Nothing any of them received contains the GM key or the tablet token...
    for (const client of clients) {
      expectNoSecret(TEST_GM_KEY, client.received);
      expectNoSecret(tabletToken, client.received);
    }
    // ...nor another device's cookie. (A device does see its own, in its own Set-Cookie.)
    for (const client of clients) {
      for (const other of clients) {
        if (other === client) continue;
        expectNoSecret(other.cookies.get('pr_device')!, client.received);
      }
    }
  });
});

describe('device labels', () => {
  const list = async (gm: TestClient) =>
    gmDevicesResponseSchema.parse((await gm.get('/api/v1/devices')).json).data;

  async function oneDevice(test: TestServer) {
    const phone = new TestClient(test.server.url, 'phone');
    const shortId = await phone.join();
    const gm = await gmClient(test);
    const id = (await list(gm)).find((d) => d.shortId === shortId)!.id;
    return { phone, gm, id };
  }

  it('lets the GM set, change and clear a label, on a waiting device and an assigned one', async () => {
    const test = await boot();
    const { gm, id } = await oneDevice(test);
    expect((await list(gm))[0]).toMatchObject({ label: null });

    const set = await gm.patch(`/api/v1/devices/${id}`, { body: { label: 'Living room TV' } });
    expect(set.status).toBe(200);
    expect((set.json as { data: { label: string } }).data.label).toBe('Living room TV');
    expect((await list(gm))[0]!.label).toBe('Living room TV');

    await gm.post(`/api/v1/devices/${id}/assign`, { body: { deviceClass: 'DISPLAY' }, view: 'gm' });
    expect((await list(gm))[0]!.label).toBe('Living room TV'); // assigning keeps it

    await gm.patch(`/api/v1/devices/${id}`, { body: { label: 'Kitchen TV' } });
    expect((await list(gm))[0]!.label).toBe('Kitchen TV');
    expect((await gm.patch(`/api/v1/devices/${id}`, { body: { label: null } })).status).toBe(200);
    expect((await list(gm))[0]!.label).toBeNull();
  });

  it('allows the same label on two devices', async () => {
    const test = await boot();
    const { gm, id } = await oneDevice(test);
    const other = new TestClient(test.server.url, 'other');
    const otherShort = await other.join();
    const otherId = (await list(gm)).find((d) => d.shortId === otherShort)!.id;
    await gm.patch(`/api/v1/devices/${id}`, { body: { label: 'TV' } });
    expect((await gm.patch(`/api/v1/devices/${otherId}`, { body: { label: 'TV' } })).status).toBe(
      200,
    );
  });

  it('refuses an invalid label with VALIDATION_ERROR and changes nothing', async () => {
    const test = await boot();
    const { gm, id } = await oneDevice(test);
    await gm.patch(`/api/v1/devices/${id}`, { body: { label: 'Keep me' } });
    for (const label of ['', 'x'.repeat(41), 12, undefined]) {
      const reply = await gm.patch(`/api/v1/devices/${id}`, { body: { label } });
      expect(reply.status).toBe(400);
      expect(errorOf(reply).code).toBe('VALIDATION_ERROR');
    }
    expect((await list(gm))[0]!.label).toBe('Keep me');
    expect(
      (await gm.patch(`/api/v1/devices/${id}`, { body: { label: 'x'.repeat(40) } })).status,
    ).toBe(200);
  });

  it('answers 404 for an unknown device', async () => {
    const test = await boot();
    const gm = await gmClient(test);
    expect((await gm.patch('/api/v1/devices/nope', { body: { label: 'A' } })).status).toBe(404);
  });

  it('is GM only: a waiting device, a phone, a tablet and a TV are each refused', async () => {
    const test = await boot();
    const lan = await test.startSession();
    const gm = await gmClient(test);
    const target = (await oneDevice(test)).id;

    const clients: Record<string, TestClient> = {};
    for (const [name, deviceClass] of [
      ['waiting', null],
      ['phone', 'PLAYER'],
      ['tablet', 'INTERACTIVE'],
      ['tv', 'DISPLAY'],
    ] as const) {
      const client = new TestClient(lan, name);
      const short = await client.join();
      if (deviceClass) {
        const id = (await list(gm)).find((d) => d.shortId === short)!.id;
        await gm.post(`/api/v1/devices/${id}/assign`, { body: { deviceClass }, view: 'gm' });
      }
      clients[name] = client;
    }
    for (const [name, client] of Object.entries(clients)) {
      const reply = await client.patch(`/api/v1/devices/${target}`, { body: { label: 'Mine' } });
      expect(reply.status, name).toBe(403);
    }
    expect((await list(gm)).find((d) => d.id === target)!.label).toBeNull();
  });

  it('secret search: a label never reaches a phone, a tablet, a TV or a waiting device', async () => {
    const test = await boot();
    const lan = await test.startSession();
    const gm = await gmClient(test);
    const marker = (name: string) => `Marker-label-${name}-4d1e`;
    const sockets: Listening[] = [];
    const everyone: Array<{ client: TestClient; name: string; id: string }> = [];
    for (const [name, deviceClass, view] of [
      ['waiting', null, 'join'],
      ['phone', 'PLAYER', 'player'],
      ['tablet', 'INTERACTIVE', 'interactive'],
      ['tv', 'DISPLAY', 'display'],
    ] as const) {
      const client = new TestClient(lan, name);
      const short = await client.join();
      const id = (await list(gm)).find((d) => d.shortId === short)!.id;
      if (deviceClass)
        await gm.post(`/api/v1/devices/${id}/assign`, { body: { deviceClass }, view: 'gm' });
      sockets.push(await openSocket(lan, view, client));
      everyone.push({ client, name, id });
    }
    await until(() => sockets.every((s) => s.snapshots.length > 0), 'every first snapshot');
    const gmSocket = await openSocket(lan, 'gm', gm);

    // Labelled while every device is connected: a leak would show up as a new snapshot or a reply.
    for (const who of everyone)
      await gm.patch(`/api/v1/devices/${who.id}`, { body: { label: marker(who.name) } });
    await until(
      () =>
        everyone.every((who) =>
          JSON.stringify(gmSocket.snapshots.at(-1)?.modules.devices).includes(marker(who.name)),
        ),
      'the GM to see every label',
    );
    await sleep(200);
    for (const who of everyone) {
      await who.client.get('/api/v1/devices/me');
      await who.client.get('/api/v1/devices');
    }

    for (const who of everyone)
      for (const other of everyone) expectNoSecret(marker(other.name), who.client.received);
    expectNoSecret(
      'Marker-label',
      everyone.flatMap((who) => who.client.received),
    );
    expect(JSON.stringify(gm.received)).toContain(marker('tv')); // the GM does get them
    for (const socket of [...sockets, gmSocket]) socket.socket.close();
  });

  it('is dropped when the device is disconnected', async () => {
    const test = await boot();
    const { gm, id } = await oneDevice(test);
    await gm.patch(`/api/v1/devices/${id}`, { body: { label: 'Gone soon' } });
    const revoked = await gm.post(`/api/v1/devices/${id}/revoke`, { view: 'gm' });
    expect((revoked.json as { data: { label: unknown } }).data.label).toBeNull();
  });
});

describe('the GM session expires (threat L14)', () => {
  const HOUR = 60 * 60 * 1000;

  it('works before its expiry, is extended by use, and is refused once left unused', async () => {
    const test = await boot();
    const gm = await gmClient(test);
    for (let i = 0; i < 3; i++) {
      test.clock.advance(11 * HOUR);
      const made = await gm.post('/api/v1/dungeons', { body: { name: `D${i}` }, view: 'gm' });
      expect(made.status).toBe(201);
    }
    // A page fetches by itself (pictures, lists): reading does not extend.
    test.clock.advance(11 * HOUR);
    expect((await gm.get('/api/v1/devices')).status).toBe(200);
    test.clock.advance(HOUR);
    expect((await gm.get('/api/v1/devices')).status).toBe(403);
    expect((await gm.get('/gm/')).status).toBe(403);
  });

  it('closes an open console socket instead of sending it anything more, and pushes do not extend it', async () => {
    const test = await boot();
    const gm = await gmClient(test);
    const page = await openSocket(test.server.url, 'gm', gm);
    await until(() => page.snapshots.length > 0, 'the first snapshot');
    test.clock.advance(11 * HOUR);
    await new TestClient(test.server.url, 'phone').join();
    await until(() => page.snapshots.length > 1, 'a push before the expiry');
    const seen = page.snapshots.length;
    test.clock.advance(HOUR);
    await new TestClient(test.server.url, 'tv').join();
    await until(() => page.socket.disconnected, 'the console to be cut off');
    expect(page.snapshots).toHaveLength(seen);
    await expect(openSocket(test.server.url, 'gm', gm)).rejects.toMatchObject({
      data: { reason: 'gm-key' },
    });
  });
});

describe('guessing a join token (threat J3)', () => {
  it('is rate-limited on the one route that redeems the tablet and character codes', async () => {
    const test = await boot({
      limits: { joinPerMinute: 1000, secretsPerMinute: 3 },
      campaign: 'none',
    });
    const guesser = new TestClient(test.server.url, 'guesser');
    await guesser.join();
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++)
      statuses.push(
        (await guesser.post('/api/v1/join/redeem', { body: { token: `guess-${i}` } })).status,
      );
    expect(statuses).toEqual([400, 400, 400, 429]);
  });
});
