import { afterEach, describe, expect, it } from 'vitest';
import { errorEnvelopeSchema } from '@innboard/contracts';
import {
  bootTestServer,
  gmComputerClientFor,
  type TestServer,
} from '../../src/harness/test-server.js';

/*
 * Sessions (release 0.9, ticket 05): the records 0.8 writes become browsable. Driven from outside, through the GM's
 * routes: N is computed from the start time, a title replaces and then gives back the default, and the evening that
 * is running cannot be deleted.
 */

const servers: TestServer[] = [];
afterEach(async () => {
  for (const server of servers.splice(0).reverse()) await server.close();
});

interface Listed {
  id: string;
  number: number;
  title: string | null;
  status: string;
}

async function boot() {
  const test = await bootTestServer();
  servers.push(test);
  const gm = await gmComputerClientFor(test.server.url);
  const evening = async () => {
    expect((await gm.post('/api/v1/session/start', { view: 'gm' })).status).toBe(200);
    test.clock.advance(60_000);
    expect((await gm.post('/api/v1/session/stop', { view: 'gm' })).status).toBe(200);
    test.clock.advance(3_600_000);
  };
  const list = async () => ((await gm.get('/api/v1/sessions')).json as { data: Listed[] }).data;
  return { test, gm, evening, list };
}

describe('sessions', () => {
  it('refuses to delete the active session and changes nothing', async () => {
    const { gm, list } = await boot();
    await gm.post('/api/v1/session/start', { view: 'gm' });
    const [only] = await list();
    expect(only!.status).toBe('ACTIVE');
    await gm.put(`/api/v1/sessions/${only!.id}`, { body: { notes: 'kept' } });

    const reply = await gm.delete(`/api/v1/sessions/${only!.id}`);
    expect(reply.status, 'deleting the running session').toBe(409);
    expect(errorEnvelopeSchema.parse(reply.json).error.code).toBe('SESSION_ACTIVE');
    expect(await list()).toHaveLength(1);
    const read = await gm.get(`/api/v1/sessions/${only!.id}`);
    expect((read.json as { data: { notes: string } }).data.notes).toBe('kept');
  });

  it('numbers by start time, renumbers after a delete, and gives the default back when the title is cleared', async () => {
    const { gm, evening, list } = await boot();
    await evening();
    await evening();
    await evening();
    // Newest first: numbers 3, 2, 1.
    let sessions = await list();
    expect(sessions.map((s) => s.number)).toEqual([3, 2, 1]);

    const [third, second, first] = sessions;
    expect(
      (await gm.put(`/api/v1/sessions/${first!.id}`, { body: { title: 'The vault' } })).status,
    ).toBe(204);
    expect((await list()).find((s) => s.id === first!.id)!.title).toBe('The vault');
    expect((await gm.put(`/api/v1/sessions/${first!.id}`, { body: { title: null } })).status).toBe(
      204,
    );
    expect((await list()).find((s) => s.id === first!.id)!.title).toBeNull();
    // A title of spaces is no title either.
    await gm.put(`/api/v1/sessions/${first!.id}`, { body: { title: 'Again' } });
    await gm.put(`/api/v1/sessions/${first!.id}`, { body: { title: '   ' } });
    expect((await list()).find((s) => s.id === first!.id)!.title).toBeNull();

    // Deleting the first renumbers the later ones.
    expect((await gm.delete(`/api/v1/sessions/${first!.id}`)).status).toBe(204);
    sessions = await list();
    expect(sessions.map((s) => [s.id, s.number])).toEqual([
      [third!.id, 2],
      [second!.id, 1],
    ]);
    expect((await gm.delete(`/api/v1/sessions/${first!.id}`)).status).toBe(404);
  });

  it('refuses notes over the cap and keeps what was there', async () => {
    const { gm, evening, list } = await boot();
    await evening();
    const [one] = await list();
    await gm.put(`/api/v1/sessions/${one!.id}`, { body: { notes: 'short' } });
    const reply = await gm.put(`/api/v1/sessions/${one!.id}`, {
      body: { notes: 'x'.repeat(50_001) },
    });
    expect(reply.status).toBe(400);
    const read = await gm.get(`/api/v1/sessions/${one!.id}`);
    expect((read.json as { data: { notes: string } }).data.notes).toBe('short');
  });
});
