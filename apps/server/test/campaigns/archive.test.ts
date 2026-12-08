import { afterEach, describe, expect, it } from 'vitest';
import { renameSync } from 'node:fs';
import { errorEnvelopeSchema } from '@innboard/contracts';
import {
  bootTestServer,
  gmComputerClientFor,
  type TestServer,
} from '../../src/harness/test-server.js';

/*
 * Archive and unarchive (release 0.8, ticket 05): a finished campaign leaves the everyday list and comes back exactly
 * as it was. The flag lives on the library entry, so it works on an unavailable campaign; an archived entry can only
 * be unarchived (or removed). Driven from outside: HTTP calls and the library as the GM reads it.
 */

const servers: TestServer[] = [];
afterEach(async () => {
  for (const server of servers.splice(0).reverse()) await server.close();
});

const errorOf = (reply: { json: unknown }) => errorEnvelopeSchema.parse(reply.json).error;
const idOf = (reply: { json: unknown }) => (reply.json as { data: { id: string } }).data.id;
const NOBODY = '00000000-0000-4000-8000-000000000000';

interface Entry {
  id: string;
  name: string;
  path: string;
  open: boolean;
  archived: boolean;
  description: string | null;
  availability: string;
}

/** A server with two campaigns in the library: "Saga" (open) and "Other" (closed). */
async function boot() {
  const test = await bootTestServer({ campaign: 'none' });
  servers.push(test);
  const gm = await gmComputerClientFor(test.server.url);
  const library = async () => ((await gm.get('/api/v1/campaigns')).json as { data: Entry[] }).data;
  const post = (path: string, body?: unknown) =>
    gm.post(`/api/v1/campaigns${path}`, { body, view: 'gm' });
  const saga = idOf(await post('', { name: 'Saga' }));
  const other = idOf(await post('', { name: 'Other' }));
  await post(`/${saga}/open`);
  return { test, gm, library, post, saga, other };
}

describe('archiving a campaign', () => {
  it('moves it to the archive and unarchives it with the entry unchanged', async () => {
    const here = await boot();
    const before = await here.library();
    expect(before.every((entry) => entry.archived === false)).toBe(true);

    expect((await here.post(`/${here.other}/archive`)).status).toBe(204);
    const archived = await here.library();
    expect(archived.find((entry) => entry.id === here.other)?.archived).toBe(true);
    expect(archived.find((entry) => entry.id === here.saga)?.archived).toBe(false);

    expect((await here.post(`/${here.other}/unarchive`)).status).toBe(204);
    expect(await here.library()).toEqual(before);
  });

  it('is idempotent both ways', async () => {
    const here = await boot();
    for (const path of ['archive', 'archive', 'unarchive', 'unarchive']) {
      expect((await here.post(`/${here.other}/${path}`)).status, path).toBe(204);
    }
    expect((await here.library()).find((entry) => entry.id === here.other)?.archived).toBe(false);
  });

  it('refuses the open campaign until it is closed, and changes nothing', async () => {
    const here = await boot();
    const before = await here.library();
    const reply = await here.post(`/${here.saga}/archive`);
    expect([reply.status, errorOf(reply).code]).toEqual([409, 'CAMPAIGN_IS_OPEN']);
    expect(await here.library()).toEqual(before);

    await here.post('/close');
    expect((await here.post(`/${here.saga}/archive`)).status).toBe(204);
  });

  it('refuses an unknown campaign', async () => {
    const here = await boot();
    for (const path of ['archive', 'unarchive']) {
      const reply = await here.post(`/${NOBODY}/${path}`);
      expect([reply.status, errorOf(reply).code], path).toEqual([404, 'CAMPAIGN_NOT_FOUND']);
    }
  });

  it('refuses archive and unarchive during a session, and changes nothing', async () => {
    const here = await boot();
    await here.post(`/${here.other}/archive`);
    await here.test.startSession();
    const before = await here.library();
    for (const id of [here.other, here.saga]) {
      for (const path of ['archive', 'unarchive']) {
        const reply = await here.post(`/${id}/${path}`);
        expect([reply.status, errorOf(reply).code], path).toEqual([409, 'SESSION_RUNNING']);
      }
    }
    expect(await here.library()).toEqual(before);
  });

  it('leaves an archived entry unopenable, unrenamable and unlocatable, and changes nothing', async () => {
    const here = await boot();
    await here.post(`/${here.other}/archive`);
    const before = await here.library();

    const attempts: Array<[string, () => ReturnType<typeof here.post>]> = [
      ['open', () => here.post(`/${here.other}/open`)],
      ['locate', () => here.post(`/${here.other}/locate`, { path: before[0]!.path })],
      ['confirm pack', () => here.post(`/${here.other}/confirm-pack`)],
      [
        'rename',
        () =>
          here.gm.patch(`/api/v1/campaigns/${here.other}`, { body: { name: 'New' }, view: 'gm' }),
      ],
    ];
    for (const [what, attempt] of attempts) {
      const reply = await attempt();
      expect([reply.status, errorOf(reply).code], what).toEqual([409, 'CAMPAIGN_ARCHIVED']);
    }
    expect(await here.library()).toEqual(before);
    expect((await here.library()).find((entry) => entry.open)?.id).toBe(here.saga);
  });

  it('works on an unavailable campaign, and removing it still works', async () => {
    const here = await boot();
    await here.post('/close');
    const entry = (await here.library()).find((one) => one.id === here.saga)!;
    renameSync(entry.path, `${entry.path} (unplugged)`);

    expect((await here.post(`/${here.saga}/archive`)).status).toBe(204);
    expect((await here.library()).find((one) => one.id === here.saga)).toMatchObject({
      archived: true,
      availability: 'MISSING',
    });
    expect((await here.post(`/${here.saga}/forget`)).status).toBe(204);
    expect((await here.library()).some((one) => one.id === here.saga)).toBe(false);
  });

  it('survives a restart, and start-up lands on the library', async () => {
    const here = await boot();
    await here.post('/close');
    await here.post(`/${here.saga}/archive`);

    const restarted = await here.test.restart();
    servers.push(restarted);
    const gm = await gmComputerClientFor(restarted.server.url);
    const entries = ((await gm.get('/api/v1/campaigns')).json as { data: Entry[] }).data;
    expect(entries.find((entry) => entry.id === here.saga)).toMatchObject({
      archived: true,
      open: false,
    });
    expect(entries.some((entry) => entry.open)).toBe(false);
  });
});
