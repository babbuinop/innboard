import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { connect } from 'node:net';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  errorEnvelopeSchema,
  healthResponseSchema,
  networkResponseSchema,
  sessionStateResponseSchema,
  systemInfoResponseSchema,
} from '@innboard/contracts';
import { expectNoSecret } from '@innboard/test-utils';
import { loadConfig } from '../src/config.js';
import { APPLICATION_VERSION } from '../src/version.js';
import {
  bootTestServer,
  TEST_GM_KEY,
  TestClient,
  type TestServer,
} from '../src/harness/test-server.js';

const open: TestServer[] = [];
afterEach(async () => {
  while (open.length > 0) await open.pop()!.close();
});
async function boot(options: Parameters<typeof bootTestServer>[0] = {}) {
  const test = await bootTestServer(options);
  open.push(test);
  return test;
}
async function gmOn(base: string): Promise<TestClient> {
  const gm = new TestClient(base, 'gm');
  await gm.gmSession();
  return gm;
}

/** A request with an arbitrary Host header, which `fetch` will not let a test choose. */
function raw(base: string, host: string | null, path = '/api/v1/health'): Promise<number> {
  const { port } = new URL(base);
  return new Promise((resolve, reject) => {
    const headers = host === null ? {} : { host };
    const req = httpRequest(
      { host: '127.0.0.1', port: Number(port), path, headers, setHost: host !== null },
      (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      },
    );
    req.on('error', reject);
    req.end();
  });
}

describe('system endpoints', () => {
  it('health answers anyone with the documented shape', async () => {
    const test = await boot();
    const reply = await new TestClient(test.server.url).get('/api/v1/health');
    expect(healthResponseSchema.parse(reply.json).data).toEqual({
      status: 'OK',
      version: APPLICATION_VERSION,
      apiVersion: 'v1',
      database: 'CONNECTED',
    });
  });

  it('system info is for the GM only, and reflects the session', async () => {
    const test = await boot();
    expect((await new TestClient(test.server.url).get('/api/v1/system/info')).status).toBe(403);

    const gm = await gmOn(test.server.url);
    expect(
      systemInfoResponseSchema.parse((await gm.get('/api/v1/system/info')).json).data,
    ).toMatchObject({
      serverStatus: 'RUNNING',
      lanEnabled: false,
      supportedLocales: ['en', 'it'],
    });
    await test.startSession();
    expect(
      systemInfoResponseSchema.parse((await gm.get('/api/v1/system/info')).json).data.lanEnabled,
    ).toBe(true);
  });
});

describe('Host rules, per listener (ADR-024)', () => {
  it('the loopback listener answers only to localhost and 127.0.0.1', async () => {
    const test = await boot();
    for (const host of [
      'localhost',
      'localhost:47820',
      '127.0.0.1',
      '127.0.0.1:9',
      'LOCALHOST:1',
    ]) {
      expect(await raw(test.server.url, host), host).toBe(200);
    }
    for (const host of [
      'evil.example',
      'evil.example:47820',
      '192.168.1.50:47820',
      'localhost.evil.example',
    ]) {
      expect(await raw(test.server.url, host), host).toBe(403);
    }
  });

  it('the LAN listener answers only to an IP literal, never to a name', async () => {
    const test = await boot();
    const lan = await test.startSession();
    const port = new URL(lan).port;
    for (const host of [`127.0.0.1:${port}`, '192.168.1.50:47821', '10.0.0.7']) {
      expect(await raw(lan, host), host).toBe(200);
    }
    for (const host of [
      'evil.example',
      `evil.example:${port}`,
      'localhost',
      `localhost:${port}`,
      '999.1.1.1',
      '192.168.1',
    ]) {
      expect(await raw(lan, host), host).toBe(403);
    }
  });

  it('refuses a request with no Host header at all, on both listeners', async () => {
    const test = await boot();
    const lan = await test.startSession();
    for (const base of [test.server.url, lan]) {
      const reply = await new Promise<string>((resolve, reject) => {
        const socket = connect(Number(new URL(base).port), '127.0.0.1', () =>
          socket.write('GET /api/v1/health HTTP/1.0\r\n\r\n'),
        );
        let data = '';
        socket.on('data', (chunk) => (data += String(chunk)));
        socket.on('end', () => resolve(data));
        socket.on('error', reject);
      });
      expect(reply.split('\r\n')[0], base).toContain('403');
    }
  });
});

describe('Start and End session', () => {
  it('only the GM can start or end a session, and a phone is refused', async () => {
    const test = await boot();
    const phone = new TestClient(test.server.url, 'phone');
    expect((await phone.post('/api/v1/session/start', { view: 'gm' })).status).toBe(403);
    expect((await phone.post('/api/v1/session/stop', { view: 'gm' })).status).toBe(403);
    expect((await phone.get('/api/v1/system/network')).status).toBe(403);
  });

  it('opens a LAN listener that answers, and closes it again; both are idempotent @check-3', async () => {
    const test = await boot();
    const gm = await gmOn(test.server.url);
    const before = networkResponseSchema.parse((await gm.get('/api/v1/system/network')).json).data;
    expect(before.lanEnabled).toBe(false);
    expect(before.addresses[0]).toMatchObject({ address: '127.0.0.1', protocol: 'http' });

    const started = sessionStateResponseSchema.parse(
      (await gm.post('/api/v1/session/start', { view: 'gm' })).json,
    ).data;
    expect(started.mode).toBe('SESSION');
    const lan = started.addresses[0]!.url;
    expect((await new TestClient(lan).get('/api/v1/health')).status).toBe(200);
    expect((await gm.post('/api/v1/session/start', { view: 'gm' })).status).toBe(200);
    expect(
      sessionStateResponseSchema.parse(
        (await gm.post('/api/v1/session/start', { view: 'gm' })).json,
      ).data.addresses,
    ).toHaveLength(1);

    const stopped = sessionStateResponseSchema.parse(
      (await gm.post('/api/v1/session/stop', { view: 'gm' })).json,
    ).data;
    expect(stopped).toEqual({ mode: 'PLANNING', addresses: [] });
    await expect(new TestClient(lan).get('/api/v1/health')).rejects.toThrow();
    expect((await gm.post('/api/v1/session/stop', { view: 'gm' })).status).toBe(200);
    expect((await new TestClient(test.server.url).get('/api/v1/health')).status).toBe(200); // planning stays up
  });

  it('can start again after it was ended, and the assignments are untouched', async () => {
    const test = await boot();
    const phone = new TestClient(test.server.url, 'phone');
    await phone.join();
    const gm = await gmOn(test.server.url);
    await test.startSession();
    await gm.post('/api/v1/session/stop', { view: 'gm' });
    const lan = await test.startSession();
    expect((await new TestClient(lan).get('/api/v1/health')).status).toBe(200);
    expect((await phone.get('/api/v1/devices/me')).status).toBe(200);
  });

  it('answers SERVICE_UNAVAILABLE and stays in planning when there is no LAN address', async () => {
    const test = await boot({ lanAddresses: () => [] });
    const gm = await gmOn(test.server.url);
    const reply = await gm.post('/api/v1/session/start', { view: 'gm' });
    expect(reply.status).toBe(503);
    expect(errorEnvelopeSchema.parse(reply.json).error.code).toBe('SERVICE_UNAVAILABLE');
    const info = systemInfoResponseSchema.parse((await gm.get('/api/v1/system/info')).json).data;
    expect(info.lanEnabled).toBe(false);
  });

  it('answers SERVICE_UNAVAILABLE when the session port is already taken', async () => {
    const first = await boot();
    const lan = await first.startSession();
    const second = await boot({ sessionPort: Number(new URL(lan).port) });
    const gm = await gmOn(second.server.url);
    const reply = await gm.post('/api/v1/session/start', { view: 'gm' });
    expect(reply.status).toBe(503);
  });
});

describe('URL layout (ADR-024)', () => {
  it('serves the table application to everyone, with the shell for its client-side routes', async () => {
    const test = await boot();
    const anyone = new TestClient(test.server.url, 'anyone');
    for (const path of ['/', '/join', '/interactive', '/display', '/player', '/some/deep/route']) {
      const reply = await anyone.get(path);
      expect(reply.status, path).toBe(200);
      expect(reply.text, path).toContain('<div id="root">');
    }
    expect((await anyone.get('/assets/app.js')).text).toBe('console.log("table")');
  });

  it('serves the GM console only to the GM, including its client-side routes', async () => {
    const test = await boot();
    const phone = new TestClient(test.server.url, 'phone');
    await phone.join();
    for (const path of ['/gm', '/gm/', '/gm/devices', '/gm/index.html']) {
      const reply = await phone.get(path);
      expect(reply.status, path).toBe(403);
      expect(reply.text, path).not.toContain('gm console');
    }

    const gm = await gmOn(test.server.url);
    for (const path of ['/gm/', '/gm/devices/42']) {
      const reply = await gm.get(path);
      expect(reply.status, path).toBe(200);
      expect(reply.text, path).toContain('gm console');
      expect(reply.headers.get('cache-control')).toBe('no-store');
    }
  });

  it('keeps unknown API and socket paths as JSON errors instead of the shell', async () => {
    const test = await boot();
    const reply = await new TestClient(test.server.url).get('/api/v1/missing');
    expect(reply.status).toBe(404);
    expect(errorEnvelopeSchema.parse(reply.json).error.code).toBe('NOT_FOUND');
  });

  it('does not let a path escape the static folders', async () => {
    const test = await boot();
    const gm = await gmOn(test.server.url);
    for (const path of [
      '/..%2f..%2fpackage.json',
      '/%2e%2e/%2e%2e/etc/passwd',
      '/assets/..%2f..%2f..%2fpackage.json',
      '/gm/..%2f..%2fpackage.json',
    ]) {
      const reply = await gm.get(path);
      expect(reply.text, path).not.toContain('"name"');
      expect(reply.text, path).not.toContain('root:');
    }
  });
});

describe('logging (ARCHITECTURE §23)', () => {
  it('redacts credentials, drops query strings and writes no hostname or key', async () => {
    const test = await boot();
    const client = new TestClient(test.server.url, 'c');
    await client.get(`/api/v1/health?t=SECRET-QUERY`, {
      headers: { authorization: 'Bearer SECRET-AUTH', cookie: 'pr_device=SECRET-COOKIE' },
    });
    await client.get(`/gm?key=${TEST_GM_KEY}`);

    const output = test.logs.text();
    expect(output).toContain('incoming request');
    for (const secret of [
      'SECRET-QUERY',
      'SECRET-AUTH',
      'SECRET-COOKIE',
      TEST_GM_KEY,
      hostname(),
    ]) {
      expectNoSecret(secret, [{ label: 'log output', payload: output }]);
    }
  });
});

describe('configuration', () => {
  it('has loopback-only, planning-mode defaults and a stable session port', () => {
    expect(loadConfig({}, '/nowhere')).toMatchObject({
      host: '127.0.0.1',
      port: 47820,
      sessionPort: 47821,
      logLevel: 'info',
      tableWebDir: null,
      gmAppDir: null,
    });
  });

  it('rejects an invalid port or log level at start', () => {
    expect(loadConfig({}, '/x').latency).toBe(false);
    expect(loadConfig({ INNBOARD_LATENCY: '1' }, '/x').latency).toBe(true);
    expect(() => loadConfig({ INNBOARD_PORT: 'abc' }, '/x')).toThrow(/INNBOARD_PORT/);
    expect(() => loadConfig({ INNBOARD_PORT: '70000' }, '/x')).toThrow(/INNBOARD_PORT/);
    expect(() => loadConfig({ INNBOARD_SESSION_PORT: '-1' }, '/x')).toThrow(
      /INNBOARD_SESSION_PORT/,
    );
    expect(() => loadConfig({ INNBOARD_LOG_LEVEL: 'loud' }, '/x')).toThrow(/INNBOARD_LOG_LEVEL/);
  });

  it('can never be told to bind the planning listener anywhere but loopback', () => {
    expect(loadConfig({ INNBOARD_HOST: '0.0.0.0' } as NodeJS.ProcessEnv, '/x').host).toBe(
      '127.0.0.1',
    );
  });
});

describe('server lifecycle (real SQLite, real sockets)', () => {
  it('starts, migrates, answers, and stops cleanly', async () => {
    const test = await boot();
    expect(test.server.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(existsSync(join(test.dir, 'data', 'innboard.sqlite'))).toBe(true);
    await test.server.close();
    await expect(fetch(`${test.server.url}/api/v1/health`)).rejects.toThrow();
  });

  it('ending the server also ends a running session', async () => {
    const test = await boot();
    const lan = await test.startSession();
    await test.server.close();
    await expect(fetch(`${lan}/api/v1/health`)).rejects.toThrow();
  });

  it('fails to start, and releases the database, when migrations are missing', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'innboard-bad-'));
    try {
      await expect(
        bootTestServer({ dir, migrationsFolder: join(dir, 'does-not-exist') }),
      ).rejects.toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps assignments across a restart, but forgets every GM session', async () => {
    const test = await boot();
    const phone = new TestClient(test.server.url, 'phone');
    const shortId = await phone.join();
    const gm = await gmOn(test.server.url);
    const list = (await gm.get('/api/v1/devices')).json as { data: Array<{ id: string }> };
    await gm.post(`/api/v1/devices/${list.data[0]!.id}/assign`, {
      body: { deviceClass: 'INTERACTIVE' },
      view: 'gm',
    });

    const again = await test.restart();
    open.push(again);
    const reconnected = new TestClient(again.server.url, 'phone');
    reconnected.cookies.set('pr_device', phone.cookies.get('pr_device')!);
    const status = (await reconnected.get('/api/v1/devices/me')).json as {
      data: { shortId: string; view: string };
    };
    expect(status.data).toMatchObject({ shortId, view: 'interactive' });

    const staleGm = new TestClient(again.server.url, 'old gm');
    staleGm.cookies.set('pr_gm', gm.cookies.get('pr_gm')!);
    expect((await staleGm.get('/api/v1/devices')).status).toBe(403);
  });
});

describe('limits from the environment', () => {
  it('reads the join and secret limits, and rejects nonsense', () => {
    expect(
      loadConfig({ INNBOARD_JOIN_PER_MINUTE: '50', INNBOARD_SECRETS_PER_MINUTE: '7' }, '/x').limits,
    ).toEqual({
      joinPerMinute: 50,
      secretsPerMinute: 7,
    });
    expect(loadConfig({}, '/x').limits).toEqual({
      joinPerMinute: undefined,
      secretsPerMinute: undefined,
    });
    for (const bad of ['0', '-1', 'many', '1.5']) {
      expect(() => loadConfig({ INNBOARD_JOIN_PER_MINUTE: bad }, '/x'), bad).toThrow(
        /INNBOARD_JOIN_PER_MINUTE/,
      );
    }
  });
});

describe('no framing (threat L5)', () => {
  it('every response forbids framing, type sniffing and referrers', async () => {
    const test = await boot();
    const gm = await gmOn(test.server.url);
    const stranger = new TestClient(test.server.url);
    for (const [what, reply] of [
      ['the console shell', await gm.get('/gm/')],
      ['the table shell', await stranger.get('/')],
      ['an API answer', await stranger.get('/api/v1/health')],
      ['a refusal', await stranger.get('/api/v1/system/info')],
    ] as const) {
      expect(reply.headers.get('content-security-policy'), what).toBe("frame-ancestors 'none'");
      expect(reply.headers.get('x-content-type-options'), what).toBe('nosniff');
      expect(reply.headers.get('referrer-policy'), what).toBe('no-referrer');
    }
  });
});
