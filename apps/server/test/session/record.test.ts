import { afterEach, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { openDatabase } from '@innboard/database';
import { errorEnvelopeSchema, gmDevicesResponseSchema } from '@innboard/contracts';
import { expectNoSecret } from '@innboard/test-utils';
import {
  bootTestServer,
  gmComputerClientFor,
  openSocket,
  TestClient,
  until,
  type Listening,
  type TestServer,
} from '../../src/harness/test-server.js';

/*
 * The session record (release 0.8, ticket 06): Start session writes an ACTIVE record once the table has opened, End
 * session closes it, a crash leaves the last heartbeat as its end, and no device hears of it. Nothing shows records
 * yet (no route, no snapshot field), so the only way to see one is the campaign's own database file, read here from
 * outside the server, through a connection of its own.
 */

const servers: TestServer[] = [];
const sockets: Listening[] = [];
afterEach(async () => {
  for (const listening of sockets.splice(0)) listening.socket.close();
  for (const server of servers.splice(0).reverse()) await server.close();
});

interface Row {
  id: string;
  status: string;
  started_at: number;
  ended_at: number | null;
  last_alive_at: number;
}

function records(test: TestServer): Row[] {
  const database = openDatabase(join(test.campaignDir(), 'campaign.sqlite'));
  try {
    return database.sqlite
      .prepare(
        'select id, status, started_at, ended_at, last_alive_at from sessions order by rowid',
      )
      .all() as Row[];
  } finally {
    database.close();
  }
}

async function boot(options: Parameters<typeof bootTestServer>[0] = {}) {
  const test = await bootTestServer(options);
  servers.push(test);
  const gm = await gmComputerClientFor(test.server.url);
  return {
    test,
    gm,
    start: () => gm.post('/api/v1/session/start', { view: 'gm' }),
    stop: () => gm.post('/api/v1/session/stop', { view: 'gm' }),
  };
}

describe('the session record', () => {
  it('is written ACTIVE by Start session and closed by End session, once however often they are pressed', async () => {
    const { test, start, stop } = await boot();
    expect(records(test)).toEqual([]);

    const began = test.clock.now().getTime();
    expect((await start()).status).toBe(200);
    expect((await start()).status).toBe(200);
    expect(records(test)).toMatchObject([{ status: 'ACTIVE', started_at: began, ended_at: null }]);

    test.clock.advance(30 * 60_000);
    const ended = test.clock.now().getTime();
    expect((await stop()).status).toBe(200);
    test.clock.advance(60_000);
    expect((await stop()).status).toBe(200);
    expect(records(test)).toMatchObject([
      { status: 'COMPLETED', started_at: began, ended_at: ended },
    ]);

    expect((await start()).status).toBe(200);
    expect(records(test).map((row) => row.status)).toEqual(['COMPLETED', 'ACTIVE']);
  });

  it('is not written by a Start session that is refused', async () => {
    const { test, start } = await boot({ lanAddresses: () => [] });
    const reply = await start();
    expect(errorEnvelopeSchema.parse(reply.json).error.code).toBe('SERVICE_UNAVAILABLE');
    expect(records(test)).toEqual([]);
  });

  it('is closed with the last heartbeat as its end when the server died without End session', async () => {
    const { test, start } = await boot({ sessionHeartbeatMs: 20 });
    const began = test.clock.now().getTime();
    await start();
    for (let minute = 1; minute <= 3; minute++) {
      test.clock.advance(60_000);
      const at = test.clock.now().getTime();
      await until(
        () => records(test)[0]?.last_alive_at === at,
        `the heartbeat of minute ${minute}`,
      );
    }
    const lastAlive = test.clock.now().getTime();

    // A crash or a sleeping Mac runs nothing on the way out: no End session, so the record stays ACTIVE.
    test.server.session.stop = async () => undefined;
    await test.server.close();
    expect(records(test)).toMatchObject([{ status: 'ACTIVE', ended_at: null }]);

    // Long after the last sign of life: the end is that sign, not the moment the campaign opens again.
    test.clock.advance(3 * 3_600_000);
    const reopened = await bootTestServer({
      dir: test.dir,
      clock: test.clock,
      campaign: 'none',
      sessionHeartbeatMs: 20,
    });
    servers.length = 0;
    servers.push(reopened);
    expect(records(test)).toMatchObject([
      { status: 'COMPLETED', started_at: began, ended_at: lastAlive, last_alive_at: lastAlive },
    ]);

    // And a session can start again, with a record of its own.
    const gm = await gmComputerClientFor(reopened.server.url);
    expect((await gm.post('/api/v1/session/start', { view: 'gm' })).status).toBe(200);
    expect(records(test).map((row) => row.status)).toEqual(['COMPLETED', 'ACTIVE']);
  });

  it('is received by no device', async () => {
    const { test, gm } = await boot();
    const lan = await test.startSession();
    const id = records(test)[0]!.id;
    const received: TestClient[] = [];
    for (const [label, view, deviceClass] of [
      ['phone', 'player', 'PLAYER'],
      ['tablet', 'interactive', 'INTERACTIVE'],
      ['tv', 'display', 'DISPLAY'],
      ['waiting', 'join', null],
    ] as const) {
      const client = new TestClient(lan, label);
      const shortId = await client.join();
      if (deviceClass) {
        const deviceId = gmDevicesResponseSchema
          .parse((await gm.get('/api/v1/devices')).json)
          .data.find((device) => device.shortId === shortId)!.id;
        await gm.post(`/api/v1/devices/${deviceId}/assign`, { body: { deviceClass }, view: 'gm' });
      }
      sockets.push(await openSocket(lan, view, client));
      received.push(client);
    }
    for (const client of received) expectNoSecret(id, client.received);
  });
});
