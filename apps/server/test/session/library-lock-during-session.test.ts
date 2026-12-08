import { afterEach, describe, expect, it } from 'vitest';
import { errorEnvelopeSchema } from '@innboard/contracts';
import {
  bootTestServer,
  gmComputerClientFor,
  type TestServer,
} from '../../src/harness/test-server.js';

/*
 * The campaign is locked while a session runs (studio ticket 07, ADR-030, API §8): every library change is refused
 * with `409 SESSION_RUNNING` and changes nothing; reading the library, renaming the open campaign and every content
 * edit keep working. Driven from outside, over HTTP.
 */

const servers: TestServer[] = [];
afterEach(async () => {
  for (const server of servers.splice(0).reverse()) await server.close();
});

const errorOf = (reply: { json: unknown }) => errorEnvelopeSchema.parse(reply.json).error;

interface LibraryEntry {
  id: string;
  name: string;
  path: string;
  open: boolean;
}

/** A server with the test campaign open and a second campaign in the library, and the session not started yet. */
async function boot() {
  const test = await bootTestServer({ campaign: 'empty' });
  servers.push(test);
  const gm = await gmComputerClientFor(test.server.url);
  const library = async () => {
    const reply = await gm.get('/api/v1/campaigns');
    expect(reply.status).toBe(200);
    return (reply.json as { data: LibraryEntry[] }).data;
  };
  const other = await gm.post('/api/v1/campaigns', { body: { name: 'Other' }, view: 'gm' });
  expect(other.status).toBe(201);
  const otherId = (other.json as { data: { id: string } }).data.id;
  const current = (await library()).find((entry) => entry.open)!;
  return { test, gm, library, otherId, current };
}

describe('the campaign lock while a session runs', () => {
  it('refuses every library change with SESSION_RUNNING and changes nothing', async () => {
    const { test, gm, library, otherId, current } = await boot();
    await test.startSession();
    const before = await library();

    const attempts: Array<[string, () => ReturnType<typeof gm.post>]> = [
      ['create', () => gm.post('/api/v1/campaigns', { body: { name: 'Third' }, view: 'gm' })],
      [
        'add',
        () => gm.post('/api/v1/campaigns/add-folder', { body: { path: '/nowhere' }, view: 'gm' }),
      ],
      ['open another', () => gm.post(`/api/v1/campaigns/${otherId}/open`, { view: 'gm' })],
      ['open the open one', () => gm.post(`/api/v1/campaigns/${current.id}/open`, { view: 'gm' })],
      ['close', () => gm.post('/api/v1/campaigns/close', { view: 'gm' })],
      [
        'locate',
        () =>
          gm.post(`/api/v1/campaigns/${otherId}/locate`, {
            body: { path: '/nowhere' },
            view: 'gm',
          }),
      ],
      ['forget another', () => gm.post(`/api/v1/campaigns/${otherId}/forget`, { view: 'gm' })],
      [
        'forget the open one',
        () => gm.post(`/api/v1/campaigns/${current.id}/forget`, { view: 'gm' }),
      ],
    ];
    for (const [what, attempt] of attempts) {
      const reply = await attempt();
      expect(reply.status, what).toBe(409);
      expect(errorOf(reply).code, what).toBe('SESSION_RUNNING');
    }

    expect(await library()).toEqual(before);
  });

  it('still reads the library, renames the open campaign and edits its content', async () => {
    const { test, gm, library, current } = await boot();
    await test.startSession();

    const renamed = await gm.patch(`/api/v1/campaigns/${current.id}`, {
      body: { name: 'Renamed live' },
      view: 'gm',
    });
    expect(renamed.status).toBe(204);
    expect((await library()).find((entry) => entry.id === current.id)?.name).toBe('Renamed live');

    const dungeon = await gm.post('/api/v1/dungeons', {
      body: { name: 'Live dungeon' },
      view: 'gm',
    });
    expect(dungeon.status).toBe(201);
  });

  it('lifts the lock when the session ends', async () => {
    const { test, gm, library, otherId } = await boot();
    await test.startSession();
    expect((await gm.post(`/api/v1/campaigns/${otherId}/open`, { view: 'gm' })).status).toBe(409);

    expect((await gm.post('/api/v1/session/stop', { view: 'gm' })).status).toBe(200);
    expect((await gm.post(`/api/v1/campaigns/${otherId}/open`, { view: 'gm' })).status).toBe(204);
    expect((await library()).find((entry) => entry.id === otherId)?.open).toBe(true);
  });
});
