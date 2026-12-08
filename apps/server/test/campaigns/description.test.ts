import { afterEach, describe, expect, it } from 'vitest';
import { renameSync } from 'node:fs';
import { errorEnvelopeSchema, gmDevicesResponseSchema } from '@innboard/contracts';
import { CAMPAIGN_DESCRIPTION_MAX } from '@innboard/domain';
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
 * A campaign's description (release 0.8, ticket 04): written from the open campaign's header, shown under its name in
 * the library, kept in its folder, copied to the library entry, and never received by a device but the GM's.
 * Driven from outside: HTTP calls, the GM's snapshot, and everything a table device received.
 */

const servers: TestServer[] = [];
const sockets: Listening[] = [];

afterEach(async () => {
  for (const listening of sockets.splice(0)) listening.socket.close();
  for (const server of servers.splice(0).reverse()) await server.close();
});

const errorOf = (reply: { json: unknown }) => errorEnvelopeSchema.parse(reply.json).error;
const idOf = (reply: { json: unknown }) => (reply.json as { data: { id: string } }).data.id;
const MARKER = 'Marker-campaign-description-7d2f';

interface Entry {
  id: string;
  path: string;
  description: string | null;
  availability: string;
}

async function boot() {
  const test = await bootTestServer({ campaign: 'none' });
  servers.push(test);
  const gm = await gmComputerClientFor(test.server.url);
  const library = async () => ((await gm.get('/api/v1/campaigns')).json as { data: Entry[] }).data;
  const describe = (id: string, description: unknown) =>
    gm.put(`/api/v1/campaigns/${id}/description`, { body: { description }, view: 'gm' });
  const id = idOf(await gm.post('/api/v1/campaigns', { body: { name: 'Saga' }, view: 'gm' }));
  await gm.post(`/api/v1/campaigns/${id}/open`, { view: 'gm' });
  return { test, gm, id, library, describe };
}

describe('a campaign description', () => {
  it('is set from the open campaign, shown in the library and the GM snapshot, and kept after a restart', async () => {
    const here = await boot();
    const listening = await openSocket(here.test.server.url, 'gm', here.gm);
    sockets.push(listening);
    expect((await here.library())[0]!.description).toBeNull();

    expect((await here.describe(here.id, `  ${MARKER}  `)).status).toBe(204);
    expect((await here.library())[0]!.description).toBe(MARKER);
    await until(
      () =>
        (listening.snapshots.at(-1)?.modules as { campaign?: { description?: string } }).campaign
          ?.description === MARKER,
      'the described snapshot',
    );

    const restarted = await here.test.restart();
    servers.push(restarted);
    const gm = await gmComputerClientFor(restarted.server.url);
    const entries = ((await gm.get('/api/v1/campaigns')).json as { data: Entry[] }).data;
    expect(entries[0]).toMatchObject({ id: here.id, description: MARKER });
  });

  it('is cleared by null or by blank text', async () => {
    const here = await boot();
    for (const cleared of [null, '', '   ']) {
      await here.describe(here.id, 'Something');
      expect((await here.describe(here.id, cleared)).status, String(cleared)).toBe(204);
      expect((await here.library())[0]!.description).toBeNull();
    }
  });

  it('refuses a description that is too long, not text, for a campaign not open or unknown, and changes nothing', async () => {
    const here = await boot();
    const other = idOf(
      await here.gm.post('/api/v1/campaigns', { body: { name: 'Other' }, view: 'gm' }),
    );
    await here.describe(here.id, 'Kept');
    const before = await here.library();

    for (const bad of ['x'.repeat(CAMPAIGN_DESCRIPTION_MAX + 1), 42, undefined]) {
      const reply = await here.describe(here.id, bad);
      expect([reply.status, errorOf(reply).code], String(bad)).toEqual([400, 'VALIDATION_ERROR']);
    }
    const notOpen = await here.describe(other, 'Nope');
    expect([notOpen.status, errorOf(notOpen).code]).toEqual([409, 'CAMPAIGN_NOT_OPEN']);
    const unknown = await here.describe('00000000-0000-4000-8000-000000000000', 'Nope');
    expect([unknown.status, errorOf(unknown).code]).toEqual([404, 'CAMPAIGN_NOT_FOUND']);
    expect(await here.library()).toEqual(before);

    // The cap itself is allowed.
    const full = 'x'.repeat(CAMPAIGN_DESCRIPTION_MAX);
    expect((await here.describe(here.id, full)).status).toBe(204);
  });

  it('is still shown when the folder is missing: the library keeps the last description it read', async () => {
    const here = await boot();
    await here.describe(here.id, MARKER);
    await here.gm.post('/api/v1/campaigns/close', { view: 'gm' });
    const entry = (await here.library())[0]!;
    renameSync(entry.path, `${entry.path} (unplugged)`);
    expect((await here.library())[0]).toMatchObject({
      availability: 'MISSING',
      description: MARKER,
    });
  });

  it('is received by no device but the GM', async () => {
    const here = await boot();
    await here.describe(here.id, MARKER);
    const lan = await here.test.startSession();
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
          .parse((await here.gm.get('/api/v1/devices')).json)
          .data.find((device) => device.shortId === shortId)!.id;
        await here.gm.post(`/api/v1/devices/${deviceId}/assign`, {
          body: { deviceClass },
          view: 'gm',
        });
      }
      sockets.push(await openSocket(lan, view, client));
      await client.get('/api/v1/campaigns', { exact: true });
      await client.get(`/api/v1/campaigns/${here.id}`, { exact: true });
      received.push(client);
    }
    for (const client of received) expectNoSecret(MARKER, client.received);
  });
});
