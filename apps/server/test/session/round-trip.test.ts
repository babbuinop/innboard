import { afterEach, describe, expect, it } from 'vitest';
import { expectNoSecret } from '@innboard/test-utils';
import {
  bootTestServer,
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

type GmDevices = {
  devices: Array<{ shortId: string; online: boolean; roundTripMs: number | null }>;
};
const gmView = (l: Listening) => l.snapshots.at(-1)?.modules.devices as GmDevices | undefined;

describe('the round trip per device (ticket 0.8/02)', () => {
  it('reaches the GM for a connected device, never for a disconnected one, and no other device @check-23', async () => {
    // A short heartbeat, so a round trip is measured in a fraction of a second instead of after 15 s.
    const test = await bootTestServer({ heartbeatMs: 100 });
    servers.push(test);
    const lan = await test.startSession();
    const gm = new TestClient(test.server.url, 'gm');
    await gm.gmSession();
    const tv = new TestClient(lan, 'tv');
    const tvId = await tv.join();
    const phone = new TestClient(lan, 'phone');
    await phone.join();
    const list = (await gm.get('/api/v1/devices')).json as {
      data: Array<{ id: string; shortId: string }>;
    };
    const id = list.data.find((d) => d.shortId === tvId)!.id;
    await gm.post(`/api/v1/devices/${id}/assign`, { body: { deviceClass: 'DISPLAY' }, view: 'gm' });

    const gmSocket = await openSocket(test.server.url, 'gm', gm);
    const tvSocket = await openSocket(lan, 'display', tv);
    const phoneSocket = await openSocket(lan, 'join', phone);
    sockets.push(gmSocket, tvSocket, phoneSocket);

    const tvRow = () => gmView(gmSocket)?.devices.find((d) => d.shortId === tvId);
    await until(() => typeof tvRow()?.roundTripMs === 'number', 'a round trip for the TV');
    expect(tvRow()!.roundTripMs).toBeGreaterThanOrEqual(0);

    // Nobody but the GM ever receives one.
    expectNoSecret('roundTripMs', [
      { label: 'tv', payload: tvSocket.snapshots },
      { label: 'waiting phone', payload: phoneSocket.snapshots },
    ]);

    // A disconnected device shows no time, not a stale one.
    tvSocket.socket.close();
    await until(() => tvRow()?.online === false, 'the TV to be offline');
    expect(tvRow()!.roundTripMs).toBeNull();
  });
});
