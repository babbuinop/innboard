import { afterEach, describe, expect, it } from 'vitest';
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

/** A TV on the LAN listener; `acknowledge` is whatever the page would do with an acknowledgement request. */
async function tvOnTable(options: { latency?: boolean }) {
  const test = await bootTestServer(options);
  servers.push(test);
  const lan = await test.startSession();
  const gm = new TestClient(test.server.url, 'gm');
  await gm.gmSession();
  const tv = new TestClient(lan, 'tv');
  const shortId = await tv.join();
  const devices = (await gm.get('/api/v1/devices')).json as {
    data: Array<{ id: string; shortId: string }>;
  };
  const id = devices.data.find((d) => d.shortId === shortId)!.id;
  await gm.post(`/api/v1/devices/${id}/assign`, { body: { deviceClass: 'DISPLAY' }, view: 'gm' });
  const listening = await openSocket(lan, 'display', tv);
  sockets.push(listening);
  const asked: boolean[] = [];
  listening.socket.on(
    'state.snapshot',
    (_snapshot: unknown, acknowledge?: (r: unknown) => void) => {
      asked.push(typeof acknowledge === 'function');
      acknowledge?.({ renderMs: 12 });
    },
  );
  // The first snapshot may already be past: connect again, so the next one meets the handler.
  listening.socket.disconnect().connect();
  return { test, asked };
}

describe('the latency instrument (ticket 0.8/01)', () => {
  it('is off by default: no device is asked for anything, and nothing is logged', async () => {
    const { test, asked } = await tvOnTable({});
    await until(() => asked.length > 0, 'the first snapshot');
    expect(asked.every((didAsk) => !didAsk)).toBe(true);
    expect(test.logs.text()).not.toContain('"latency"');
  });

  it('when switched on, asks for an acknowledgement and logs the segments', async () => {
    const { test, asked } = await tvOnTable({ latency: true });
    await until(() => test.logs.text().includes('"latency"'), 'a latency line');
    expect(asked.some(Boolean)).toBe(true);
    expect(test.logs.text()).toMatch(/"renderMs":12/);
  });
});
