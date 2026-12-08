import { afterEach, describe, expect, it } from 'vitest';
import { errorEnvelopeSchema, gmDevicesResponseSchema } from '@innboard/contracts';
import {
  bootTestServer,
  gmComputerClientFor,
  TestClient,
  type TestServer,
} from '../../src/harness/test-server.js';

const servers: TestServer[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

/** Every campaign-scoped route (API §6.5, ADR-030): method and path under `/api/v1/campaigns/:campaignId`. */
const SCOPED: Array<[method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string]> = [
  ['GET', '/maps'],
  ['POST', '/dungeons'],
  ['PATCH', '/dungeons/d-1'],
  ['DELETE', '/dungeons/d-1'],
  ['POST', '/maps?name=x&dungeonId=d-1'],
  ['PATCH', '/maps/m-1'],
  ['PUT', '/maps/m-1/image'],
  ['PUT', '/maps/m-1/player-asset'],
  ['DELETE', '/maps/m-1/player-asset'],
  ['DELETE', '/maps/m-1'],
  ['POST', '/maps/m-1/areas'],
  ['PATCH', '/map-areas/a-1'],
  ['DELETE', '/map-areas/a-1'],
  ['PUT', '/table/map'],
  ['GET', '/maps/m-1/image'],
  ['GET', '/token-definitions'],
  ['POST', '/token-definitions'],
  ['PATCH', '/token-definitions/t-1'],
  ['DELETE', '/token-definitions/t-1'],
  ['POST', '/maps/m-1/tokens'],
  ['PATCH', '/map-tokens/k-1'],
  ['DELETE', '/map-tokens/k-1'],
  ['GET', '/characters'],
  ['POST', '/characters'],
  ['PATCH', '/characters/c-1'],
  ['DELETE', '/characters/c-1'],
  ['POST', '/join-qr/character/c-1'],
  ['DELETE', '/devices/some-device/character'],
  ['GET', '/devices/me/characters'],
  ['POST', '/devices/me/character'],
  ['DELETE', '/devices/me/character'],
  ['GET', '/handouts'],
  ['POST', '/handouts'],
  ['POST', '/handouts/image?title=x'],
  ['PUT', '/handouts/h-1/image'],
  ['GET', '/handouts/h-1/image'],
  ['PATCH', '/handouts/h-1'],
  ['POST', '/handouts/h-1/publish'],
  ['POST', '/handouts/h-1/archive'],
  ['POST', '/handouts/h-1/unarchive'],
  ['PUT', '/handouts/h-1/grants/c-1'],
  ['DELETE', '/handouts/h-1/grants/c-1'],
  ['DELETE', '/handouts/h-1'],
  ['PUT', '/table/screens/interactive/handout'],
];

async function boot() {
  const test = await bootTestServer({ campaign: 'empty' });
  servers.push(test);
  const gm = await gmComputerClientFor(test.server.url);
  const library = (await gm.get('/api/v1/campaigns')).json as {
    data: Array<{ id: string; open: boolean }>;
  };
  const openId = library.data.find((entry) => entry.open)!.id;
  const created = await gm.post('/api/v1/campaigns', { body: { name: 'Closed one' }, view: 'gm' });
  const closedId = (created.json as { data: { id: string } }).data.id;
  // Campaigns are made in planning: the library is locked once the session runs.
  const lan = await test.startSession();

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
  const callers: Array<[string, TestClient, string]> = [
    ['the GM', gm, 'gm'],
    ['a phone', await device('phone', 'PLAYER'), 'player'],
    ['a tablet', await device('tablet', 'INTERACTIVE'), 'interactive'],
    ['a TV', await device('tv', 'DISPLAY'), 'display'],
    ['a waiting device', await device('waiting'), 'join'],
    ['a stranger', new TestClient(lan, 'stranger'), 'join'],
  ];
  return { gm, openId, closedId, callers };
}

describe('the gate of every campaign-scoped route', () => {
  it('answers CAMPAIGN_NOT_OPEN for a closed library campaign and CAMPAIGN_NOT_FOUND for an unknown id, to every caller, before its rights', async () => {
    const { closedId, callers } = await boot();
    for (const [who, client, view] of callers) {
      for (const [method, path] of SCOPED) {
        for (const [id, status, code] of [
          [closedId, 409, 'CAMPAIGN_NOT_OPEN'],
          ['no-such-campaign', 404, 'CAMPAIGN_NOT_FOUND'],
        ] as const) {
          const reply = await client.request(method, `/api/v1/campaigns/${id}${path}`, {
            view,
            exact: true,
          });
          const label = `${who}: ${method} ${path} on ${id}`;
          expect([reply.status, errorEnvelopeSchema.parse(reply.json).error.code], label).toEqual([
            status,
            code,
          ]);
          // It says nothing about the resource: the same words whatever the route or the caller.
          expect(reply.text, label).not.toMatch(/map|handout|character|token|dungeon|area/i);
        }
      }
    }
  }, 60_000);

  it('lets the open campaign through to the route, which then judges the device as before', async () => {
    const { openId, callers } = await boot();
    const [, gm] = callers[0]!;
    const [, phone] = callers[1]!;
    expect((await gm.get(`/api/v1/campaigns/${openId}/maps`, { exact: true })).status).toBe(200);
    expect((await phone.get(`/api/v1/campaigns/${openId}/maps`, { exact: true })).status).toBe(403);
  });

  it('is gone from the old unscoped paths: every one is a plain 404, even for the GM', async () => {
    const { gm } = await boot();
    for (const [method, path] of SCOPED) {
      const reply = await gm.request(method, `/api/v1${path}`, { view: 'gm', exact: true });
      expect(reply.status, `${method} /api/v1${path}`).toBe(404);
    }
  });
});
