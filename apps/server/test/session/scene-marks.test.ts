import { afterEach, describe, expect, it } from 'vitest';
import { errorEnvelopeSchema } from '@innboard/contracts';
import {
  bootTestServer,
  gmComputerClientFor,
  type TestServer,
} from '../../src/harness/test-server.js';

/*
 * Played scene marks (release 0.9, ticket 06), driven through the GM's routes: a mark needs a running session, can be
 * removed any time, follows a script's rename, goes with its session, and a mark whose scene is gone is dropped when
 * the campaign opens again.
 */

const servers: TestServer[] = [];
afterEach(async () => {
  for (const server of servers.splice(0).reverse()) await server.close();
});

interface Marks {
  marks: Array<{ script: string; scene: string; sessionId: string }>;
  current: string | null;
}

async function boot() {
  const test = await bootTestServer();
  servers.push(test);
  const gm = await gmComputerClientFor(test.server.url);
  const script = async (name: string, scenes: string[]) => {
    expect(
      (await gm.post('/api/v1/notes', { body: { name, kind: 'session-script', language: 'en' } }))
        .status,
    ).toBe(201);
    const content = ['---', 'kind: session-script', '---', ...scenes.map((s) => `## ${s}\nText`)];
    expect(
      (
        await gm.put(`/api/v1/notes/${encodeURIComponent(name)}`, {
          body: { content: content.join('\n') },
        })
      ).status,
    ).toBe(204);
  };
  const marks = async () => ((await gm.get('/api/v1/scene-marks')).json as { data: Marks }).data;
  const mark = (scriptName: string, scene: string, played = true) =>
    gm.put('/api/v1/scene-marks', { body: { script: scriptName, scene, played } });
  const start = async () =>
    expect((await gm.post('/api/v1/session/start', { view: 'gm' })).status).toBe(200);
  const stop = async () => {
    expect((await gm.post('/api/v1/session/stop', { view: 'gm' })).status).toBe(200);
    test.clock.advance(3_600_000);
  };
  return { gm, script, marks, mark, start, stop };
}

describe('played scene marks', () => {
  it('follow the lifecycle: refused without a session, removable any time, renamed with the script, deleted with the session, orphans dropped on reopen', async () => {
    const { gm, script, marks, mark, start, stop } = await boot();
    await script('Act 1', ['Door', 'Vault']);
    await script('Act 2', ['Hall']);
    expect(await marks()).toEqual({ marks: [], current: 'Act 1' });

    // No session running: refused with the code the console translates, and nothing is written.
    const refused = await mark('Act 1', 'Door');
    expect(refused.status).toBe(422);
    expect(errorEnvelopeSchema.parse(refused.json).error.details).toEqual([
      { code: 'SESSION_NOT_STARTED' },
    ]);
    expect((await marks()).marks).toEqual([]);

    // A scene or a script that does not exist is refused too.
    await start();
    expect((await mark('Act 1', 'Nowhere')).status).toBe(404);
    expect((await mark('Nobody', 'Door')).status).toBe(404);

    expect((await mark('Act 1', 'Door')).status).toBe(204);
    expect((await marks()).marks.map((m) => [m.script, m.scene])).toEqual([['Act 1', 'Door']]);
    expect((await mark('Act 2', 'Hall')).status).toBe(204);
    expect((await marks()).current).toBe('Act 2');

    // Removing works with the session stopped.
    await stop();
    expect((await mark('Act 2', 'Hall', false)).status).toBe(204);
    expect((await marks()).marks.map((m) => m.scene)).toEqual(['Door']);
    expect((await marks()).current).toBe('Act 1');

    // A rename of the script takes the mark along.
    expect(
      (await gm.post('/api/v1/notes/Act%201/rename', { body: { to: 'Prologue' } })).status,
    ).toBe(204);
    expect((await marks()).marks.map((m) => [m.script, m.scene])).toEqual([['Prologue', 'Door']]);

    // Deleting its session deletes the mark.
    await start();
    expect((await mark('Prologue', 'Vault')).status).toBe(204);
    await stop();
    const sessions = (await gm.get('/api/v1/sessions')).json as { data: Array<{ id: string }> };
    expect((await gm.delete(`/api/v1/sessions/${sessions.data[0]!.id}`)).status).toBe(204);
    expect((await marks()).marks.map((m) => m.scene)).toEqual(['Door']);

    // A heading renamed in the script orphans its mark; reopening the campaign drops it.
    const text = ((await gm.get('/api/v1/notes/Prologue')).json as { data: { content: string } })
      .data.content;
    await gm.put('/api/v1/notes/Prologue', {
      body: { content: text.replace('## Door', '## Gate') },
    });
    expect((await marks()).marks).toHaveLength(1);
    const campaign = (
      (await gm.get('/api/v1/campaigns', { exact: true })).json as {
        data: Array<{ id: string }>;
      }
    ).data[0]!;
    await gm.post('/api/v1/campaigns/close', { view: 'gm', exact: true });
    expect(
      (await gm.post(`/api/v1/campaigns/${campaign.id}/open`, { view: 'gm', exact: true })).status,
    ).toBe(204);
    expect((await marks()).marks).toEqual([]);
  });
});
